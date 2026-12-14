/**
 * CAPFIT — Servicio de Suscripciones Recurrentes SaaS con Mercado Pago (PreApproval)
 *
 * Seguridad y Reglas de Negocio (Fase 3):
 * - SEC-01: Firma HMAC-SHA256 obligatoria + anti-replay `ts` (mp-webhook-signature.js),
 *   consulta SIEMPRE a la API oficial de Mercado Pago (cero fallback a body no confiable),
 *   validación estricta de moneda ARS + monto del plan, e idempotencia distribuida (`claimWebhookEvent`).
 * - SUB-01: Validación estricta de planes (`getPlanDetailsStrict`, sin fallback silencioso a Starter).
 * - SUB-02: Al bajar a FREE o cancelar, cancela primero el PreApproval activo en Mercado Pago;
 *   mantiene el plan pago hasta `subscriptionExpiresAt` (`cancelling`) y degrada a FREE al vencer.
 * - SUB-03: Al iniciar un cambio de plan guarda `pendingPreapprovalId`/`pendingPlanId` sin pisar
 *   el plan/estado activo ni el `preapprovalId` anterior (que se cancela recién al confirmarse el nuevo).
 * - SUB-04: `back_url` válida con query params ANTES de `#suscripcion` + verificación server-side `verifyPendingSubscription`.
 * - SUB-05: Procesa `subscription_authorized_payment` (renovación +30 días o período de gracia automático de 7 días).
 * - SUB-06: Todas las actualizaciones en Firestore esperan `await StoreManager.updateStoreAndSync`.
 * - SUB-07: Sin email personal hardcodeado y sin simuladores falsos (`sim_sub_*`).
 * - SUB-08: Credenciales exclusivamente desde variables de entorno (cero escritura en disco en texto plano).
 */

const StoreManager = require('./store-manager');
const FirebaseDb = require('./firebase-db');
const { verifyMercadoPagoWebhookSignature } = require('./services/mp-webhook-signature');

const MP_API_BASE = 'https://api.mercadopago.com';
const DAY_MS = 24 * 60 * 60 * 1000;
const BILLING_CYCLE_DAYS = 30;
const GRACE_PERIOD_DAYS = 7;

// Sobrescrituras únicamente en memoria (SUB-08: jamás se persisten secretos en disco en texto plano)
const _runtimeOverrides = {
  accessToken: '',
  publicKey: '',
  webhookSecret: '',
  testBuyerEmail: ''
};

let _cachedCollectorInfo = null;
let _cachedTestBuyer = null;

function addDaysIso(days, fromMs = Date.now()) {
  return new Date(fromMs + days * DAY_MS).toISOString();
}

function getAccessToken() {
  return (
    process.env.MERCADO_PAGO_ACCESS_TOKEN ||
    process.env.MP_ACCESS_TOKEN ||
    _runtimeOverrides.accessToken ||
    ''
  ).trim();
}

function getPublicKey() {
  return (
    process.env.MERCADO_PAGO_PUBLIC_KEY ||
    process.env.MP_PUBLIC_KEY ||
    _runtimeOverrides.publicKey ||
    ''
  ).trim();
}

function getWebhookSecret() {
  return (
    process.env.MERCADO_PAGO_WEBHOOK_SECRET ||
    process.env.MP_WEBHOOK_SECRET ||
    _runtimeOverrides.webhookSecret ||
    ''
  ).trim();
}

function getTestBuyerEmailOverride() {
  return (process.env.MERCADO_PAGO_TEST_BUYER_EMAIL || _runtimeOverrides.testBuyerEmail || '').trim();
}

function setCredentials(creds = {}) {
  if (creds.accessToken !== undefined) _runtimeOverrides.accessToken = String(creds.accessToken || '').trim();
  if (creds.publicKey !== undefined) _runtimeOverrides.publicKey = String(creds.publicKey || '').trim();
  if (creds.webhookSecret !== undefined) _runtimeOverrides.webhookSecret = String(creds.webhookSecret || '').trim();
  if (creds.testBuyerEmail !== undefined) _runtimeOverrides.testBuyerEmail = String(creds.testBuyerEmail || '').trim();

  _cachedCollectorInfo = null;
  _cachedTestBuyer = null;

  const token = getAccessToken();
  return {
    hasAccessToken: Boolean(token),
    hasPublicKey: Boolean(getPublicKey()),
    hasWebhookSecret: Boolean(getWebhookSecret()),
    isSandbox: token ? token.startsWith('TEST-') : true,
    persistedToDisk: false,
    note: 'En Vercel/Serverless las credenciales deben configurarse mediante variables de entorno.'
  };
}

function getCredentialsStatus() {
  const envToken = (process.env.MERCADO_PAGO_ACCESS_TOKEN || process.env.MP_ACCESS_TOKEN || '').trim();
  const token = getAccessToken();
  return {
    configured: Boolean(token),
    source: envToken ? 'environment' : (token ? 'runtime_memory' : 'none'),
    hasAccessToken: Boolean(token),
    hasPublicKey: Boolean(getPublicKey()),
    hasWebhookSecret: Boolean(getWebhookSecret()),
    isSandbox: token ? token.startsWith('TEST-') : true,
    maskedToken: token && token.length >= 8 ? `••••••••${token.substring(token.length - 4)}` : ''
  };
}

function isValidEmailFormat(email) {
  if (!email || typeof email !== 'string') return false;
  const trimmed = email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(trimmed)) return false;
  if (trimmed.endsWith('.shop') || trimmed.includes('ejemplo.com') || trimmed.includes('example.com')) {
    return false;
  }
  return true;
}

/**
 * Parsea `external_reference` oficial de suscripciones: `sub_{storeId}_{planId}_{timestamp}`
 */
function parseSubscriptionExternalReference(extRef) {
  if (!extRef || typeof extRef !== 'string') return null;
  const trimmed = extRef.trim();
  if (!trimmed.startsWith('sub_')) return null;
  const parts = trimmed.split('_');
  if (parts.length < 4) return null;
  // Formato: sub_<storeId>_<planId>_<timestamp>; soporta guiones bajos en storeId tomando los últimos 2 segmentos
  const timestampPart = parts[parts.length - 1];
  const planId = parts[parts.length - 2];
  const storeId = parts.slice(1, parts.length - 2).join('_');
  if (!storeId || !planId || !/^\d+$/.test(timestampPart)) return null;
  return { storeId, planId: planId.toLowerCase(), timestamp: timestampPart };
}

async function getCollectorInfo(token, fetchImpl = global.fetch) {
  if (_cachedCollectorInfo && _cachedCollectorInfo.token === token) {
    return _cachedCollectorInfo;
  }
  try {
    const res = await fetchImpl(`${MP_API_BASE}/users/me`, {
      headers: { Authorization: `Bearer ${token}` }
    });
    if (res && res.ok) {
      const data = await res.json();
      const email = data.email || '';
      const isTestUser = email.endsWith('@testuser.com') || email.startsWith('test_user_') || token.startsWith('TEST-');
      _cachedCollectorInfo = {
        token,
        id: data.id,
        email,
        site_id: data.site_id || 'MLA',
        isTestUser: Boolean(isTestUser)
      };
      return _cachedCollectorInfo;
    }
  } catch (e) {
    console.warn('[Mercado Pago Subscriptions] No se pudo obtener /users/me:', e.message);
  }
  return {
    token,
    id: null,
    email: '',
    site_id: 'MLA',
    isTestUser: token.startsWith('TEST-')
  };
}

async function testConnection(customToken = null, fetchImpl = global.fetch) {
  const token = (customToken && typeof customToken === 'string' && customToken.trim()) ? customToken.trim() : getAccessToken();
  if (!token) {
    return { ok: false, error: 'No hay MERCADO_PAGO_ACCESS_TOKEN configurado en las variables de entorno.' };
  }
  const info = await getCollectorInfo(token, fetchImpl);
  if (!info || !info.id) {
    return { ok: false, error: 'No se pudo autenticar con Mercado Pago. Verificá que el Access Token sea válido.' };
  }
  return {
    ok: true,
    collectorId: info.id,
    siteId: info.site_id,
    isTestUser: info.isTestUser
  };
}

async function getOrGenerateTestBuyer(token, fetchImpl = global.fetch) {
  const overrideEmail = getTestBuyerEmailOverride();
  if (overrideEmail) return overrideEmail;
  if (_cachedTestBuyer && _cachedTestBuyer.email) return _cachedTestBuyer.email;

  try {
    const res = await fetchImpl(`${MP_API_BASE}/users/test_user`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ site_id: 'MLA', description: 'CAPFIT Test Buyer' })
    });

    if (res && res.ok) {
      const data = await res.json();
      if (data && data.email) {
        _cachedTestBuyer = data;
        _runtimeOverrides.testBuyerEmail = data.email;
        await new Promise(resolve => setTimeout(resolve, 1000));
        return data.email;
      }
    }
  } catch (e) {
    console.warn('[Mercado Pago Subscriptions] No se pudo generar test buyer:', e.message);
  }
  return null;
}

/**
 * Cancela un PreApproval en la API oficial de Mercado Pago (SUB-02).
 * Si MP falla (salvo que ya estuviera cancelado/404), lanza error para impedir doble cobro silencioso.
 */
async function cancelMercadoPagoPreapproval(preapprovalId, token, fetchImpl = global.fetch) {
  if (!preapprovalId || preapprovalId === 'free_tier' || String(preapprovalId).startsWith('sim_')) {
    return { ok: true, skipped: true };
  }
  if (!token) {
    const err = new Error('No se puede cancelar la suscripción activa porque falta MERCADO_PAGO_ACCESS_TOKEN en el servidor.');
    err.status = 503;
    err.code = 'MP_TOKEN_MISSING';
    throw err;
  }

  const res = await fetchImpl(`${MP_API_BASE}/preapproval/${encodeURIComponent(String(preapprovalId))}`, {
    method: 'PUT',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ status: 'cancelled' })
  });

  if (res && (res.ok || res.status === 404)) {
    return { ok: true, preapprovalId: String(preapprovalId) };
  }

  const errBody = res ? await res.json().catch(() => ({})) : {};
  const msg = String(errBody.message || errBody.error || `HTTP ${res ? res.status : 'NETWORK'}`);
  // Si MP indica que ya está cancelado, considerarlo exitoso
  if (/already\s+cancelled|cannot\s+cancel.*cancelled|status.*cancelled/i.test(msg)) {
    return { ok: true, alreadyCancelled: true, preapprovalId: String(preapprovalId) };
  }

  const err = new Error(`Mercado Pago no confirmó la cancelación del débito automático (${preapprovalId}): ${msg}. No se modificó el estado para evitar doble cobro.`);
  err.status = 502;
  err.code = 'MP_CANCEL_FAILED';
  throw err;
}

/**
 * Construye una `back_url` válida con query params ANTES de `#suscripcion` (SUB-04).
 */
function buildSubscriptionBackUrl({ storeId, planId, backUrl, host }) {
  if (backUrl && /^https:\/\//i.test(String(backUrl).trim())) {
    return String(backUrl).trim();
  }
  const cleanHost = String(host || '').toLowerCase().split(':')[0].trim();
  const useAdminDomain =
    !cleanHost ||
    cleanHost.includes('localhost') ||
    cleanHost.includes('127.0.0.1') ||
    cleanHost.endsWith('.capfit.store');

  const base = useAdminDomain
    ? 'https://admin.capfit.store/'
    : `https://${cleanHost}/admin`;

  return `${base}?sub_return=1&plan=${encodeURIComponent(planId)}&store=${encodeURIComponent(storeId)}#suscripcion`;
}

/**
 * Aplica la activación verificada de un plan pago en la tienda (usado por webhook y verifyPendingSubscription).
 * Cancela automáticamente el PreApproval anterior si la tienda estaba en otro plan pago (SUB-02 / SUB-03).
 */
async function activateVerifiedSubscriptionPlan({ store, plan, preapprovalId, payerEmail, token, fetchImpl = global.fetch }) {
  const previousPreapprovalId = store.preapprovalId || store.subscriptionId;
  const newPreapprovalId = String(preapprovalId);

  // Si la tienda tenía una suscripción paga anterior distinta, cancelarla en MP para evitar doble cobro
  if (
    previousPreapprovalId &&
    previousPreapprovalId !== newPreapprovalId &&
    previousPreapprovalId !== 'free_tier' &&
    !String(previousPreapprovalId).startsWith('sim_')
  ) {
    try {
      await cancelMercadoPagoPreapproval(previousPreapprovalId, token, fetchImpl);
    } catch (cancelOldErr) {
      console.warn(`[Mercado Pago Subscriptions] Aviso cancelando preapproval anterior ${previousPreapprovalId}:`, cancelOldErr.message);
    }
  }

  const nowIso = new Date().toISOString();
  const expiresAtIso = addDaysIso(BILLING_CYCLE_DAYS);

  const updated = await StoreManager.updateStoreAndSync(store.id, {
    plan: plan.name,
    planId: plan.id,
    aiMonthlyLimit: plan.generations_per_month,
    subscriptionStatus: 'active',
    subscriptionId: newPreapprovalId,
    preapprovalId: newPreapprovalId,
    pendingPreapprovalId: null,
    pendingPlanId: null,
    payerEmail: payerEmail || store.payerEmail || null,
    subscribedAt: nowIso,
    subscriptionExpiresAt: expiresAtIso,
    gracePeriodEndsAt: null
  });

  return updated;
}

/**
 * Crea o inicializa la suscripción recurrente en Mercado Pago (PreApproval).
 * - Valida el plan de forma estricta (`getPlanDetailsStrict`, SUB-01).
 * - Si el usuario elige FREE, delega en `cancelSubscription` para cancelar primero el PreApproval en MP (SUB-02).
 * - Guarda `pendingPreapprovalId` / `pendingPlanId` SIN sobrescribir el plan ni el `preapprovalId` activo (SUB-03).
 * - Sin fallback de email personal ni simulador falso (SUB-07).
 */
async function createSubscriptionPreapproval({ planId, storeId, payerEmail, backUrl, host, fetchImpl = global.fetch }) {
  const cleanPlanId = String(planId || '').trim().toLowerCase();
  const plan = StoreManager.getPlanDetailsStrict(cleanPlanId);
  if (!plan) {
    const err = new Error(`Plan "${planId}" no encontrado en el catálogo oficial.`);
    err.status = 400;
    err.code = 'INVALID_PLAN';
    throw err;
  }

  const store = StoreManager.getStoreById(storeId) || await StoreManager.getStorePublic(storeId);
  if (!store) {
    const err = new Error(`Tienda "${storeId}" no encontrada.`);
    err.status = 404;
    throw err;
  }

  // 1. Plan FREE: Si tiene suscripción paga activa, cancelar en MP respetando el ciclo abonado (SUB-02)
  if (plan.id === 'free' || plan.price_monthly_ars === 0) {
    const hasPaidActiveSub = Boolean(
      store.preapprovalId &&
      store.preapprovalId !== 'free_tier' &&
      !String(store.preapprovalId).startsWith('sim_')
    );
    if (hasPaidActiveSub) {
      return cancelSubscription(store.id, { fetchImpl });
    }

    const updated = await StoreManager.updateStoreAndSync(store.id, {
      plan: plan.name,
      planId: plan.id,
      aiMonthlyLimit: plan.generations_per_month,
      subscriptionStatus: 'active',
      subscriptionId: 'free_tier',
      preapprovalId: null,
      pendingPreapprovalId: null,
      pendingPlanId: null,
      subscriptionExpiresAt: null,
      gracePeriodEndsAt: null,
      subscribedAt: new Date().toISOString()
    });

    return {
      ok: true,
      plan,
      store: updated,
      type: 'free_instant_activation',
      message: 'Plan FREE activado exitosamente.',
      init_point: null
    };
  }

  // 2. Planes de Pago (STARTER, GROWTH, PRO, ENTERPRISE): Exige token oficial de MP (cero simuladores, SUB-07)
  const token = getAccessToken();
  if (!token) {
    const err = new Error('MERCADO_PAGO_ACCESS_TOKEN no está configurado en el servidor. No se puede iniciar el débito automático.');
    err.status = 503;
    err.code = 'MP_SUBSCRIPTIONS_NOT_CONFIGURED';
    throw err;
  }

  const returnUrl = buildSubscriptionBackUrl({ storeId: store.id, planId: plan.id, backUrl, host });
  const externalReference = `sub_${store.id}_${plan.id}_${Date.now()}`;
  const collector = await getCollectorInfo(token, fetchImpl);

  let effectiveEmail = String(payerEmail || '').trim().toLowerCase();

  if (collector.isTestUser) {
    if (!effectiveEmail || !effectiveEmail.endsWith('@testuser.com') || effectiveEmail === collector.email) {
      const testBuyerEmail = await getOrGenerateTestBuyer(token, fetchImpl);
      if (!testBuyerEmail) {
        const err = new Error('No se pudo obtener un comprador de prueba (@testuser.com) de Mercado Pago. Configurá MERCADO_PAGO_TEST_BUYER_EMAIL.');
        err.status = 400;
        err.code = 'TEST_BUYER_REQUIRED';
        throw err;
      }
      effectiveEmail = testBuyerEmail;
    }
  } else {
    // SUB-07: Jamás usar un email personal hardcodeado; usar el email real del usuario o del dueño de la tienda
    if (!isValidEmailFormat(effectiveEmail)) {
      effectiveEmail = isValidEmailFormat(store.ownerEmail) ? String(store.ownerEmail).trim().toLowerCase() : '';
    }
    if (!effectiveEmail) {
      const err = new Error('Se requiere un correo electrónico real y válido para generar la suscripción en Mercado Pago.');
      err.status = 400;
      err.code = 'PAYER_EMAIL_REQUIRED';
      throw err;
    }
    if (collector.email && effectiveEmail === collector.email.toLowerCase()) {
      const err = new Error('El correo del pagador no puede coincidir con la cuenta cobradora de CapFit en Mercado Pago.');
      err.status = 400;
      err.code = 'PAYER_SAME_AS_COLLECTOR';
      throw err;
    }
  }

  const payload = {
    reason: `Suscripción Mensual CAPFIT - Plan ${plan.name} (${store.name})`,
    auto_recurring: {
      frequency: 1,
      frequency_type: 'months',
      transaction_amount: Number(plan.price_monthly_ars),
      currency_id: 'ARS'
    },
    back_url: returnUrl,
    payer_email: effectiveEmail,
    external_reference: externalReference
  };

  let mpResponse = await fetchImpl(`${MP_API_BASE}/preapproval`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(payload)
  });

  let mpData = await mpResponse.json().catch(() => ({}));

  if (!mpResponse.ok && collector.isTestUser) {
    const rawErr = JSON.stringify(mpData);
    if (rawErr.includes('Both payer and collector must be real or test users') || rawErr.includes('User bad request')) {
      _runtimeOverrides.testBuyerEmail = '';
      _cachedTestBuyer = null;
      const freshBuyer = await getOrGenerateTestBuyer(token, fetchImpl);
      if (freshBuyer) {
        payload.payer_email = freshBuyer;
        effectiveEmail = freshBuyer;
        const retryRes = await fetchImpl(`${MP_API_BASE}/preapproval`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify(payload)
        });
        if (retryRes && retryRes.ok) {
          mpResponse = retryRes;
          mpData = await retryRes.json().catch(() => ({}));
        }
      }
    }
  }

  if (mpResponse && mpResponse.ok && (mpData.init_point || mpData.id)) {
    // SUB-03 & SUB-06: Guardar en campos pendientes SIN pisar plan/estado/preapprovalId activo y esperar Firestore
    await StoreManager.updateStoreAndSync(store.id, {
      pendingPreapprovalId: String(mpData.id),
      pendingPlanId: plan.id,
      payerEmail: effectiveEmail
    });

    return {
      ok: true,
      plan,
      amount_ars: plan.price_monthly_ars,
      preapproval_id: mpData.id,
      init_point: mpData.init_point,
      sandbox_init_point: mpData.sandbox_init_point || mpData.init_point,
      external_reference: externalReference,
      back_url: returnUrl,
      mode: collector.isTestUser ? 'sandbox' : 'production'
    };
  }

  const errMsg = (mpData && (mpData.message || mpData.error)) || `HTTP ${mpResponse ? mpResponse.status : 'NETWORK'}`;
  const err = new Error(`Error al crear suscripción en Mercado Pago: ${errMsg}`);
  err.status = 502;
  throw err;
}

/**
 * Consulta una suscripción directamente en la API oficial de Mercado Pago (`GET /preapproval/{id}`)
 */
async function fetchPreapprovalFromMp(preapprovalId, token, fetchImpl = global.fetch) {
  const res = await fetchImpl(`${MP_API_BASE}/preapproval/${encodeURIComponent(String(preapprovalId))}`, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json'
    }
  });
  if (!res || !res.ok) {
    const errBody = res ? await res.json().catch(() => ({})) : {};
    const err = new Error(errBody.message || `Mercado Pago devolvió HTTP ${res ? res.status : 'NETWORK'} al consultar preapproval ${preapprovalId}`);
    err.status = res && res.status === 404 ? 404 : 502;
    throw err;
  }
  return res.json();
}

/**
 * Consulta un cobro recurrente autorizado (`GET /authorized_payments/{id}`) para eventos `subscription_authorized_payment` (SUB-05)
 */
async function fetchAuthorizedPaymentFromMp(authorizedPaymentId, token, fetchImpl = global.fetch) {
  const res = await fetchImpl(`${MP_API_BASE}/authorized_payments/${encodeURIComponent(String(authorizedPaymentId))}`, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json'
    }
  });
  if (!res || !res.ok) {
    const errBody = res ? await res.json().catch(() => ({})) : {};
    const err = new Error(errBody.message || `Mercado Pago devolvió HTTP ${res ? res.status : 'NETWORK'} al consultar authorized_payment ${authorizedPaymentId}`);
    err.status = res && res.status === 404 ? 404 : 502;
    throw err;
  }
  return res.json();
}

function validatePlanAmountAndCurrency(plan, amountRaw, currencyRaw) {
  if (currencyRaw && String(currencyRaw).toUpperCase() !== 'ARS') {
    const err = new Error(`Moneda inválida en suscripción (${currencyRaw}); se esperaba ARS.`);
    err.status = 400;
    err.code = 'SUBSCRIPTION_CURRENCY_MISMATCH';
    throw err;
  }
  if (plan.price_monthly_ars > 0) {
    const paidAmount = Number(amountRaw);
    if (!Number.isFinite(paidAmount) || paidAmount + 1 < Number(plan.price_monthly_ars)) {
      const err = new Error(`Monto de suscripción ($${paidAmount}) inferior al precio oficial del plan ${plan.name} ($${plan.price_monthly_ars} ARS).`);
      err.status = 400;
      err.code = 'SUBSCRIPTION_AMOUNT_MISMATCH';
      throw err;
    }
  }
}

/**
 * Procesa Webhooks de Mercado Pago para suscripciones (`subscription_preapproval` y `subscription_authorized_payment`).
 * SEC-01:
 * - Valida HMAC-SHA256 + ventana `ts` (obligatoria en producción).
 * - Consulta SIEMPRE la API real de MP (nunca confía en `body.status` ni `body.external_reference`).
 * - Valida moneda ARS y monto oficial del plan.
 * - Aplica idempotencia distribuida (`FirebaseDb.claimWebhookEvent`).
 * SUB-05:
 * - Renueva `subscriptionExpiresAt` (+30d) en cobros aprobados y activa período de gracia de 7 días ante cobro fallido.
 */
async function processWebhook(body = {}, headers = {}, query = {}, options = {}) {
  const fetchImpl = options.fetchImpl || global.fetch;
  const webhookSecret = options.webhookSecret !== undefined ? options.webhookSecret : getWebhookSecret();

  try {
    const topic = String(body.type || body.topic || query.type || query.topic || '').toLowerCase().trim();
    const eventId = String((body.data && body.data.id) || query['data.id'] || query.id || body.id || '').trim();

    if (!topic) {
      return { ok: true, status: 200, ignored: true, reason: 'Webhook sin topic especificado.' };
    }

    const isPreapprovalEvent = topic === 'subscription_preapproval' || topic === 'preapproval';
    const isAuthorizedPaymentEvent = topic === 'subscription_authorized_payment';

    if (!isPreapprovalEvent && !isAuthorizedPaymentEvent) {
      return { ok: true, status: 200, ignored: true, reason: `Evento "${topic}" no corresponde a suscripciones.` };
    }

    if (!eventId) {
      return { ok: false, status: 400, code: 'WEBHOOK_EVENT_ID_MISSING', error: 'Notificación de suscripción sin data.id.' };
    }

    // 1. Verificación criptográfica HMAC-SHA256 + anti-replay `ts` (SEC-01)
    const sigCheck = verifyMercadoPagoWebhookSignature({
      headers,
      dataId: eventId,
      secret: webhookSecret
    });
    if (!sigCheck.valid) {
      return {
        ok: false,
        status: sigCheck.status || 401,
        code: sigCheck.code || 'WEBHOOK_SIGNATURE_INVALID',
        error: sigCheck.error || 'Firma HMAC inválida.'
      };
    }

    const token = getAccessToken();
    if (!token) {
      return {
        ok: false,
        status: 503,
        code: 'MP_TOKEN_MISSING',
        error: 'MERCADO_PAGO_ACCESS_TOKEN no configurado para verificar la suscripción contra Mercado Pago.'
      };
    }

    // ── RAMA A: Evento de cobro recurrente mensual (`subscription_authorized_payment`, SUB-05) ──
    if (isAuthorizedPaymentEvent) {
      const authPayment = await fetchAuthorizedPaymentFromMp(eventId, token, fetchImpl);
      const mpPayStatus = String(authPayment.status || '').toLowerCase().trim();
      let extRef = authPayment.external_reference || '';
      let preapprovalId = authPayment.preapproval_id ? String(authPayment.preapproval_id) : '';

      if (!extRef && preapprovalId) {
        const linkedPreapproval = await fetchPreapprovalFromMp(preapprovalId, token, fetchImpl);
        extRef = linkedPreapproval && linkedPreapproval.external_reference ? linkedPreapproval.external_reference : '';
      }

      const parsedRef = parseSubscriptionExternalReference(extRef);
      if (!parsedRef) {
        return { ok: false, status: 400, code: 'INVALID_EXTERNAL_REFERENCE', error: 'El cobro recurrente no posee una external_reference válida de CapFit.' };
      }

      const store = StoreManager.getStoreById(parsedRef.storeId) || await StoreManager.getStorePublic(parsedRef.storeId);
      if (!store) {
        return { ok: false, status: 404, error: `Tienda "${parsedRef.storeId}" no encontrada.` };
      }
      const plan = StoreManager.getPlanDetailsStrict(parsedRef.planId);
      if (!plan) {
        return { ok: false, status: 400, code: 'INVALID_PLAN', error: `Plan "${parsedRef.planId}" inválido.` };
      }

      const idempotencyKey = `mp_sub_authpay_${parsedRef.storeId}_${eventId}_${mpPayStatus}`;
      const claim = await FirebaseDb.claimWebhookEvent(idempotencyKey, {
        type: 'subscription_authorized_payment',
        storeId: store.id,
        eventId,
        status: mpPayStatus
      });
      if (claim && claim.duplicate) {
        return { ok: true, status: 200, idempotent: true, alreadyProcessed: true, storeId: store.id, status: mpPayStatus };
      }

      try {
        if (mpPayStatus === 'approved' || mpPayStatus === 'processed' || mpPayStatus === 'accredited') {
          validatePlanAmountAndCurrency(plan, authPayment.transaction_amount, authPayment.currency_id);
          const renewedExpiresAt = addDaysIso(BILLING_CYCLE_DAYS);
          await StoreManager.updateStoreAndSync(store.id, {
            plan: plan.name,
            planId: plan.id,
            aiMonthlyLimit: plan.generations_per_month,
            subscriptionStatus: 'active',
            preapprovalId: preapprovalId || store.preapprovalId || null,
            subscriptionExpiresAt: renewedExpiresAt,
            gracePeriodEndsAt: null
          });
          return {
            ok: true,
            status: 200,
            action: 'subscription_renewed',
            storeId: store.id,
            plan: plan.name,
            subscriptionExpiresAt: renewedExpiresAt
          };
        }

        if (mpPayStatus === 'rejected' || mpPayStatus === 'cancelled' || mpPayStatus === 'payment_failed') {
          const nowIso = new Date().toISOString();
          const graceEndsAt = addDaysIso(GRACE_PERIOD_DAYS);
          await StoreManager.updateStoreAndSync(store.id, {
            subscriptionStatus: 'grace_period',
            subscriptionExpiresAt: store.subscriptionExpiresAt && new Date(store.subscriptionExpiresAt).getTime() < Date.now()
              ? store.subscriptionExpiresAt
              : nowIso,
            gracePeriodEndsAt: graceEndsAt
          });
          return {
            ok: true,
            status: 200,
            action: 'grace_period_activated',
            storeId: store.id,
            gracePeriodEndsAt: graceEndsAt
          };
        }

        return { ok: true, status: 200, received: true, mpStatus: mpPayStatus };
      } catch (err) {
        await FirebaseDb.releaseWebhookEvent(idempotencyKey).catch(() => {});
        throw err;
      }
    }

    // ── RAMA B: Evento de cambio de estado de suscripción (`subscription_preapproval`) ──
    const preapprovalData = await fetchPreapprovalFromMp(eventId, token, fetchImpl);
    const mpStatus = String(preapprovalData.status || '').toLowerCase().trim();
    const extRef = preapprovalData.external_reference || '';

    const parsedRef = parseSubscriptionExternalReference(extRef);
    if (!parsedRef) {
      return { ok: false, status: 400, code: 'INVALID_EXTERNAL_REFERENCE', error: 'La suscripción en Mercado Pago no posee una external_reference oficial de CapFit.' };
    }

    const store = StoreManager.getStoreById(parsedRef.storeId) || await StoreManager.getStorePublic(parsedRef.storeId);
    if (!store) {
      return { ok: false, status: 404, error: `Tienda "${parsedRef.storeId}" no encontrada.` };
    }

    const plan = StoreManager.getPlanDetailsStrict(parsedRef.planId);
    if (!plan) {
      return { ok: false, status: 400, code: 'INVALID_PLAN', error: `Plan "${parsedRef.planId}" inválido en external_reference.` };
    }

    const idempotencyKey = `mp_sub_preapp_${store.id}_${eventId}_${mpStatus}`;
    const claim = await FirebaseDb.claimWebhookEvent(idempotencyKey, {
      type: 'subscription_preapproval',
      storeId: store.id,
      planId: plan.id,
      preapprovalId: eventId,
      mpStatus
    });
    if (claim && claim.duplicate) {
      return { ok: true, status: 200, idempotent: true, alreadyProcessed: true, storeId: store.id, plan: store.plan };
    }

    try {
      if (mpStatus === 'authorized') {
        const recurring = preapprovalData.auto_recurring || {};
        validatePlanAmountAndCurrency(plan, recurring.transaction_amount, recurring.currency_id);

        const updated = await activateVerifiedSubscriptionPlan({
          store,
          plan,
          preapprovalId: eventId,
          payerEmail: preapprovalData.payer_email || null,
          token,
          fetchImpl
        });

        return {
          ok: true,
          status: 200,
          action: 'plan_activated',
          storeId: updated.id,
          plan: plan.name,
          limit: plan.generations_per_month,
          subscriptionExpiresAt: updated.subscriptionExpiresAt
        };
      }

      if (mpStatus === 'paused') {
        // Solo afectar si este preapproval corresponde al activo de la tienda
        const isCurrentActive = !store.preapprovalId || String(store.preapprovalId) === String(eventId);
        if (!isCurrentActive) {
          return { ok: true, status: 200, ignored: true, reason: 'El preapproval pausado no es el activo de la tienda.' };
        }
        const nowIso = new Date().toISOString();
        const graceEndsAt = addDaysIso(GRACE_PERIOD_DAYS);
        await StoreManager.updateStoreAndSync(store.id, {
          subscriptionStatus: 'grace_period',
          subscriptionExpiresAt: store.subscriptionExpiresAt && new Date(store.subscriptionExpiresAt).getTime() < Date.now()
            ? store.subscriptionExpiresAt
            : nowIso,
          gracePeriodEndsAt: graceEndsAt
        });
        return {
          ok: true,
          status: 200,
          action: 'grace_period_activated',
          storeId: store.id,
          gracePeriodEndsAt: graceEndsAt
        };
      }

      if (mpStatus === 'cancelled') {
        const isCurrentActive = !store.preapprovalId || String(store.preapprovalId) === String(eventId);
        if (!isCurrentActive) {
          // Si se canceló un intento pendiente, limpiarlo sin afectar el plan activo
          if (store.pendingPreapprovalId && String(store.pendingPreapprovalId) === String(eventId)) {
            await StoreManager.updateStoreAndSync(store.id, { pendingPreapprovalId: null, pendingPlanId: null });
          }
          return { ok: true, status: 200, ignored: true, reason: 'El preapproval cancelado no era el plan activo actual.' };
        }

        const hasRemainingPaidTime =
          store.subscriptionExpiresAt &&
          !isNaN(new Date(store.subscriptionExpiresAt).getTime()) &&
          new Date(store.subscriptionExpiresAt).getTime() > Date.now();

        if (hasRemainingPaidTime) {
          await StoreManager.updateStoreAndSync(store.id, {
            subscriptionStatus: 'cancelling',
            preapprovalId: null
          });
          return {
            ok: true,
            status: 200,
            action: 'cancellation_scheduled_at_period_end',
            storeId: store.id,
            cancelsAt: store.subscriptionExpiresAt
          };
        }

        const freePlan = StoreManager.PLAN_CONFIG.Free;
        await StoreManager.updateStoreAndSync(store.id, {
          plan: freePlan.name,
          planId: freePlan.id,
          aiMonthlyLimit: freePlan.aiMonthlyLimit,
          subscriptionStatus: 'active',
          subscriptionId: 'free_tier',
          preapprovalId: null,
          subscriptionExpiresAt: null,
          gracePeriodEndsAt: null
        });

        return {
          ok: true,
          status: 200,
          action: 'plan_downgraded_to_free',
          storeId: store.id
        };
      }

      return { ok: true, status: 200, received: true, mpStatus };
    } catch (processingErr) {
      await FirebaseDb.releaseWebhookEvent(idempotencyKey).catch(() => {});
      throw processingErr;
    }
  } catch (err) {
    console.error('[Mercado Pago Subscriptions Webhook] Error:', err.message);
    return {
      ok: false,
      status: err.status || 502,
      code: err.code || 'MP_WEBHOOK_ERROR',
      error: err.message
    };
  }
}

/**
 * Verificación activa server-side al volver del checkout de Mercado Pago (SUB-04).
 * Consulta directamente la API de MP para el `pendingPreapprovalId` o `preapprovalId` y activa si está `authorized`.
 */
async function verifyPendingSubscription({ storeId, preapprovalId = null, fetchImpl = global.fetch }) {
  const store = StoreManager.getStoreById(storeId) || await StoreManager.getStorePublic(storeId);
  if (!store) {
    const err = new Error(`Tienda "${storeId}" no encontrada.`);
    err.status = 404;
    throw err;
  }

  const targetPreapprovalId = String(preapprovalId || store.pendingPreapprovalId || store.preapprovalId || '').trim();
  if (!targetPreapprovalId || targetPreapprovalId === 'free_tier') {
    await StoreManager.reconcileStoreSubscriptionState(store.id);
    const fresh = StoreManager.getStoreById(store.id);
    return {
      ok: true,
      verified: false,
      subscriptionStatus: fresh.subscriptionStatus || 'active',
      planId: (fresh.planId || fresh.plan || 'free').toLowerCase(),
      store: fresh
    };
  }

  const token = getAccessToken();
  if (!token) {
    const err = new Error('MERCADO_PAGO_ACCESS_TOKEN no configurado para verificar la suscripción.');
    err.status = 503;
    throw err;
  }

  const mpData = await fetchPreapprovalFromMp(targetPreapprovalId, token, fetchImpl);
  const parsedRef = parseSubscriptionExternalReference(mpData.external_reference || '');
  if (!parsedRef || String(parsedRef.storeId).toLowerCase() !== String(store.id).toLowerCase()) {
    const err = new Error('La suscripción consultada no pertenece a esta tienda.');
    err.status = 403;
    throw err;
  }

  const plan = StoreManager.getPlanDetailsStrict(parsedRef.planId);
  if (!plan) {
    const err = new Error('Plan inválido en la suscripción de Mercado Pago.');
    err.status = 400;
    throw err;
  }

  const mpStatus = String(mpData.status || '').toLowerCase();
  if (mpStatus === 'authorized') {
    const recurring = mpData.auto_recurring || {};
    validatePlanAmountAndCurrency(plan, recurring.transaction_amount, recurring.currency_id);

    const updated = await activateVerifiedSubscriptionPlan({
      store,
      plan,
      preapprovalId: targetPreapprovalId,
      payerEmail: mpData.payer_email || null,
      token,
      fetchImpl
    });

    return {
      ok: true,
      verified: true,
      activated: true,
      mpStatus,
      subscriptionStatus: updated.subscriptionStatus,
      planId: updated.planId,
      plan,
      store: updated
    };
  }

  return {
    ok: true,
    verified: true,
    activated: false,
    mpStatus,
    subscriptionStatus: store.subscriptionStatus || 'active',
    planId: (store.planId || store.plan || 'free').toLowerCase(),
    store
  };
}

/**
 * Cancela la suscripción recurrente en Mercado Pago (SUB-02 / Q5):
 * 1. Cancela primero el PreApproval en Mercado Pago (si falla, aborta para evitar doble cobro).
 * 2. Si todavía queda ciclo pago vigente (`subscriptionExpiresAt > now`), marca `cancelling` manteniendo
 *    la cuota y features del plan hasta esa fecha; luego `reconcileStoreSubscriptionState` baja a FREE.
 * 3. Si no queda ciclo pago vigente, baja de inmediato a FREE.
 */
async function cancelSubscription(storeId, options = {}) {
  const fetchImpl = options.fetchImpl || global.fetch;
  const store = StoreManager.getStoreById(storeId) || await StoreManager.getStorePublic(storeId);
  if (!store) {
    const err = new Error('Tienda no encontrada.');
    err.status = 404;
    throw err;
  }

  const preapprovalId = store.preapprovalId || store.subscriptionId;
  const token = getAccessToken();

  if (preapprovalId && preapprovalId !== 'free_tier' && !String(preapprovalId).startsWith('sim_')) {
    await cancelMercadoPagoPreapproval(preapprovalId, token, fetchImpl);
  }

  const expiresMs = store.subscriptionExpiresAt ? new Date(store.subscriptionExpiresAt).getTime() : NaN;
  const hasRemainingCycle = !isNaN(expiresMs) && expiresMs > Date.now() && String(store.planId || store.plan || '').toLowerCase() !== 'free';

  if (hasRemainingCycle) {
    const updated = await StoreManager.updateStoreAndSync(store.id, {
      subscriptionStatus: 'cancelling',
      preapprovalId: null,
      pendingPreapprovalId: null,
      pendingPlanId: null
    });

    return {
      ok: true,
      scheduledDowngrade: true,
      cancelsAt: updated.subscriptionExpiresAt,
      message: `Débito automático cancelado en Mercado Pago. Conservás tu plan ${updated.plan} hasta el fin del período ya abonado y luego pasarás automáticamente a FREE.`,
      store: updated
    };
  }

  const freePlan = StoreManager.PLAN_CONFIG.Free;
  const updated = await StoreManager.updateStoreAndSync(store.id, {
    plan: freePlan.name,
    planId: freePlan.id,
    aiMonthlyLimit: freePlan.aiMonthlyLimit,
    subscriptionStatus: 'active',
    subscriptionId: 'free_tier',
    preapprovalId: null,
    pendingPreapprovalId: null,
    pendingPlanId: null,
    subscriptionExpiresAt: null,
    gracePeriodEndsAt: null
  });

  return {
    ok: true,
    scheduledDowngrade: false,
    message: 'Suscripción cancelada en Mercado Pago. La tienda pasó al plan FREE (20 generaciones/mes).',
    store: updated
  };
}

module.exports = {
  parseSubscriptionExternalReference,
  buildSubscriptionBackUrl,
  createSubscriptionPreapproval,
  processWebhook,
  verifyPendingSubscription,
  cancelSubscription,
  cancelMercadoPagoPreapproval,
  setCredentials,
  getCredentialsStatus,
  testConnection,
  getAccessToken,
  getWebhookSecret
};
