/**
 * CAPFIT — Rutas de Planes y Suscripciones SaaS (Mercado Pago PreApproval)
 */

const StoreManager = require('../store-manager');
const MercadoPagoSubscriptions = require('../mercadopago-subscriptions');
const AuthGuard = require('../auth-guard');
const { readBody, sendJson } = require('../http/utils');

function sanitizeTargetStoreId(rawTargetId, fallbackId) {
  const clean = String(rawTargetId || '').trim().toLowerCase();
  if (!clean || clean === 'admin_portal' || clean === 'admin' || clean === 'account') {
    const fb = String(fallbackId || 'principal').trim().toLowerCase();
    return (!fb || fb === 'admin_portal' || fb === 'admin' || fb === 'account') ? 'principal' : fb;
  }
  return clean;
}

async function resolveStoreForSubscription(rawId, fallbackId) {
  const cleanTargetId = sanitizeTargetStoreId(rawId, fallbackId);
  let store = StoreManager.getStoreById(cleanTargetId) || StoreManager.getStoreBySubdomain(cleanTargetId);
  if (!store && cleanTargetId !== 'principal') {
    store = await StoreManager.getStorePublic(cleanTargetId);
  }
  if (!store && cleanTargetId === 'principal') {
    store = StoreManager.getStoreById('principal');
  }
  if (store && typeof StoreManager.reconcileStoreSubscriptionState === 'function') {
    store = await StoreManager.reconcileStoreSubscriptionState(store);
  }
  return { cleanTargetId, store };
}

async function handleSubscriptionRoutes({ req, res, reqPath, qs, currentStore }) {
  // 1.05 GET /api/plans (Catálogo oficial + estado completo de suscripción de la tienda — SUB-01, SUB-04)
  if (reqPath === '/api/plans' && req.method === 'GET') {
    const plans = StoreManager.getPlansCatalog ? StoreManager.getPlansCatalog() : [];
    const { cleanTargetId, store } = await resolveStoreForSubscription(qs.store || qs.storeId, currentStore.id);

    if (!store) {
      const freeDetails = StoreManager.getPlanDetails('free');
      sendJson(res, 200, {
        ok: true,
        currentPlanId: 'free',
        currentPlanName: 'FREE',
        subscriptionStatus: 'active',
        subscriptionExpiresAt: null,
        gracePeriodEndsAt: null,
        pendingPlanId: null,
        subscriptionAccess: { status: 'active', canAccessStore: true, canReceiveOrders: true, canUseAiTryOn: true },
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
          period: StoreManager.getCurrentAiPeriod(),
          percentUsed: 0
        },
        plans
      });
      return true;
    }

    const quota = StoreManager.getAiQuotaStatus(store.id);
    const planId = (store.planId || store.plan || 'free').toLowerCase();
    const planDetails = StoreManager.getPlanDetails(planId);
    const subscriptionAccess = StoreManager.getStoreSubscriptionAccess(store);

    sendJson(res, 200, {
      ok: true,
      currentPlanId: planDetails.id,
      currentPlanName: planDetails.name,
      subscriptionStatus: store.subscriptionStatus || 'active',
      subscriptionExpiresAt: store.subscriptionExpiresAt || null,
      gracePeriodEndsAt: store.gracePeriodEndsAt || null,
      pendingPlanId: store.pendingPlanId || null,
      subscriptionAccess,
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
      const { cleanTargetId, store } = await resolveStoreForSubscription(
        body.storeId || qs.store || auth.storeId,
        currentStore.id
      );
      const targetStoreId = store ? store.id : cleanTargetId;

      if (!AuthGuard.canManageStore(auth, targetStoreId)) {
        sendJson(res, 403, { ok: false, error: `No tenés permisos para gestionar la suscripción de la tienda "${targetStoreId}".` });
        return true;
      }

      const host = (req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
      const result = await MercadoPagoSubscriptions.createSubscriptionPreapproval({
        planId: body.planId,
        storeId: targetStoreId,
        payerEmail: body.payerEmail || auth.email,
        backUrl: body.backUrl,
        host
      });

      sendJson(res, 200, result);
    } catch (e) {
      console.error('[API Subscriptions Error]', e.message);
      sendJson(res, e.status || 400, { ok: false, code: e.code || undefined, error: e.message });
    }
    return true;
  }

  // 1.065 POST /api/subscriptions/verify (Verificación activa server-side al volver de MP — SUB-04)
  if (reqPath === '/api/subscriptions/verify' && req.method === 'POST') {
    try {
      const auth = await AuthGuard.authenticateRequest(req);
      if (!auth.authenticated) {
        sendJson(res, 401, { ok: false, error: auth.error });
        return true;
      }
      const raw = await readBody(req);
      const body = JSON.parse(raw.toString() || '{}');
      const { cleanTargetId, store } = await resolveStoreForSubscription(
        body.storeId || qs.store || auth.storeId,
        currentStore.id
      );
      const targetStoreId = store ? store.id : cleanTargetId;

      if (!AuthGuard.canManageStore(auth, targetStoreId)) {
        sendJson(res, 403, { ok: false, error: `No tenés permisos para verificar la suscripción de "${targetStoreId}".` });
        return true;
      }

      const verified = await MercadoPagoSubscriptions.verifyPendingSubscription({
        storeId: targetStoreId,
        preapprovalId: body.preapprovalId || qs.preapproval_id || null
      });
      sendJson(res, 200, verified);
    } catch (e) {
      sendJson(res, e.status || 400, { ok: false, code: e.code || undefined, error: e.message });
    }
    return true;
  }

  // 1.07 POST /api/subscriptions/webhook (Webhook de Suscripciones SaaS de Mercado Pago — SEC-01)
  if (reqPath === '/api/subscriptions/webhook' && req.method === 'POST') {
    try {
      const raw = await readBody(req);
      const body = JSON.parse(raw.toString() || '{}');
      const result = await MercadoPagoSubscriptions.processWebhook(body, req.headers, qs);
      const httpStatus = (result && result.status) ? result.status : (result && result.ok ? 200 : 400);
      sendJson(res, httpStatus, result);
    } catch (e) {
      console.error('[Webhook Error]', e);
      sendJson(res, e.status || 500, { ok: false, error: e.message });
    }
    return true;
  }

  // 1.08 GET /api/subscriptions/status (Consultar estado de suscripción)
  if (reqPath === '/api/subscriptions/status' && req.method === 'GET') {
    const auth = await AuthGuard.authenticateRequest(req);
    const { cleanTargetId, store } = await resolveStoreForSubscription(qs.store || qs.storeId, currentStore.id);
    if (!store) {
      sendJson(res, 404, { ok: false, error: `Tienda "${cleanTargetId}" no encontrada.` });
      return true;
    }
    const quota = StoreManager.getAiQuotaStatus(store.id);
    const planDetails = StoreManager.getPlanDetails(store.planId || store.plan);
    const isAuthorizedAdmin = auth.authenticated && AuthGuard.canManageStore(auth, store.id);
    const mpStatus = MercadoPagoSubscriptions.getCredentialsStatus();
    const subscriptionAccess = StoreManager.getStoreSubscriptionAccess(store);

    sendJson(res, 200, {
      ok: true,
      storeId: store.id,
      storeName: store.name,
      plan: planDetails,
      subscriptionStatus: store.subscriptionStatus || 'active',
      subscriptionExpiresAt: store.subscriptionExpiresAt || null,
      gracePeriodEndsAt: store.gracePeriodEndsAt || null,
      pendingPlanId: isAuthorizedAdmin ? (store.pendingPlanId || null) : undefined,
      preapprovalId: isAuthorizedAdmin ? (store.preapprovalId || store.subscriptionId || null) : undefined,
      subscribedAt: store.subscribedAt || null,
      subscriptionAccess,
      quota,
      mercadoPago: {
        configured: mpStatus.configured,
        isSandbox: mpStatus.isSandbox
      }
    });
    return true;
  }

  // 1.09 POST /api/subscriptions/cancel (Cancelar débito automático en MP y programar baja a FREE al fin de ciclo)
  if (reqPath === '/api/subscriptions/cancel' && req.method === 'POST') {
    try {
      const auth = await AuthGuard.authenticateRequest(req);
      if (!auth.authenticated) {
        sendJson(res, 401, { ok: false, error: auth.error });
        return true;
      }
      const raw = await readBody(req);
      const body = JSON.parse(raw.toString() || '{}');
      const { cleanTargetId, store } = await resolveStoreForSubscription(
        body.storeId || qs.store || auth.storeId,
        currentStore.id
      );
      const targetStoreId = store ? store.id : cleanTargetId;

      if (!AuthGuard.canManageStore(auth, targetStoreId)) {
        sendJson(res, 403, { ok: false, error: `No tenés permisos para cancelar la suscripción de "${targetStoreId}".` });
        return true;
      }
      const result = await MercadoPagoSubscriptions.cancelSubscription(targetStoreId);
      sendJson(res, 200, result);
    } catch (e) {
      sendJson(res, e.status || 400, { ok: false, code: e.code || undefined, error: e.message });
    }
    return true;
  }

  // 1.095 GET /api/subscriptions/config (Solo SuperAdmin)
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

  // POST /api/admin/subscriptions/config (Solo SuperAdmin — sin escritura en disco, SUB-08)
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
      sendJson(res, 200, {
        ok: true,
        message: 'Credenciales de Mercado Pago actualizadas en memoria. Para persistencia en producción, configuralas en las variables de entorno de Vercel.',
        status: updated
      });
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

  // 1.096 POST /api/subscriptions/simulate-approval — DESHABILITADO PERMANENTEMENTE (Decisión Q4 / SUB-07)
  if (reqPath === '/api/subscriptions/simulate-approval' && req.method === 'POST') {
    sendJson(res, 403, {
      ok: false,
      code: 'SIMULATED_APPROVAL_DISABLED',
      error: 'La aprobación simulada de suscripciones fue eliminada. Los planes solo se activan mediante confirmación verificada contra la API oficial de Mercado Pago.'
    });
    return true;
  }

  return false;
}

module.exports = {
  handleSubscriptionRoutes
};
