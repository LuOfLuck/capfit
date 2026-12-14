/**
 * CAPFIT — Servicio de Validación, Cálculo de Envíos y Construcción Segura de Órdenes
 * Usado por:
 *   - POST /api/orders (Solo Admin autenticado)
 *   - POST /api/payments/mp/create-preference (Checkout Pro público)
 */

const crypto = require('crypto');
const StoreManager = require('../store-manager');
const AuthGuard = require('../auth-guard');

const DEFAULT_FREE_SHIPPING_THRESHOLD = 40000;
const DEFAULT_STANDARD_SHIPPING_COST = 3500;

/**
 * Obtiene la configuración oficial de envíos de una tienda (única fuente de verdad Backend + Frontend, PAY-03).
 */
function getStoreShippingConfig(storeId) {
  const storeSections = StoreManager.getStoreSections(storeId);
  const envios = (storeSections && storeSections.envios) || {};

  const rawThreshold = envios.freeShippingThreshold;
  const parsedThreshold = Number(rawThreshold);
  const freeShippingThreshold =
    rawThreshold !== undefined && rawThreshold !== null && rawThreshold !== '' && Number.isFinite(parsedThreshold) && parsedThreshold >= 0
      ? parsedThreshold
      : DEFAULT_FREE_SHIPPING_THRESHOLD;

  const rawStandardCost = envios.standardCost;
  const parsedStandardCost = Number(rawStandardCost);
  const standardCost =
    rawStandardCost !== undefined && rawStandardCost !== null && rawStandardCost !== '' && Number.isFinite(parsedStandardCost) && parsedStandardCost >= 0
      ? parsedStandardCost
      : DEFAULT_STANDARD_SHIPPING_COST;

  return {
    freeShippingThreshold,
    standardCost
  };
}

/**
 * Convierte los ítems de una orden en deltas de stock para transacciones atómicas.
 * @param {Array} items
 * @param {number} sign -1 para descontar, +1 para restaurar
 */
function buildOrderStockDeltas(items, sign = -1) {
  if (!Array.isArray(items)) return [];
  const dir = sign >= 0 ? 1 : -1;
  return items
    .filter(it => it && it.id !== undefined && it.id !== null)
    .map(it => ({
      productId: String(it.id).trim(),
      delta: dir * Math.max(1, parseInt(it.quantity, 10) || 1)
    }))
    .filter(d => d.productId);
}

/**
 * Resuelve y valida la tienda destino para un pedido:
 * 1. Impide operaciones cross-tenant desde un subdominio dedicado.
 * 2. Verifica que la tienda exista.
 * 3. Verifica que la suscripción permita recibir compras (suspensión tras >7 días de gracia).
 */
async function resolveAndValidateOrderStore({
  orderData,
  qs,
  currentStore,
  isDedicatedTenantSubdomain,
  crossTenantActionLabel = 'registrar pedidos',
  suspendedReasonFallback = 'Esta tienda se encuentra temporalmente suspendida y no puede recibir compras.'
}) {
  const requestedStoreId = String(orderData.storeId || qs.store || currentStore.id || 'principal').trim();
  if (isDedicatedTenantSubdomain && requestedStoreId.toLowerCase() !== String(currentStore.id).toLowerCase()) {
    return {
      ok: false,
      status: 403,
      body: {
        ok: false,
        code: 'CROSS_TENANT_FORBIDDEN',
        error: `No se permite ${crossTenantActionLabel} para "${requestedStoreId}" desde el dominio exclusivo de "${currentStore.id}".`
      }
    };
  }

  const targetStoreId = isDedicatedTenantSubdomain ? currentStore.id : requestedStoreId;
  let storeObj = StoreManager.getStoreById(targetStoreId);
  if (!storeObj && typeof StoreManager.getStorePublic === 'function') {
    storeObj = await StoreManager.getStorePublic(targetStoreId);
  }
  if (!storeObj) {
    return {
      ok: false,
      status: 404,
      body: { ok: false, error: `La tienda "${targetStoreId}" no existe.` }
    };
  }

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
 * Valida ítems contra el catálogo real de la tienda (Firestore), agrega cantidades por producto para evitar
 * bypass de stock con líneas duplicadas, recalcula precios oficiales + envío en servidor y construye la orden.
 * Nota SEC-05: NO descuenta stock aquí; el descuento ocurre atómicamente cuando el pago es aprobado.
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
  if (!Array.isArray(orderData.items) || orderData.items.length === 0) {
    return {
      ok: false,
      status: 400,
      body: { ok: false, error: emptyItemsMessage }
    };
  }

  // Vincular con usuario autenticado únicamente si el token criptográfico es válido
  const auth = await AuthGuard.authenticateRequest(req);
  const verifiedUserId = auth.authenticated && auth.uid ? auth.uid : null;

  // Fuente de verdad de catálogo y stock desde Firestore (forzando frescura al crear checkout)
  const products = await StoreManager.fetchStoreProductsFromDb(storeObj.id, true);
  let calculatedSubtotal = 0;
  const sanitizedItems = [];
  const requestedQtyByProduct = new Map();

  for (const item of orderData.items) {
    const qty = Math.max(1, parseInt(item.quantity, 10) || 1);
    const catalogProd = products.find(p => String(p.id) === String(item.id));
    if (!catalogProd) {
      return {
        ok: false,
        status: 400,
        body: {
          ok: false,
          error: `Producto inválido o no perteneciente a esta tienda (ID: ${item.id}).`
        }
      };
    }

    const prodKey = String(catalogProd.id);
    const accumulatedQty = (requestedQtyByProduct.get(prodKey) || 0) + qty;
    requestedQtyByProduct.set(prodKey, accumulatedQty);

    const availableStock = catalogProd.stock !== undefined && catalogProd.stock !== null ? Number(catalogProd.stock) : 0;
    if (accumulatedQty > availableStock) {
      return {
        ok: false,
        status: 400,
        body: {
          ok: false,
          code: 'INSUFFICIENT_STOCK',
          error: `Stock insuficiente para "${catalogProd.nombre}". Disponible: ${availableStock}, solicitado: ${accumulatedQty}.`
        }
      };
    }

    const officialPrice = Number(catalogProd.precio);
    if (!Number.isFinite(officialPrice) || officialPrice <= 0) {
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

  const shippingCfg = getStoreShippingConfig(storeObj.id);
  const defaultShipping = calculatedSubtotal >= shippingCfg.freeShippingThreshold ? 0 : shippingCfg.standardCost;
  const officialShipping = (allowShippingOverride && orderData.shipping !== undefined && orderData.shipping !== null)
    ? Math.max(0, Math.round(Number(orderData.shipping) || 0))
    : defaultShipping;
  const calculatedTotal = calculatedSubtotal + officialShipping;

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
    processedWebhookIds: [],
    stockDeducted: false,
    stockRestored: false,
    stockConflict: false,
    customerStatsCounted: false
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

module.exports = {
  DEFAULT_FREE_SHIPPING_THRESHOLD,
  DEFAULT_STANDARD_SHIPPING_COST,
  getStoreShippingConfig,
  buildOrderStockDeltas,
  resolveAndValidateOrderStore,
  buildValidatedOrder
};
