/**
 * CAPFIT — Rutas de Órdenes (Listado, Creación desde Checkout y Actualización de Estado/Tracking)
 */

const StoreManager = require('../store-manager');
const CustomerService = require('../customer-service');
const AuthGuard = require('../auth-guard');
const { readBody, sendJson } = require('../http/utils');
const {
  resolveAndValidateOrderStore,
  buildValidatedOrder,
  deductReservedStock
} = require('../services/order-builder');

async function handleOrderRoutes({ req, res, reqPath, qs, currentStore, isDedicatedTenantSubdomain }) {
  // 7. GET /api/orders (Listado de pedidos de la tienda consultando Firestore como fuente de verdad — Protegido)
  if (reqPath === '/api/orders' && req.method === 'GET') {
    const auth = await AuthGuard.authenticateRequest(req);
    if (!auth.authenticated) {
      sendJson(res, 401, { ok: false, error: auth.error });
      return true;
    }
    const targetStoreId = qs.store || currentStore.id;
    if (!AuthGuard.canManageStore(auth, targetStoreId)) {
      sendJson(res, 403, { ok: false, error: `No tenés permisos para consultar los pedidos de la tienda "${targetStoreId}".` });
      return true;
    }
    const orders = await StoreManager.fetchStoreOrdersFromDb(targetStoreId);
    sendJson(res, 200, orders);
    return true;
  }

  // 8. POST /api/orders (Nuevo pedido desde checkout — Fuerza paymentStatus: 'Pendiente', valida stock/catálogo real y aísla por tienda)
  if (reqPath === '/api/orders' && req.method === 'POST') {
    try {
      const raw = await readBody(req);
      const orderData = JSON.parse(raw.toString() || '{}');

      const storeCheck = await resolveAndValidateOrderStore({
        orderData,
        qs,
        currentStore,
        isDedicatedTenantSubdomain,
        crossTenantActionLabel: 'registrar pedidos',
        suspendedReasonFallback: 'Esta tienda se encuentra temporalmente suspendida y no puede recibir compras.'
      });
      if (!storeCheck.ok) {
        sendJson(res, storeCheck.status, storeCheck.body);
        return true;
      }

      const { storeObj } = storeCheck;
      const built = await buildValidatedOrder({
        req,
        storeObj,
        orderData,
        emptyItemsMessage: 'El pedido debe incluir al menos un producto.',
        allowShippingOverride: true,
        paymentMethod: orderData.paymentMethod || 'Mercado Pago',
        normalizeCustomer: false
      });
      if (!built.ok) {
        sendJson(res, built.status, built.body);
        return true;
      }

      const { newOrder, products, sanitizedItems, verifiedUserId, nowIso } = built;

      // Descontar stock automáticamente de los productos del pedido en la tienda
      deductReservedStock(storeObj.id, products, sanitizedItems);

      // Persistir la orden puntualmente en Firestore y actualizar el caché local de la tienda sin truncar campos
      const savedOrder = await StoreManager.saveSingleStoreOrder(storeObj.id, newOrder);
      if (CustomerService && typeof CustomerService.recordOrder === 'function') {
        CustomerService.recordOrder(savedOrder);
      }

      // Actualizar estadísticas del cliente en store_customers
      if (verifiedUserId && CustomerService) {
        (async () => {
          try {
            const rel = await CustomerService.getStoreCustomer(storeObj.id, verifiedUserId);
            const stats = (rel && rel.stats) ? rel.stats : { totalOrders: 0, totalSpent: 0, tryOnsCount: 0 };
            stats.totalOrders = (stats.totalOrders || 0) + 1;
            stats.totalSpent = (stats.totalSpent || 0) + (savedOrder.total || 0);
            stats.lastOrderAt = nowIso;
            await CustomerService.saveStoreCustomer(storeObj.id, verifiedUserId, { stats });
          } catch (_) {}
        })();
      }

      sendJson(res, 201, { ok: true, order: savedOrder });
    } catch (e) {
      sendJson(res, 500, { ok: false, error: e.message });
    }
    return true;
  }

  // 9. PUT /api/orders/:id (Actualizar estado de pago, despacho o tracking — Protegido: Solo dueño de la tienda o SuperAdmin)
  if (reqPath.startsWith('/api/orders/') && req.method === 'PUT') {
    try {
      const auth = await AuthGuard.authenticateRequest(req);
      if (!auth.authenticated) {
        sendJson(res, 401, { ok: false, error: auth.error });
        return true;
      }

      const orderId = decodeURIComponent(reqPath.replace('/api/orders/', ''));
      const raw = await readBody(req);
      const updates = JSON.parse(raw.toString() || '{}');
      const targetStoreId = updates.storeId || qs.store || currentStore.id;

      if (!AuthGuard.canManageStore(auth, targetStoreId)) {
        sendJson(res, 403, { ok: false, error: `No tenés permisos para modificar pedidos de la tienda "${targetStoreId}".` });
        return true;
      }

      const order = await StoreManager.getSingleStoreOrder(targetStoreId, orderId);
      if (!order) {
        sendJson(res, 404, { ok: false, error: 'Pedido no encontrado en esta tienda' });
        return true;
      }

      if (order.storeId && String(order.storeId).toLowerCase() !== String(targetStoreId).toLowerCase() && auth.role !== 'superadmin') {
        sendJson(res, 403, { ok: false, error: 'El pedido pertenece a otra tienda.' });
        return true;
      }

      if (updates.paymentStatus !== undefined) {
        order.paymentStatus = updates.paymentStatus;
        if (updates.paymentStatus === 'Aprobado' && !order.paidAt) {
          order.paidAt = new Date().toISOString();
        }
      }
      if (updates.shippingStatus !== undefined) order.shippingStatus = updates.shippingStatus;
      if (updates.status !== undefined) order.status = updates.status;
      if (updates.trackingCode !== undefined) {
        order.trackingCode = updates.trackingCode.trim();
        if (!order.shippingTracking) order.shippingTracking = { carrier: 'Andreani', trackingCode: '', shippedAt: null };
        order.shippingTracking.trackingCode = updates.trackingCode.trim();
        if (updates.shippingStatus === 'Despachado' || updates.shippingStatus === 'En camino') {
          order.shippingTracking.shippedAt = new Date().toISOString();
        }
      }
      if (updates.shippingTracking !== undefined) {
        order.shippingTracking = updates.shippingTracking;
      }
      if (updates.notes !== undefined) order.notes = updates.notes;

      const updatedOrder = await StoreManager.saveSingleStoreOrder(targetStoreId, order);
      if (CustomerService && typeof CustomerService.recordOrder === 'function') {
        CustomerService.recordOrder(updatedOrder);
      }

      sendJson(res, 200, { ok: true, order: updatedOrder });
    } catch (e) {
      sendJson(res, 500, { ok: false, error: e.message });
    }
    return true;
  }

  return false;
}

module.exports = {
  handleOrderRoutes
};
