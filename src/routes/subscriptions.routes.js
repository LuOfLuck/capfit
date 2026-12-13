/**
 * CAPFIT — Rutas de Planes y Suscripciones SaaS (Mercado Pago PreApproval)
 */

const StoreManager = require('../store-manager');
const MercadoPagoSubscriptions = require('../mercadopago-subscriptions');
const AuthGuard = require('../auth-guard');
const { readBody, sendJson } = require('../http/utils');

async function handleSubscriptionRoutes({ req, res, reqPath, qs, currentStore }) {
  // 1.05 GET /api/plans (Listado de planes y suscripciones CapFit)
  if (reqPath === '/api/plans' && req.method === 'GET') {
    const plans = StoreManager.getPlansCatalog ? StoreManager.getPlansCatalog() : [];
    const rawTargetId = (qs.store && qs.store !== 'admin_portal' && qs.store !== 'admin' && qs.store !== 'account') ? qs.store : currentStore.id;
    const cleanTargetId = (!rawTargetId || rawTargetId === 'admin_portal' || rawTargetId === 'admin' || rawTargetId === 'account') ? 'principal' : String(rawTargetId).trim().toLowerCase();

    let store = StoreManager.getStoreById(cleanTargetId) || StoreManager.getStoreBySubdomain(cleanTargetId);
    if (!store && cleanTargetId !== 'principal') {
      store = await StoreManager.getStorePublic(cleanTargetId);
    }
    if (!store && cleanTargetId !== 'principal' && req.headers && req.headers.authorization) {
      await AuthGuard.authenticateRequest(req).catch(() => {});
      store = StoreManager.getStoreById(cleanTargetId) || StoreManager.getStoreBySubdomain(cleanTargetId);
    }
    if (!store && cleanTargetId === 'principal') {
      store = StoreManager.getStoreById('principal') || currentStore;
    }

    if (!store) {
      const freeDetails = StoreManager.getPlanDetails ? StoreManager.getPlanDetails('free') : { id: 'free', name: 'FREE', aiMonthlyLimit: 20 };
      sendJson(res, 200, {
        ok: true,
        currentPlanId: 'free',
        currentPlanName: 'FREE',
        storeId: cleanTargetId,
        storeName: cleanTargetId,
        quota: {
          storeId: cleanTargetId,
          storeName: cleanTargetId,
          subdomain: cleanTargetId,
          fullDomain: `${cleanTargetId}.capfit.store`,
          plan: freeDetails.name || 'FREE',
          planId: 'free',
          limit: freeDetails.aiMonthlyLimit || 20,
          used: 0,
          remaining: freeDetails.aiMonthlyLimit || 20,
          period: new Date().toISOString().slice(0, 7),
          percentUsed: 0
        },
        plans
      });
      return true;
    }

    const quota = StoreManager.getAiQuotaStatus(store.id);
    const planId = (store.planId || store.plan || 'free').toLowerCase();
    const planDetails = StoreManager.getPlanDetails ? StoreManager.getPlanDetails(planId) : null;

    sendJson(res, 200, {
      ok: true,
      currentPlanId: planId,
      currentPlanName: (planDetails && planDetails.name) || store.plan || 'FREE',
      storeId: store.id,
      storeName: store.name,
      quota,
      plans
    });
    return true;
  }

  // 1.06 POST /api/subscriptions/create-preapproval (Crear débito automático recurrente con Mercado Pago)
  if (reqPath === '/api/subscriptions/create-preapproval' && req.method === 'POST') {
    try {
      const auth = await AuthGuard.authenticateRequest(req);
      if (!auth.authenticated) {
        sendJson(res, 401, { ok: false, error: auth.error });
        return true;
      }
      const raw = await readBody(req);
      const body = JSON.parse(raw.toString() || '{}');
      let storeId = body.storeId || qs.store || auth.storeId || currentStore.id;
      if (!storeId || storeId === 'admin_portal' || storeId === 'admin' || storeId === 'account') {
        storeId = (auth.storeId && auth.storeId !== 'admin_portal' && auth.storeId !== 'admin' && auth.storeId !== 'account') ? auth.storeId : 'principal';
      }
      let resolvedStore = StoreManager.getStoreById(storeId) || StoreManager.getStoreBySubdomain(storeId);
      if (!resolvedStore && storeId !== 'principal') {
        resolvedStore = await StoreManager.getStorePublic(storeId);
      }
      if (resolvedStore) storeId = resolvedStore.id;

      if (!AuthGuard.canManageStore(auth, storeId)) {
        sendJson(res, 403, { ok: false, error: `No tenés permisos para gestionar la suscripción de la tienda "${storeId}".` });
        return true;
      }
      const host = req.headers.host || '';

      const result = await MercadoPagoSubscriptions.createSubscriptionPreapproval({
        planId: body.planId,
        storeId: storeId,
        payerEmail: body.payerEmail || auth.email,
        backUrl: body.backUrl,
        host: host
      });

      sendJson(res, 200, result);
    } catch (e) {
      console.error('[API Subscriptions Error]', e);
      sendJson(res, 400, { ok: false, error: e.message });
    }
    return true;
  }

  // 1.07 POST /api/subscriptions/webhook (Webhook de Suscripciones SaaS de Mercado Pago)
  if (reqPath === '/api/subscriptions/webhook' && req.method === 'POST') {
    try {
      const raw = await readBody(req);
      const body = JSON.parse(raw.toString() || '{}');
      const result = await MercadoPagoSubscriptions.processWebhook(body, req.headers, qs);
      sendJson(res, 200, result);
    } catch (e) {
      console.error('[Webhook Error]', e);
      sendJson(res, 500, { ok: false, error: e.message });
    }
    return true;
  }

  // 1.08 GET /api/subscriptions/status (Consultar estado de suscripción)
  if (reqPath === '/api/subscriptions/status' && req.method === 'GET') {
    const rawTargetId = qs.store || qs.storeId || currentStore.id;
    const cleanTargetId = (!rawTargetId || rawTargetId === 'admin_portal' || rawTargetId === 'admin' || rawTargetId === 'account') ? 'principal' : String(rawTargetId).trim().toLowerCase();
    const auth = await AuthGuard.authenticateRequest(req);
    let store = StoreManager.getStoreById(cleanTargetId) || StoreManager.getStoreBySubdomain(cleanTargetId);
    if (!store && cleanTargetId !== 'principal') {
      store = await StoreManager.getStorePublic(cleanTargetId);
    }
    if (!store && cleanTargetId === 'principal') {
      store = StoreManager.getStoreById('principal') || currentStore;
    }
    if (!store) {
      sendJson(res, 404, { ok: false, error: `Tienda "${cleanTargetId}" no encontrada.` });
      return true;
    }
    const quota = StoreManager.getAiQuotaStatus(store.id);
    const planDetails = StoreManager.getPlanDetails(store.planId || store.plan);
    const isAuthorizedAdmin = auth.authenticated && AuthGuard.canManageStore(auth, store.id);
    const mpStatus = MercadoPagoSubscriptions.getCredentialsStatus();

    sendJson(res, 200, {
      ok: true,
      storeId: store.id,
      storeName: store.name,
      plan: planDetails,
      subscriptionStatus: store.subscriptionStatus || 'active',
      preapprovalId: isAuthorizedAdmin ? (store.preapprovalId || store.subscriptionId || null) : undefined,
      subscribedAt: store.subscribedAt || null,
      quota,
      mercadoPago: {
        configured: mpStatus.configured,
        isSandbox: mpStatus.isSandbox
      }
    });
    return true;
  }

  // 1.09 POST /api/subscriptions/cancel (Cancelar débito automático y volver a plan FREE)
  if (reqPath === '/api/subscriptions/cancel' && req.method === 'POST') {
    try {
      const auth = await AuthGuard.authenticateRequest(req);
      if (!auth.authenticated) {
        sendJson(res, 401, { ok: false, error: auth.error });
        return true;
      }
      const raw = await readBody(req);
      const body = JSON.parse(raw.toString() || '{}');
      let targetStoreId = body.storeId || qs.store || auth.storeId || currentStore.id;
      if (!targetStoreId || targetStoreId === 'admin_portal' || targetStoreId === 'admin') {
        targetStoreId = (auth.storeId && auth.storeId !== 'admin_portal' && auth.storeId !== 'admin') ? auth.storeId : 'principal';
      }
      if (!AuthGuard.canManageStore(auth, targetStoreId)) {
        sendJson(res, 403, { ok: false, error: `No tenés permisos para cancelar la suscripción de "${targetStoreId}".` });
        return true;
      }
      const result = await MercadoPagoSubscriptions.cancelSubscription(targetStoreId);
      sendJson(res, 200, result);
    } catch (e) {
      sendJson(res, 400, { ok: false, error: e.message });
    }
    return true;
  }

  // 1.095 GET /api/subscriptions/config
  if (reqPath === '/api/subscriptions/config' && req.method === 'GET') {
    const auth = await AuthGuard.authenticateRequest(req);
    if (!auth.authenticated) {
      sendJson(res, 401, { ok: false, error: auth.error });
      return true;
    }
    if (auth.role !== 'superadmin') {
      sendJson(res, 403, { ok: false, error: 'Solo el SuperAdmin puede consultar la configuración de credenciales de pasarela.' });
      return true;
    }
    sendJson(res, 200, {
      ok: true,
      config: MercadoPagoSubscriptions.getCredentialsStatus()
    });
    return true;
  }

  // POST /api/admin/subscriptions/config
  if (reqPath === '/api/admin/subscriptions/config' && req.method === 'POST') {
    try {
      const auth = await AuthGuard.authenticateRequest(req);
      if (!auth.authenticated) {
        sendJson(res, 401, { ok: false, error: auth.error });
        return true;
      }
      if (auth.role !== 'superadmin') {
        sendJson(res, 403, { ok: false, error: 'Solo el SuperAdmin de la plataforma puede modificar las credenciales de Mercado Pago.' });
        return true;
      }
      const raw = await readBody(req);
      const creds = JSON.parse(raw.toString() || '{}');
      const updated = MercadoPagoSubscriptions.setCredentials(creds);
      sendJson(res, 200, { ok: true, message: 'Credenciales de Mercado Pago actualizadas.', status: updated });
    } catch (e) {
      sendJson(res, 400, { ok: false, error: e.message });
    }
    return true;
  }

  // 1.0955 POST o GET /api/subscriptions/config/test (Probar conexión con Mercado Pago — Solo SuperAdmin)
  if ((reqPath === '/api/subscriptions/config/test' || reqPath === '/api/admin/subscriptions/test') && (req.method === 'POST' || req.method === 'GET')) {
    try {
      const auth = await AuthGuard.authenticateRequest(req);
      if (!auth.authenticated) {
        sendJson(res, 401, { ok: false, error: auth.error });
        return true;
      }
      if (auth.role !== 'superadmin') {
        sendJson(res, 403, { ok: false, error: 'Solo el SuperAdmin puede probar credenciales de pasarela.' });
        return true;
      }
      let customToken = null;
      if (req.method === 'POST') {
        const raw = await readBody(req);
        const parsed = JSON.parse(raw.toString() || '{}');
        if (parsed.token) customToken = parsed.token;
      }
      const testResult = await MercadoPagoSubscriptions.testConnection(customToken);
      sendJson(res, 200, testResult);
    } catch (e) {
      sendJson(res, 500, { ok: false, error: e.message });
    }
    return true;
  }

  // 1.096 POST /api/subscriptions/simulate-approval (Simulación de activación — BLOQUEADA en producción)
  if (reqPath === '/api/subscriptions/simulate-approval' && req.method === 'POST') {
    const isSimulationAllowed =
      process.env.NODE_ENV !== 'production' &&
      !process.env.VERCEL &&
      (process.env.NODE_ENV === 'development' || process.env.ALLOW_SUBSCRIPTION_SIMULATION === 'true');

    if (!isSimulationAllowed) {
      sendJson(res, 403, {
        ok: false,
        error: 'La aprobación simulada de suscripciones está deshabilitada en este entorno. Los planes solo se activan mediante confirmación verificada de pasarela.'
      });
      return true;
    }

    try {
      const auth = await AuthGuard.authenticateRequest(req);
      if (!auth.authenticated) {
        sendJson(res, 401, { ok: false, error: auth.error });
        return true;
      }

      const raw = await readBody(req);
      const { storeId, planId } = JSON.parse(raw.toString() || '{}');
      const targetStore = storeId || currentStore.id;

      if (!AuthGuard.canManageStore(auth, targetStore)) {
        sendJson(res, 403, { ok: false, error: `No tenés permisos para administrar la tienda "${targetStore}".` });
        return true;
      }

      const plan = StoreManager.getPlanDetails(planId);
      if (!plan) throw new Error('Plan no válido');

      const updated = StoreManager.updateStore(targetStore, {
        plan: plan.name,
        planId: plan.id,
        aiMonthlyLimit: plan.generations_per_month,
        subscriptionStatus: 'active',
        subscriptionId: `sim_appr_${Date.now()}`,
        subscribedAt: new Date().toISOString()
      });

      sendJson(res, 200, {
        ok: true,
        message: `Plan "${plan.name}" activado exitosamente en ${updated.name} (Modo desarrollo controlado)`,
        store: updated,
        aiQuota: StoreManager.getAiQuotaStatus(updated.id)
      });
    } catch (e) {
      sendJson(res, 400, { ok: false, error: e.message });
    }
    return true;
  }

  return false;
}

module.exports = {
  handleSubscriptionRoutes
};
