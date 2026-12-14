/**
 * CAPFIT — Resolución Multi-Tenant de Tiendas y Evaluación de Acceso por Suscripción
 */

const url = require('url');
const FirebaseDb = require('../firebase-db');
const { RESERVED_SUBDOMAINS, defaultPrincipal, sanitizePublicStore } = require('./plans');
const { CACHE_TTL_MS, storesCache, storesLastSyncAt } = require('./store-cache');

function getAllStores() {
  return Array.from(storesCache.values()).map(sanitizePublicStore);
}

/**
 * Consulta de tienda pública directamente desde Firestore (Admin SDK / adaptador unificado)
 */
async function getStorePublic(storeIdentifier) {
  if (!storeIdentifier) return storesCache.get('principal') || { ...defaultPrincipal };
  const key = String(storeIdentifier).trim().toLowerCase();
  if (key === 'admin_portal' || key === 'admin' || key === 'account') {
    return storesCache.get('principal') || { ...defaultPrincipal };
  }

  try {
    const dbStore = await FirebaseDb.getStoreByIdFromDb(key);
    if (dbStore) {
      const sanitized = sanitizePublicStore(dbStore);
      storesCache.set(sanitized.id, sanitized);
      storesLastSyncAt.set(sanitized.id, Date.now());
      return sanitized;
    }
  } catch (err) {
    console.warn(`[StoreManager] Error consultando tienda '${key}' en Firestore:`, err.message);
  }

  return storesCache.get(key) || (key === 'principal' ? { ...defaultPrincipal } : null);
}

function getStoreById(id) {
  if (!id) return storesCache.get('principal') || { ...defaultPrincipal };
  const key = String(id).trim();

  if (storesCache.has(key)) {
    return sanitizePublicStore(storesCache.get(key));
  }

  for (const store of storesCache.values()) {
    if (store.subdomain === key || store.id.toLowerCase() === key.toLowerCase()) {
      return sanitizePublicStore(store);
    }
  }

  getStorePublic(key).catch(() => {});
  return key === 'principal' ? { ...defaultPrincipal } : null;
}

function getStoreBySubdomain(subdomain) {
  return getStoreById(subdomain);
}

/**
 * Extrae el identificador de tienda solicitado por subdominio, query o header y garantiza
 * que esté cargado desde Firestore en instancias Serverless frías antes de resolver la petición.
 */
async function ensureRequestStoreLoaded(req, bodyObj = null) {
  if (!req) return null;
  const rawHost = (req.headers && (req.headers['x-forwarded-host'] || req.headers.host)) || '';
  const hostWithoutPort = String(rawHost).toLowerCase().split(',')[0].trim().split(':')[0];

  const candidates = new Set();

  if (hostWithoutPort.endsWith('.capfit.store')) {
    const sub = hostWithoutPort.split('.')[0];
    if (sub && !RESERVED_SUBDOMAINS.includes(sub)) {
      candidates.add(sub);
    }
  }

  const headerStore = req.headers && (req.headers['x-store-id'] || req.headers['x-tenant-id']);
  if (headerStore) candidates.add(String(headerStore).trim().toLowerCase());

  if (req.url) {
    try {
      const parsedUrl = url.parse(req.url, true);
      if (parsedUrl.query) {
        const qStore = parsedUrl.query.store || parsedUrl.query.tienda || parsedUrl.query.storeId;
        if (qStore) candidates.add(String(qStore).trim().toLowerCase());
      }
    } catch (_) {}
  }

  const parsedBody = bodyObj || req.body;
  if (parsedBody && typeof parsedBody === 'object') {
    const bStore = parsedBody.storeId || parsedBody.store;
    if (bStore) candidates.add(String(bStore).trim().toLowerCase());
  }

  for (const cand of candidates) {
    if (!cand || cand === 'principal' || cand === 'admin_portal' || cand === 'admin' || cand === 'account' || cand.startsWith('ais-')) {
      continue;
    }
    const lastSync = storesLastSyncAt.get(cand) || 0;
    if (!storesCache.has(cand) || (Date.now() - lastSync > CACHE_TTL_MS)) {
      await getStorePublic(cand);
    }
  }
}

/**
 * Resolución multi-tenant del request por Headers, Dominio o Query Params
 */
function resolveStoreFromRequest(req, bodyObj = null) {
  if (!req) return getStoreById('principal');

  const rawHost = (req.headers && (req.headers['x-forwarded-host'] || req.headers.host)) || '';
  const host = String(rawHost).toLowerCase().split(',')[0].trim();
  const hostWithoutPort = host.split(':')[0];

  const isDevOrSharedEnvironment = (
    hostWithoutPort.includes('localhost') ||
    hostWithoutPort.includes('127.0.0.1') ||
    hostWithoutPort.includes('run.app') ||
    hostWithoutPort.startsWith('ais-') ||
    hostWithoutPort.includes('aistudio') ||
    hostWithoutPort.endsWith('.vercel.app')
  );

  const isPlatformOrAdminHost = (
    hostWithoutPort === 'admin.capfit.store' ||
    hostWithoutPort.startsWith('admin.') ||
    hostWithoutPort === 'account.capfit.store' ||
    hostWithoutPort.startsWith('account.') ||
    hostWithoutPort === 'app.capfit.store' ||
    hostWithoutPort === 'capfit.store' ||
    hostWithoutPort === 'www.capfit.store'
  );

  let hostStore = null;

  if (!isPlatformOrAdminHost && !isDevOrSharedEnvironment) {
    const all = getAllStores();
    const matchByDomain = all.find(s => (s.fullDomain || '').toLowerCase() === hostWithoutPort);
    if (matchByDomain) {
      hostStore = matchByDomain;
    } else {
      const parts = hostWithoutPort.split('.');
      if (parts.length >= 2) {
        const sub = parts[0];
        if (sub === 'www' || sub === 'capfit' || sub === 'shop' || sub === 'app' || sub === 'admin' || sub === 'account') {
          hostStore = null;
        } else {
          const matchBySub = getStoreBySubdomain(sub);
          if (matchBySub) hostStore = matchBySub;
        }
      }
    }
  }

  // Comprobar parámetros explícitos (?store=, x-store-id, body.storeId)
  let candidateId = null;
  const headerStore = req.headers && (req.headers['x-store-id'] || req.headers['x-tenant-id']);
  if (headerStore) candidateId = String(headerStore).trim();

  if (!candidateId && req.url) {
    try {
      const parsedUrl = url.parse(req.url, true);
      if (parsedUrl.query && (parsedUrl.query.store || parsedUrl.query.tienda || parsedUrl.query.storeId)) {
        candidateId = String(parsedUrl.query.store || parsedUrl.query.tienda || parsedUrl.query.storeId).trim();
      }
    } catch (_) {}
  }

  const parsedBody = bodyObj || req.body;
  if (!candidateId && parsedBody && typeof parsedBody === 'object') {
    if (parsedBody.storeId || parsedBody.store) {
      candidateId = String(parsedBody.storeId || parsedBody.store).trim();
    }
  }

  // Si estamos en un subdominio exclusivo de una tienda (ej. prendakxp.capfit.store), prevalece la tienda del subdominio
  if (hostStore) {
    return hostStore;
  }

  // En admin.capfit.store, app.capfit.store o entornos de desarrollo, permitir resolver la tienda solicitada en candidateId
  if (candidateId) {
    const clean = candidateId.toLowerCase();
    if (clean !== 'admin_portal' && clean !== 'admin' && clean !== 'account') {
      const found = getStoreById(clean) || getStoreBySubdomain(clean);
      if (found && found.active !== false) return found;
    }
  }

  return getStoreById('principal') || { ...defaultPrincipal };
}

/**
 * Evalúa las reglas de acceso según el estado de suscripción de la tienda (sin alterar el sistema de suscripciones):
 * - Activa: permite recibir compras y usar IA.
 * - Vencida <= 7 días (Período de gracia): permite recibir compras, pero bloquea nuevas generaciones de IA.
 * - Vencida > 7 días (Suspendida): cuenta completamente suspendida; bloquea acceso y compras.
 */
function getStoreSubscriptionAccess(storeOrId) {
  const store = typeof storeOrId === 'object' && storeOrId !== null
    ? storeOrId
    : getStoreById(storeOrId);

  if (!store) {
    return {
      status: 'not_found',
      state: 'not_found',
      canAccessStore: false,
      canReceiveOrders: false,
      canUseAiTryOn: false,
      graceDaysRemaining: 0,
      reason: 'Tienda no encontrada'
    };
  }

  if (store.active === false || store.subscriptionStatus === 'suspended') {
    return {
      status: 'suspended',
      state: 'suspended',
      canAccessStore: false,
      canReceiveOrders: false,
      canUseAiTryOn: false,
      graceDaysRemaining: 0,
      reason: 'La suscripción de esta tienda se encuentra suspendida.'
    };
  }

  const nowMs = Date.now();
  const DAY_MS = 24 * 60 * 60 * 1000;
  const GRACE_PERIOD_DAYS = 7;

  // Cancelación voluntaria programada al fin de ciclo (SUB-02 / Q5):
  // Mantiene acceso completo del plan pago hasta `subscriptionExpiresAt` y luego pasa a FREE sin suspender la tienda.
  if (store.subscriptionStatus === 'cancelling') {
    const expiresAt = store.subscriptionExpiresAt || store.subscriptionCurrentPeriodEnd || null;
    const expiresMs = expiresAt ? new Date(expiresAt).getTime() : NaN;
    if (!isNaN(expiresMs) && nowMs <= expiresMs) {
      return {
        status: 'cancelling',
        state: 'cancelling',
        canAccessStore: true,
        canReceiveOrders: true,
        canUseAiTryOn: true,
        graceDaysRemaining: null,
        expiresAt,
        cancelsAt: expiresAt,
        reason: null
      };
    }
    return {
      status: 'active',
      state: 'active',
      needsFreeDowngrade: true,
      canAccessStore: true,
      canReceiveOrders: true,
      canUseAiTryOn: true,
      graceDaysRemaining: null,
      reason: null
    };
  }

  // Planes gratuitos nunca entran en período de gracia ni suspensión por falta de pago
  const planLower = String(store.planId || store.plan || '').toLowerCase();
  const isFreePlan = planLower === 'free';

  const effectiveExpiresAt = !isFreePlan ? (store.subscriptionExpiresAt || store.subscriptionCurrentPeriodEnd) : null;
  if (effectiveExpiresAt) {
    const expiresMs = new Date(effectiveExpiresAt).getTime();
    if (!isNaN(expiresMs) && nowMs > expiresMs) {
      const graceEndsMs = store.gracePeriodEndsAt
        ? new Date(store.gracePeriodEndsAt).getTime()
        : (expiresMs + GRACE_PERIOD_DAYS * DAY_MS);

      if (nowMs <= graceEndsMs) {
        const remainingDays = Math.max(1, Math.ceil((graceEndsMs - nowMs) / DAY_MS));
        return {
          status: 'grace_period',
          state: 'grace_period',
          canAccessStore: true,
          canReceiveOrders: true,
          canUseAiTryOn: false,
          graceDaysRemaining: remainingDays,
          expiresAt: effectiveExpiresAt,
          graceEndsAt: new Date(graceEndsMs).toISOString(),
          reason: `Suscripción en período de gracia (${remainingDays} día(s) restantes). Las compras están habilitadas, pero las generaciones de IA están pausadas hasta renovar.`
        };
      }

      return {
        status: 'suspended',
        state: 'suspended',
        canAccessStore: false,
        canReceiveOrders: false,
        canUseAiTryOn: false,
        graceDaysRemaining: 0,
        expiresAt: effectiveExpiresAt,
        graceEndsAt: new Date(graceEndsMs).toISOString(),
        reason: 'El período de gracia de 7 días de la suscripción ha finalizado. La tienda se encuentra suspendida.'
      };
    }
  }

  if (store.subscriptionStatus === 'grace_period' || store.subscriptionStatus === 'past_due') {
    const graceEndsMs = store.gracePeriodEndsAt ? new Date(store.gracePeriodEndsAt).getTime() : NaN;
    if (!isNaN(graceEndsMs) && nowMs > graceEndsMs) {
      return {
        status: 'suspended',
        state: 'suspended',
        canAccessStore: false,
        canReceiveOrders: false,
        canUseAiTryOn: false,
        graceDaysRemaining: 0,
        graceEndsAt: store.gracePeriodEndsAt,
        reason: 'El período de gracia de 7 días de la suscripción ha finalizado. La tienda se encuentra suspendida.'
      };
    }
    const remainingDays = !isNaN(graceEndsMs)
      ? Math.max(1, Math.ceil((graceEndsMs - nowMs) / DAY_MS))
      : GRACE_PERIOD_DAYS;
    return {
      status: 'grace_period',
      state: 'grace_period',
      canAccessStore: true,
      canReceiveOrders: true,
      canUseAiTryOn: false,
      graceDaysRemaining: remainingDays,
      graceEndsAt: store.gracePeriodEndsAt || null,
      reason: `Suscripción en período de gracia (${remainingDays} día(s) restantes). Las compras están habilitadas, pero las generaciones de IA están pausadas.`
    };
  }

  return {
    status: 'active',
    state: 'active',
    canAccessStore: true,
    canReceiveOrders: true,
    canUseAiTryOn: true,
    graceDaysRemaining: null,
    reason: null
  };
}

module.exports = {
  getAllStores,
  getStoreById,
  getStoreBySubdomain,
  getStorePublic,
  ensureRequestStoreLoaded,
  resolveStoreFromRequest,
  getStoreSubscriptionAccess
};
