/**
 * CAPFIT — Control de Cuotas Mensuales de IA por Tienda
 */

const FirebaseDb = require('../firebase-db');
const { getCurrentAiPeriod, getPlanDetails, sanitizePublicStore } = require('./plans');
const { storesCache } = require('./store-cache');
const { getStoreById, getStoreSubscriptionAccess } = require('./tenant-resolver');

/**
 * Control y consumo de crédito IA
 */
function checkAndDeductAiCredit(storeOrId) {
  const storeId =
    typeof storeOrId === 'object' && storeOrId !== null
      ? storeOrId.id || storeOrId.subdomain || 'principal'
      : String(storeOrId || 'principal').trim();

  const store = getStoreById(storeId);
  if (!store) {
    return { ok: false, allowed: false, status: 404, error: 'Tienda no registrada para consumo de IA' };
  }

  const subAccess = getStoreSubscriptionAccess(store);
  if (!subAccess.canUseAiTryOn) {
    return {
      ok: false,
      allowed: false,
      status: 403,
      code: subAccess.status === 'grace_period' ? 'SUBSCRIPTION_IN_GRACE_PERIOD' : 'STORE_SUSPENDED',
      error: subAccess.reason
    };
  }

  const currentPeriod = getCurrentAiPeriod();
  const planDetails = getPlanDetails(store.plan || store.planId);
  const limit = store.aiMonthlyLimit !== undefined ? Number(store.aiMonthlyLimit) : planDetails.aiMonthlyLimit;

  const periodChanged = store.aiPeriod !== currentPeriod;
  if (periodChanged) {
    store.aiPeriod = currentPeriod;
    store.aiGenerationsUsed = 0;
  }

  let used = Number(store.aiGenerationsUsed || 0);

  if (used >= limit) {
    return {
      ok: false,
      allowed: false,
      status: 429,
      error: 'Límite mensual de pruebas con IA alcanzado',
      code: 'MONTHLY_AI_LIMIT_REACHED',
      storeName: store.name,
      subdomain: store.subdomain,
      used,
      limit,
      remaining: 0,
      period: currentPeriod,
      plan: planDetails.id,
      message: `La tienda "${store.name}" (${store.subdomain}.capfit.store) ha alcanzado su límite mensual de ${limit} generaciones de IA (${used}/${limit}) para el período ${currentPeriod}.`
    };
  }

  used += 1;
  store.aiGenerationsUsed = used;
  storesCache.set(store.id, sanitizePublicStore(store));

  // Persistir en Firestore con incremento atómico
  try {
    if (FirebaseDb && typeof FirebaseDb.incrementStoreAiUsage === 'function') {
      FirebaseDb.incrementStoreAiUsage(store.id, currentPeriod, periodChanged).catch(() => {});
    } else if (FirebaseDb && typeof FirebaseDb.updateDocData === 'function') {
      FirebaseDb.updateDocData(['stores', store.id], {
        aiGenerationsUsed: used,
        aiPeriod: currentPeriod
      }).catch(() => {});
    }

    if (FirebaseDb && typeof FirebaseDb.logAITryOn === 'function') {
      FirebaseDb.logAITryOn({
        storeId: store.id,
        storeName: store.name,
        subdomain: store.subdomain,
        period: currentPeriod,
        quotaUsed: used,
        quotaLimit: limit,
        status: 'consumed'
      }).catch(() => {});
    }
  } catch (_) {}

  const remaining = Math.max(0, limit - used);

  return {
    ok: true,
    allowed: true,
    status: 200,
    storeId: store.id,
    storeName: store.name,
    used,
    limit,
    remaining,
    period: currentPeriod,
    plan: planDetails.id,
    store: sanitizePublicStore(store),
    modelRouting: {
      plan: planDetails.id,
      modelTier: planDetails.modelTier,
      primaryModel: planDetails.primaryModel,
      fallbackModel: planDetails.fallbackModel,
      unitCostUsd: planDetails.unitCostUsd,
      showCapfitBranding: planDetails.showCapfitBranding
    },
    quota: {
      used,
      limit,
      remaining,
      period: currentPeriod,
      plan: planDetails.id
    }
  };
}

const checkAndConsumeAiQuota = checkAndDeductAiCredit;

function refundAiCredit(storeId) {
  const store = getStoreById(storeId);
  if (!store) return { ok: false, error: 'Tienda no registrada' };

  const currentPeriod = getCurrentAiPeriod();
  if (store.aiPeriod === currentPeriod && (Number(store.aiGenerationsUsed) || 0) > 0) {
    store.aiGenerationsUsed = Math.max(0, (Number(store.aiGenerationsUsed) || 0) - 1);
    storesCache.set(store.id, sanitizePublicStore(store));
    try {
      if (FirebaseDb && typeof FirebaseDb.updateDocData === 'function') {
        FirebaseDb.updateDocData(['stores', store.id], { aiGenerationsUsed: store.aiGenerationsUsed }).catch(() => {});
      }
    } catch (_) {}
  }

  const planConf = getPlanDetails(store.plan);
  const limit = store.aiMonthlyLimit !== undefined ? Number(store.aiMonthlyLimit) : planConf.aiMonthlyLimit;

  return {
    ok: true,
    storeId: store.id,
    storeName: store.name,
    used: store.aiGenerationsUsed || 0,
    limit,
    remaining: Math.max(0, limit - (store.aiGenerationsUsed || 0)),
    period: currentPeriod
  };
}

function getAiQuotaStatus(storeId) {
  const store = getStoreById(storeId);
  if (!store) return null;

  const currentPeriod = getCurrentAiPeriod();
  let used = Number(store.aiGenerationsUsed || 0);
  if (store.aiPeriod !== currentPeriod) {
    used = 0;
  }
  const planConf = getPlanDetails(store.plan);
  const limit = store.aiMonthlyLimit !== undefined ? Number(store.aiMonthlyLimit) : planConf.aiMonthlyLimit;

  return {
    storeId: store.id,
    storeName: store.name,
    subdomain: store.subdomain,
    fullDomain: `${store.subdomain}.capfit.store`,
    plan: planConf.name,
    planId: planConf.id,
    limit,
    used,
    remaining: Math.max(0, limit - used),
    period: currentPeriod,
    percentUsed: Math.min(100, Math.round((used / limit) * 100))
  };
}

module.exports = {
  checkAndDeductAiCredit,
  checkAndConsumeAiQuota,
  refundAiCredit,
  getAiQuotaStatus
};
