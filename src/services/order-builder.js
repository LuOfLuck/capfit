/**
 * CAPFIT — Servicio Compartido de Validación y Construcción de Órdenes Multi-Tenant
 * Unifica el aislamiento por subdominio, validación de stock/catálogo real,
 * recálculo server-side de precios/envío y descuento de stock entre:
 *   - POST /api/orders
 *   - POST /api/payments/mp/create-preference
 */

const crypto = require('crypto');
const StoreManager = require('../store-manager');
const AuthGuard = require('../auth-guard');

/**
 * Resuelve la tienda objetivo aplicando aislamiento estricto por subdominio
 * y verifica que la suscripción permita recibir compras.
 */
async function resolveAndValidateOrderStore({
  orderData,
  qs,
  currentStore,
  isDedicatedTenantSubdomain,
  crossTenantActionLabel = 'registrar pedidos',
  suspendedReasonFallback = 'Esta tienda se encuentra temporalmente suspendida y no puede recibir compras.'
}) {
  const requestedStoreId = orderData.storeId || qs.store || null;

  if (isDedicatedTenantSubdomain && requestedStoreId && String(requestedStoreId).toLowerCase() !== String(currentStore.id).toLowerCase()) {
    return {
      ok: false,
      status: 403,
      body: {
        ok: false,
        error: `No se permite ${crossTenantActionLabel} para otra tienda ("${requestedStoreId}") desde el subdominio ${currentStore.subdomain}.capfit.store.`
      }
    };
  }

  const targetStoreId = isDedicatedTenantSubdomain ? currentStore.id : (requestedStoreId || currentStore.id);
  const storeObj = StoreManager.getStoreById(targetStoreId) || await StoreManager.getStorePublic(targetStoreId);
  if (!storeObj) {
    return {
      ok: false,
      status: 404,
      body: { ok: false, error: 'Tienda no encontrada' }
    };
  }

  // Verificar reglas de suscripción (Activa o dentro de los 7 días de gracia permite compras; Suspendida >7 días bloquea)
  const subAccess = StoreManager.getStoreSubscriptionAccess(storeObj);
  if (!subAccess.canReceiveOrders) {
    return {
      ok: false,
      status: 403,
      body: {
        ok: false,
        code: 'STORE_SUSPENDED',
        error: subAccess.reason || suspendedReasonFallback
      }
    };
  }

  return { ok: true, storeObj };
}

/**
 * Valida ítems contra el catálogo real en Firestore, recalcula subtotal/envío/total
 * y construye el documento de orden naciente con paymentStatus: 'Pendiente'.
 */
async function buildValidatedOrder({
  req,
  storeObj,
  orderData,
  emptyItemsMessage = 'El pedido debe incluir al menos un producto.',
  allowShippingOverride = false,
  paymentMethod = 'Mercado Pago',
  normalizeCustomer = false
}) {
  const products = await StoreManager.fetchStoreProductsFromDb(storeObj.id);
  const rawItems = Array.isArray(orderData.items) ? orderData.items : [];
  if (rawItems.length === 0) {
    return {
      ok: false,
      status: 400,
      body: { ok: false, error: emptyItemsMessage }
    };
  }

  // Verificar si hay un usuario autenticado para vincular userId de forma segura
  const auth = await AuthGuard.authenticateRequest(req);
  let verifiedUserId = null;
  if (auth.authenticated && auth.uid) {
    if (!orderData.userId || String(orderData.userId) === String(auth.uid) || auth.role === 'superadmin') {
      verifiedUserId = orderData.userId ? String(orderData.userId) : String(auth.uid);
    }
  }

  let calculatedSubtotal = 0;
  const sanitizedItems = [];

  for (const item of rawItems) {
    const targetId = item.id || (item.product && item.product.id);
    if (!targetId) {
      return {
        ok: false,
        status: 400,
        body: { ok: false, error: 'Cada producto del pedido debe incluir un identificador válido.' }
      };
    }

    const catalogProd = products.find((p) => String(p.id) === String(targetId));
    if (!catalogProd) {
      return {
        ok: false,
        status: 400,
        body: {
          ok: false,
          error: `El producto "${targetId}" no existe en el catálogo oficial de la tienda "${storeObj.name}".`
        }
      };
    }

    const qty = Math.max(1, parseInt(item.quantity, 10) || 1);
    if (catalogProd.stock !== undefined && Number(catalogProd.stock) < qty) {
      return {
        ok: false,
        status: 400,
        body: {
          ok: false,
          code: 'INSUFFICIENT_STOCK',
          error: `Stock insuficiente para "${catalogProd.nombre}" (disponible: ${catalogProd.stock}, solicitado: ${qty}).`
        }
      };
    }

    const officialPrice = Number(catalogProd.precio);
    if (isNaN(officialPrice) || officialPrice <= 0) {
      return {
        ok: false,
        status: 400,
        body: { ok: false, error: `El producto "${catalogProd.nombre}" tiene un precio inválido en catálogo.` }
      };
    }

    calculatedSubtotal += officialPrice * qty;
    sanitizedItems.push({
      id: catalogProd.id,
      nombre: catalogProd.nombre,
      color: item.color || 'Único',
      colorHex: item.colorHex || '#111111',
      quantity: qty,
      precio: officialPrice,
      unitPrice: officialPrice,
      imgPreview: catalogProd.imgPreview || 'assets/gorras/Gorra_negra_frente.webp'
    });
  }

  const storeSections = StoreManager.getStoreSections(storeObj.id);
  const freeShippingThreshold = (storeSections && storeSections.envios && Number(storeSections.envios.freeShippingThreshold)) || 40000;
  const standardShippingCost = (storeSections && storeSections.envios && Number(storeSections.envios.standardCost)) || 3500;
  const defaultShipping = calculatedSubtotal >= freeShippingThreshold ? 0 : standardShippingCost;
  const officialShipping = (allowShippingOverride && orderData.shipping !== undefined && orderData.shipping !== null)
    ? Math.max(0, Math.round(Number(orderData.shipping) || 0))
    : defaultShipping;
  const calculatedTotal = calculatedSubtotal + officialShipping;

  // Generar siempre un ID de orden único en el servidor para evitar colisiones o sobrescritura de órdenes existentes
  const orderId = `#MP-${Date.now().toString().slice(-6)}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
  const buyerEmail = (orderData.buyerEmail || (orderData.customer && orderData.customer.email) || (auth.authenticated && auth.email) || '').toLowerCase().trim();
  const nowIso = new Date().toISOString();

  const customer = normalizeCustomer
    ? {
        name: (orderData.customer && orderData.customer.name ? String(orderData.customer.name).trim() : '') || 'Comprador ' + (storeObj.name || 'CAPFIT'),
        email: buyerEmail || 'cliente@ejemplo.com',
        phone: (orderData.customer && orderData.customer.phone ? String(orderData.customer.phone).trim() : '') || '',
        address: (orderData.customer && orderData.customer.address ? String(orderData.customer.address).trim() : '') || '',
        city: (orderData.customer && orderData.customer.city ? String(orderData.customer.city).trim() : '') || '',
        postalCode: (orderData.customer && orderData.customer.postalCode ? String(orderData.customer.postalCode).trim() : '') || ''
      }
    : (orderData.customer || {
        name: 'Comprador ' + (storeObj.name || 'CAPFIT'),
        email: buyerEmail || 'cliente@ejemplo.com',
        phone: '+54 9 11 0000-0000',
        address: 'Av. Corrientes 1234',
        city: 'CABA',
        postalCode: '1000'
      });

  // Decisión de seguridad confirmada: Toda orden creada desde checkout público nace como 'Pendiente'
  const newOrder = {
    id: orderId,
    storeId: storeObj.id,
    userId: verifiedUserId,
    buyerEmail,
    isClaimed: Boolean(verifiedUserId),
    date: nowIso,
    createdAt: nowIso,
    paidAt: null,
    customer,
    items: sanitizedItems,
    subtotal: calculatedSubtotal,
    shipping: officialShipping,
    shippingCost: officialShipping,
    total: calculatedTotal,
    totalAmount: calculatedTotal,
    currency: 'ARS',
    paymentMethod,
    paymentStatus: 'Pendiente',
    shippingStatus: 'Por preparar',
    shippingTracking: {
      carrier: (orderData.shippingTracking && orderData.shippingTracking.carrier) || orderData.carrier || 'Andreani',
      trackingCode: '',
      shippedAt: null
    },
    trackingCode: '',
    notes: orderData.notes ? String(orderData.notes).slice(0, 500) : '',
    status: 'pending',
    externalReference: `ord_${storeObj.id}_${orderId}`,
    mpPreferenceId: null,
    mpPaymentId: null,
    processedWebhookIds: []
  };

  return {
    ok: true,
    newOrder,
    products,
    sanitizedItems,
    verifiedUserId,
    nowIso
  };
}

function deductReservedStock(storeId, products, sanitizedItems) {
  sanitizedItems.forEach((item) => {
    const prod = products.find((p) => String(p.id) === String(item.id));
    if (prod && prod.stock !== undefined) {
      prod.stock = Math.max(0, Number(prod.stock) - item.quantity);
    }
  });
  StoreManager.writeStoreProducts(storeId, products);
}

module.exports = {
  resolveAndValidateOrderStore,
  buildValidatedOrder,
  deductReservedStock
};
