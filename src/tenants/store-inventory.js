/**
 * CAPFIT — Repositorio Híbrido (Caché con TTL + Firestore) de Productos y Órdenes por Tienda
 */

const FirebaseDb = require('../firebase-db');
const {
  CACHE_TTL_MS,
  cachedProducts,
  cachedOrders,
  productsLastSyncAt,
  ordersLastSyncAt
} = require('./store-cache');

function readStoreProducts(storeId) {
  const sId = storeId || 'principal';
  const lastSync = productsLastSyncAt.get(sId) || 0;
  if (Date.now() - lastSync > CACHE_TTL_MS) {
    // Revalidación en background (stale-while-revalidate) para lecturas sincrónicas
    fetchStoreProductsFromDb(sId).catch(() => {});
  }
  return cachedProducts.get(sId) || [];
}

async function fetchStoreProductsFromDb(storeId, forceRefresh = false) {
  const sId = storeId || 'principal';
  const lastSync = productsLastSyncAt.get(sId) || 0;
  if (!forceRefresh && cachedProducts.has(sId) && (Date.now() - lastSync <= CACHE_TTL_MS)) {
    return cachedProducts.get(sId) || [];
  }

  if (FirebaseDb && typeof FirebaseDb.getProductsByStore === 'function') {
    try {
      const prods = await FirebaseDb.getProductsByStore(sId);
      const existing = cachedProducts.get(sId) || [];
      if (Array.isArray(prods) && prods.length > 0) {
        cachedProducts.set(sId, prods);
        productsLastSyncAt.set(sId, Date.now());
        return prods;
      } else if (existing.length > 0) {
        productsLastSyncAt.set(sId, Date.now());
        return existing;
      } else {
        cachedProducts.set(sId, []);
        productsLastSyncAt.set(sId, Date.now());
        return [];
      }
    } catch (_) {}
  }
  return cachedProducts.get(sId) || [];
}

function writeStoreProducts(storeId, products) {
  const sId = storeId || 'principal';
  cachedProducts.set(sId, products);
  productsLastSyncAt.set(sId, Date.now());
  if (FirebaseDb && typeof FirebaseDb.saveProduct === 'function') {
    const promises = products.map(p =>
      FirebaseDb.saveProduct({ ...p, id: String(p.id), storeId: sId }, sId).catch(() => {})
    );
    return Promise.all(promises);
  }
  return Promise.resolve([]);
}

/**
 * Guarda un único producto en caché y en Firestore con await (evita reescribir todo el catálogo).
 */
async function saveSingleStoreProduct(storeId, product) {
  const sId = storeId || 'principal';
  if (!product || product.id === undefined || product.id === null) return null;
  const prodId = String(product.id);
  const current = [...(cachedProducts.get(sId) || [])];
  const idx = current.findIndex(p => String(p.id) === prodId);
  const nextProd = { ...product, id: prodId, storeId: sId };
  if (idx >= 0) current[idx] = nextProd;
  else current.push(nextProd);
  cachedProducts.set(sId, current);
  productsLastSyncAt.set(sId, Date.now());
  if (FirebaseDb && typeof FirebaseDb.saveProduct === 'function') {
    await FirebaseDb.saveProduct(nextProd, sId);
  }
  return nextProd;
}

/**
 * Ajusta el stock de productos específicos atómicamente en Firestore y sincroniza el caché local.
 */
async function adjustStoreStockAtomic(storeId, itemDeltas, options = {}) {
  const sId = storeId || 'principal';
  const result = await FirebaseDb.adjustStoreProductsStockAtomic(sId, itemDeltas, options);
  if (result && result.ok && Array.isArray(result.updatedProducts) && result.updatedProducts.length > 0) {
    const cached = [...(cachedProducts.get(sId) || [])];
    if (cached.length > 0) {
      const updatesById = new Map(result.updatedProducts.map(u => [String(u.id), u.newStock]));
      for (const p of cached) {
        if (updatesById.has(String(p.id))) {
          p.stock = updatesById.get(String(p.id));
        }
      }
      cachedProducts.set(sId, cached);
      productsLastSyncAt.set(sId, Date.now());
    }
  }
  return result;
}

function deleteStoreProduct(storeId, productId) {
  const sId = storeId || 'principal';
  let products = cachedProducts.get(sId) || [];
  const initialLen = products.length;
  products = products.filter(p => String(p.id) !== String(productId));
  cachedProducts.set(sId, products);
  productsLastSyncAt.set(sId, Date.now());
  if (FirebaseDb && typeof FirebaseDb.deleteProduct === 'function') {
    FirebaseDb.deleteProduct(productId, sId).catch(() => {});
  }
  return products.length !== initialLen;
}

function syncStoreProductsToFirestore(storeId) {
  const sId = storeId || 'principal';
  const products = cachedProducts.get(sId) || [];
  if (FirebaseDb && typeof FirebaseDb.syncAllStoreProducts === 'function') {
    return FirebaseDb.syncAllStoreProducts(sId, products);
  }
  return Promise.resolve({ ok: true, count: products.length });
}

function readStoreOrders(storeId) {
  const sId = storeId || 'principal';
  return cachedOrders.get(sId) || [];
}

/**
 * Consulta las órdenes de una tienda directamente desde Firestore y las combina
 * con el estado en memoria de la instancia actual sin perder ningún campo ni actualización reciente.
 */
async function fetchStoreOrdersFromDb(storeId) {
  const sId = storeId || 'principal';
  const localOrders = cachedOrders.get(sId) || [];

  if (FirebaseDb && typeof FirebaseDb.getOrdersByStore === 'function') {
    try {
      const dbOrders = await FirebaseDb.getOrdersByStore(sId);
      const mergedMap = new Map();

      for (const localOrd of localOrders) {
        if (localOrd && localOrd.id) {
          mergedMap.set(String(localOrd.id), localOrd);
        }
      }

      if (Array.isArray(dbOrders)) {
        for (const dbOrd of dbOrders) {
          if (!dbOrd || !dbOrd.id) continue;
          const key = String(dbOrd.id);
          const existingLocal = mergedMap.get(key);
          if (!existingLocal) {
            mergedMap.set(key, dbOrd);
          } else {
            const dbTime = new Date(dbOrd.updatedAt || dbOrd.createdAt || dbOrd.date || 0).getTime();
            const localTime = new Date(existingLocal.updatedAt || existingLocal.createdAt || existingLocal.date || 0).getTime();
            if (dbTime >= localTime) {
              mergedMap.set(key, { ...existingLocal, ...dbOrd });
            } else {
              mergedMap.set(key, { ...dbOrd, ...existingLocal });
            }
          }
        }
      }

      const mergedList = Array.from(mergedMap.values());
      mergedList.sort((a, b) => new Date(b.createdAt || b.date || 0) - new Date(a.createdAt || a.date || 0));
      cachedOrders.set(sId, mergedList);
      ordersLastSyncAt.set(sId, Date.now());
      return mergedList;
    } catch (_) {}
  }

  return localOrders;
}

/**
 * Guarda o actualiza una única orden en Firestore (fuente de verdad) y actualiza el caché local
 */
async function saveSingleStoreOrder(storeId, order) {
  const sId = String(storeId || (order && order.storeId) || 'principal').trim();
  const normalized = FirebaseDb && typeof FirebaseDb.normalizeOrderForPersistence === 'function'
    ? FirebaseDb.normalizeOrderForPersistence(order, sId)
    : { ...order, storeId: sId, paymentStatus: order.paymentStatus || 'Pendiente', updatedAt: new Date().toISOString() };

  const currentList = [...(cachedOrders.get(sId) || [])];
  const idx = currentList.findIndex(o => String(o.id) === String(normalized.id));
  if (idx >= 0) {
    currentList[idx] = normalized;
  } else {
    currentList.unshift(normalized);
  }
  cachedOrders.set(sId, currentList);
  ordersLastSyncAt.set(sId, Date.now());

  if (FirebaseDb && typeof FirebaseDb.saveOrder === 'function') {
    await FirebaseDb.saveOrder(normalized, sId);
  }
  return normalized;
}

/**
 * Obtiene una orden específica consultando Firestore primero y haciendo fallback al caché local de la tienda
 */
async function getSingleStoreOrder(storeId, orderId) {
  const sId = String(storeId || 'principal').trim();
  if (!orderId) return null;

  const localList = cachedOrders.get(sId) || [];
  const localMatch = localList.find(o => String(o.id) === String(orderId));

  if (FirebaseDb && typeof FirebaseDb.getOrderById === 'function') {
    try {
      const dbMatch = await FirebaseDb.getOrderById(sId, orderId);
      if (dbMatch) {
        const merged = localMatch
          ? (new Date(dbMatch.updatedAt || 0) >= new Date(localMatch.updatedAt || 0) ? { ...localMatch, ...dbMatch } : { ...dbMatch, ...localMatch })
          : dbMatch;
        const idx = localList.findIndex(o => String(o.id) === String(orderId));
        if (idx >= 0) localList[idx] = merged;
        else localList.unshift(merged);
        cachedOrders.set(sId, localList);
        return merged;
      }
    } catch (_) {}
  }

  return localMatch || null;
}

function writeStoreOrders(storeId, orders) {
  const sId = storeId || 'principal';
  const normalizedOrders = Array.isArray(orders)
    ? orders.map(o => (FirebaseDb && typeof FirebaseDb.normalizeOrderForPersistence === 'function')
        ? FirebaseDb.normalizeOrderForPersistence(o, sId)
        : { ...o, storeId: sId, paymentStatus: o.paymentStatus || 'Pendiente' })
    : [];

  cachedOrders.set(sId, normalizedOrders);
  ordersLastSyncAt.set(sId, Date.now());

  if (FirebaseDb && typeof FirebaseDb.saveOrder === 'function') {
    normalizedOrders.forEach(o => {
      FirebaseDb.saveOrder(o, sId).catch(() => {});
    });
  }
}

module.exports = {
  readStoreProducts,
  fetchStoreProductsFromDb,
  writeStoreProducts,
  saveSingleStoreProduct,
  adjustStoreStockAtomic,
  deleteStoreProduct,
  syncStoreProductsToFirestore,
  readStoreOrders,
  fetchStoreOrdersFromDb,
  saveSingleStoreOrder,
  getSingleStoreOrder,
  writeStoreOrders
};
