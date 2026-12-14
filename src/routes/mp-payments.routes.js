/**
 * CAPFIT — Rutas de Mercado Pago Multi-Tenant (OAuth por Tienda, Checkout Pro Directo y Webhooks)
 */

const StoreManager = require('../store-manager');
const MercadoPagoSubscriptions = require('../mercadopago-subscriptions');
const MercadoPagoStorePayments = require('../mercadopago-store-payments');
const CustomerService = require('../customer-service');
const AuthGuard = require('../auth-guard');
const { readBody, corsHeaders, sendJson } = require('../http/utils');
const {
  resolveAndValidateOrderStore,
  buildValidatedOrder
} = require('../services/order-builder');

const CHECKOUT_RATE_WINDOW_MS = 60 * 1000; // 1 minuto
const CHECKOUT_RATE_MAX = 15;
const checkoutRateBuckets = new Map();

function checkCheckoutRateLimit(req, storeId) {
  const fwd = (req.headers && req.headers['x-forwarded-for']) || '';
  const ip = String(fwd).split(',')[0].trim() || (req.socket && req.socket.remoteAddress) || 'unknown';
  const key = `${ip}::${storeId || 'principal'}`;
  const now = Date.now();
  const entry = checkoutRateBuckets.get(key) || [];
  const recent = entry.filter(ts => now - ts < CHECKOUT_RATE_WINDOW_MS);
  if (recent.length >= CHECKOUT_RATE_MAX) {
    return false;
  }
  recent.push(now);
  checkoutRateBuckets.set(key, recent);
  if (checkoutRateBuckets.size > 2000) {
    checkoutRateBuckets.clear();
  }
  return true;
}

function resetCheckoutRateLimitsForTests() {
  checkoutRateBuckets.clear();
}

/**
 * Resumen público de una orden sin datos personales (PII) del comprador (SEC-02).
 * Impide filtrar nombre, email, teléfono, dirección o notas a llamadas no autenticadas.
 */
function toPublicOrderSummary(order) {
  if (!order) return null;
  return {
    id: order.id,
    storeId: order.storeId,
    paymentStatus: order.paymentStatus || 'Pendiente',
    status: order.status || 'pending',
    subtotal: Number(order.subtotal) || 0,
    shipping: Number(order.shipping) || 0,
    total: Number(order.total || order.totalAmount) || 0,
    currency: order.currency || 'ARS',
    items: Array.isArray(order.items)
      ? order.items.map(it => ({
          id: it.id,
          nombre: it.nombre,
          color: it.color,
          quantity: it.quantity,
          precio: it.precio,
          imgPreview: it.imgPreview
        }))
      : [],
    createdAt: order.createdAt || order.date || null,
    paidAt: order.paidAt || null
  };
}

async function handleMpPaymentRoutes({
  req,
  res,
  reqPath,
  qs,
  currentStore,
  isMainPlatformHost,
  isDedicatedTenantSubdomain
}) {
  // 10.1 GET /api/mp/credentials/status (Estado de vinculación de Mercado Pago de la tienda — Protegido)
  if (reqPath === '/api/mp/credentials/status' && req.method === 'GET') {
    try {
      const auth = await AuthGuard.authenticateRequest(req);
      if (!auth.authenticated) {
        sendJson(res, 401, { ok: false, error: auth.error });
        return true;
      }
      const targetStoreId = qs.store || qs.storeId || auth.storeId || currentStore.id;
      if (!AuthGuard.canManageStore(auth, targetStoreId)) {
        sendJson(res, 403, { ok: false, error: `No tenés permisos para consultar la configuración de pagos de "${targetStoreId}".` });
        return true;
      }
      const statusData = await MercadoPagoStorePayments.getStoreConnectionStatus(targetStoreId);
      sendJson(res, 200, statusData);
    } catch (e) {
      sendJson(res, e.status || 500, { ok: false, error: e.message });
    }
    return true;
  }

  // 10.2 GET /api/mp/oauth/authorize (Generar URL oficial de autorización OAuth para la tienda — Protegido)
  if (reqPath === '/api/mp/oauth/authorize' && req.method === 'GET') {
    try {
      const auth = await AuthGuard.authenticateRequest(req);
      if (!auth.authenticated) {
        sendJson(res, 401, { ok: false, error: auth.error });
        return true;
      }
      const targetStoreId = qs.store || qs.storeId || auth.storeId || currentStore.id;
      if (!AuthGuard.canManageStore(auth, targetStoreId)) {
        sendJson(res, 403, { ok: false, error: `No tenés permisos para vincular Mercado Pago en la tienda "${targetStoreId}".` });
        return true;
      }
      const oauthInit = MercadoPagoStorePayments.generateOAuthAuthorizeUrl({ storeId: targetStoreId, req });
      if (!oauthInit.ok) {
        sendJson(res, 400, { ok: false, error: oauthInit.error, clientIdConfigured: false });
        return true;
      }
      sendJson(res, 200, oauthInit);
    } catch (e) {
      sendJson(res, e.status || 400, { ok: false, error: e.message });
    }
    return true;
  }

  // 10.3 GET /api/mp/oauth/callback (Recepción segura de código de autorización OAuth y canje por tokens en backend)
  if (reqPath === '/api/mp/oauth/callback' && req.method === 'GET') {
    const code = qs.code || '';
    const state = qs.state || '';
    const wantsJson = qs.format === 'json' || (req.headers.accept && req.headers.accept.includes('application/json') && !req.headers.accept.includes('text/html'));

    try {
      const exchanged = await MercadoPagoStorePayments.exchangeOAuthCodeForStore({ code, state, req });
      if (wantsJson) {
        sendJson(res, 200, exchanged);
        return true;
      }
      const redirectUrl = `/admin?store=${encodeURIComponent(exchanged.storeId)}&mp_oauth=success`;
      res.writeHead(302, { ...corsHeaders(), Location: redirectUrl });
      res.end();
    } catch (e) {
      if (wantsJson) {
        sendJson(res, e.status || 400, { ok: false, error: e.message });
        return true;
      }
      const redirectUrl = `/admin?mp_oauth=error&mp_oauth_msg=${encodeURIComponent(e.message || 'Error en autorización OAuth')}`;
      res.writeHead(302, { ...corsHeaders(), Location: redirectUrl });
      res.end();
    }
    return true;
  }

  // 10.4 POST /api/mp/credentials/manual (Vincular Access Token oficial validado contra /users/me — Protegido)
  if (reqPath === '/api/mp/credentials/manual' && req.method === 'POST') {
    try {
      const auth = await AuthGuard.authenticateRequest(req);
      if (!auth.authenticated) {
        sendJson(res, 401, { ok: false, error: auth.error });
        return true;
      }
      const raw = await readBody(req);
      const body = JSON.parse(raw.toString() || '{}');
      const targetStoreId = body.storeId || qs.store || auth.storeId || currentStore.id;

      if (!AuthGuard.canManageStore(auth, targetStoreId)) {
        sendJson(res, 403, { ok: false, error: `No tenés permisos para configurar Mercado Pago en la tienda "${targetStoreId}".` });
        return true;
      }

      const connected = await MercadoPagoStorePayments.connectManualTokenForStore({
        storeId: targetStoreId,
        accessToken: body.accessToken,
        publicKey: body.publicKey || null,
        accountLabel: body.accountLabel || null
      });
      sendJson(res, 200, {
        ...connected,
        message: `Cuenta de Mercado Pago vinculada con éxito a "${targetStoreId}".`
      });
    } catch (e) {
      sendJson(res, e.status || 400, { ok: false, code: e.code || undefined, error: e.message });
    }
    return true;
  }

  // 10.5 POST /api/mp/credentials/disconnect (Desconectar cuenta de Mercado Pago de la tienda — Protegido)
  if (reqPath === '/api/mp/credentials/disconnect' && req.method === 'POST') {
    try {
      const auth = await AuthGuard.authenticateRequest(req);
      if (!auth.authenticated) {
        sendJson(res, 401, { ok: false, error: auth.error });
        return true;
      }
      const raw = await readBody(req);
      const body = JSON.parse(raw.toString() || '{}');
      const targetStoreId = body.storeId || qs.store || auth.storeId || currentStore.id;

      if (!AuthGuard.canManageStore(auth, targetStoreId)) {
        sendJson(res, 403, { ok: false, error: `No tenés permisos para desconectar Mercado Pago en la tienda "${targetStoreId}".` });
        return true;
      }

      const disconnected = await MercadoPagoStorePayments.disconnectStoreMercadoPago(targetStoreId);
      sendJson(res, 200, {
        ...disconnected,
        message: `Cuenta de Mercado Pago desconectada de "${targetStoreId}".`
      });
    } catch (e) {
      sendJson(res, e.status || 400, { ok: false, error: e.message });
    }
    return true;
  }

  // 10.6 POST /api/mp/credentials/refresh (Verificar / renovar credenciales OAuth de la tienda — Protegido)
  if (reqPath === '/api/mp/credentials/refresh' && req.method === 'POST') {
    try {
      const auth = await AuthGuard.authenticateRequest(req);
      if (!auth.authenticated) {
        sendJson(res, 401, { ok: false, error: auth.error });
        return true;
      }
      const raw = await readBody(req);
      const body = JSON.parse(raw.toString() || '{}');
      const targetStoreId = body.storeId || qs.store || auth.storeId || currentStore.id;

      if (!AuthGuard.canManageStore(auth, targetStoreId)) {
        sendJson(res, 403, { ok: false, error: `No tenés permisos para renovar credenciales de "${targetStoreId}".` });
        return true;
      }

      const refreshed = await MercadoPagoStorePayments.ensureFreshStoreAccessToken(targetStoreId, { forceRefresh: true });
      if (!refreshed || !refreshed.accessToken) {
        sendJson(res, 404, { ok: false, error: 'No hay una cuenta de Mercado Pago conectada en esta tienda.' });
        return true;
      }
      const statusData = await MercadoPagoStorePayments.getStoreConnectionStatus(targetStoreId);
      sendJson(res, 200, {
        ...statusData,
        message: 'Credenciales de Mercado Pago verificadas y actualizadas correctamente.'
      });
    } catch (e) {
      sendJson(res, e.status || 400, { ok: false, error: e.message });
    }
    return true;
  }

  // 10.7 POST /api/payments/mp/create-preference (Crear orden + Preferencia Checkout Pro con credenciales del vendedor)
  if (reqPath === '/api/payments/mp/create-preference' && req.method === 'POST') {
    try {
      const raw = await readBody(req);
      const orderData = JSON.parse(raw.toString() || '{}');

      // 1-2. Aislamiento por subdominio y estado de suscripción
      const storeCheck = await resolveAndValidateOrderStore({
        orderData,
        qs,
        currentStore,
        isDedicatedTenantSubdomain,
        crossTenantActionLabel: 'generar un cobro',
        suspendedReasonFallback: 'Esta tienda se encuentra temporalmente suspendida y no puede procesar pagos.'
      });
      if (!storeCheck.ok) {
        sendJson(res, storeCheck.status, storeCheck.body);
        return true;
      }

      const { storeObj } = storeCheck;

      // 2.5 Rate-limiting por IP y tienda (SEC-05)
      if (!checkCheckoutRateLimit(req, storeObj.id)) {
        sendJson(res, 429, {
          ok: false,
          code: 'RATE_LIMIT_EXCEEDED',
          error: 'Demasiados intentos de pago en poco tiempo. Esperá un momento e intentá nuevamente.'
        });
        return true;
      }

      // 3. Verificar cuenta Mercado Pago conectada ANTES de crear orden
      const sellerCreds = await MercadoPagoStorePayments.ensureFreshStoreAccessToken(storeObj.id);
      if (!sellerCreds || !sellerCreds.accessToken) {
        sendJson(res, 409, {
          ok: false,
          code: 'MP_NOT_CONNECTED',
          error: `La tienda "${storeObj.name}" aún no conectó su cuenta de Mercado Pago para recibir pagos.`
        });
        return true;
      }

      // 4. Validar productos, stock disponible y precios reales desde el servidor (Firestore)
      const built = await buildValidatedOrder({
        req,
        storeObj,
        orderData,
        emptyItemsMessage: 'El carrito debe incluir al menos un producto.',
        allowShippingOverride: false,
        paymentMethod: 'Mercado Pago Checkout Pro',
        normalizeCustomer: true
      });
      if (!built.ok) {
        sendJson(res, built.status, built.body);
        return true;
      }

      const { newOrder } = built;

      // 5. Generar preferencia en Mercado Pago con el Access Token de la tienda vendedora (0% comisión CapFit)
      // Nota SEC-05: El stock NO se descuenta aquí; se descuenta atómicamente cuando MP aprueba el pago.
      const prefResult = await MercadoPagoStorePayments.createStoreCheckoutPreference({
        storeObj,
        order: newOrder,
        req
      });

      if (CustomerService && typeof CustomerService.recordOrder === 'function') {
        CustomerService.recordOrder(newOrder);
      }

      sendJson(res, 201, {
        ok: true,
        storeId: storeObj.id,
        storeName: storeObj.name,
        order: toPublicOrderSummary(newOrder),
        preferenceId: prefResult.preferenceId,
        externalReference: prefResult.externalReference,
        initPoint: prefResult.initPoint,
        sandboxInitPoint: prefResult.sandboxInitPoint,
        isLiveMode: prefResult.isLiveMode
      });
    } catch (e) {
      sendJson(res, e.status || 500, { ok: false, code: e.code || 'MP_CHECKOUT_ERROR', error: e.message });
    }
    return true;
  }

  // 10.8 POST & GET /api/webhooks/mercadopago (Notificaciones Webhook multi-tenant de Mercado Pago)
  if (reqPath === '/api/webhooks/mercadopago' && (req.method === 'POST' || req.method === 'GET')) {
    try {
      let body = {};
      if (req.method === 'POST') {
        const raw = await readBody(req);
        try {
          body = JSON.parse(raw.toString() || '{}');
        } catch (_) {}
      }

      const topic = String(body.type || body.topic || qs.type || qs.topic || '').toLowerCase();
      const extRef = String(body.external_reference || qs.external_reference || '');

      // PAY-08: Enrutamiento explícito por topic/prefijo — solo suscripciones van a MercadoPagoSubscriptions
      if (topic.includes('preapproval') || topic.includes('subscription') || extRef.startsWith('sub_')) {
        const subResult = await MercadoPagoSubscriptions.processWebhook(body, req.headers, qs);
        sendJson(res, subResult && subResult.status ? subResult.status : 200, subResult);
        return true;
      }

      const paymentId =
        (body.data && body.data.id) ||
        qs['data.id'] ||
        (topic === 'payment' ? qs.id : null) ||
        body.paymentId ||
        qs.payment_id ||
        null;

      let storeId =
        qs.storeId ||
        qs.store ||
        body.storeId ||
        (body.metadata && body.metadata.store_id) ||
        (!isMainPlatformHost ? currentStore.id : null);

      if (!storeId && extRef.startsWith('ord_')) {
        const parsed = MercadoPagoStorePayments.parseExternalReference(extRef);
        if (parsed) storeId = parsed.storeId;
      }

      // Si es otro tipo de evento informativo de MP (ej. merchant_order sin paymentId), acusar recibo 200
      if (!paymentId) {
        sendJson(res, 200, { ok: true, ignored: true, reason: 'Webhook recibido sin paymentId' });
        return true;
      }

      const webhookResult = await MercadoPagoStorePayments.processStorePaymentNotification({
        storeId,
        paymentId,
        externalReferenceHint: extRef || null,
        headers: req.headers,
        source: 'webhook'
      });

      sendJson(res, 200, {
        ...webhookResult,
        order: toPublicOrderSummary(webhookResult.order)
      });
    } catch (e) {
      sendJson(res, e.status || 400, { ok: false, code: e.code || undefined, error: e.message });
    }
    return true;
  }

  // 10.9 GET & POST /api/payments/mp/verify-order (Verificación de estado de orden al volver de Checkout Pro — SIN PII)
  if (reqPath === '/api/payments/mp/verify-order' && (req.method === 'GET' || req.method === 'POST')) {
    try {
      let body = {};
      if (req.method === 'POST') {
        const raw = await readBody(req);
        try {
          body = JSON.parse(raw.toString() || '{}');
        } catch (_) {}
      }

      const targetStoreId = body.storeId || qs.store || qs.storeId || currentStore.id;
      const orderId = body.orderId || qs.order_id || qs.orderId || '';
      const paymentId = body.paymentId || qs.payment_id || qs.collection_id || null;

      if (!orderId) {
        sendJson(res, 400, { ok: false, error: 'Se requiere orderId para verificar la orden.' });
        return true;
      }

      if (paymentId) {
        try {
          const verified = await MercadoPagoStorePayments.processStorePaymentNotification({
            storeId: targetStoreId,
            paymentId,
            externalReferenceHint: `ord_${targetStoreId}_${orderId}`,
            source: 'verify_return'
          });
          sendJson(res, 200, {
            ...verified,
            order: toPublicOrderSummary(verified.order)
          });
          return true;
        } catch (verifyErr) {
          console.warn('[verify-order] Aviso verificando paymentId:', verifyErr.message);
        }
      }

      const order = await StoreManager.getSingleStoreOrder(targetStoreId, orderId);
      if (!order) {
        sendJson(res, 404, { ok: false, error: 'Orden no encontrada en esta tienda.' });
        return true;
      }

      sendJson(res, 200, {
        ok: true,
        storeId: targetStoreId,
        orderId: order.id,
        paymentStatus: order.paymentStatus,
        status: order.status,
        order: toPublicOrderSummary(order)
      });
    } catch (e) {
      sendJson(res, e.status || 500, { ok: false, error: e.message });
    }
    return true;
  }

  return false;
}

module.exports = {
  handleMpPaymentRoutes,
  toPublicOrderSummary,
  resetCheckoutRateLimitsForTests
};
