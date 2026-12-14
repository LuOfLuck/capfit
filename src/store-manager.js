/**
 * CAPFIT - Gestor Multi-Tienda, Planes y Control de Cuotas de IA (Opción A: store_secrets)
 * Fachada unificada que delega en los módulos especializados de `src/tenants/`.
 * Mantiene el mismo contrato público exportado para compatibilidad con servidor y pruebas.
 */

const FirebaseDb = require('./firebase-db');

const {
  PLAN_CONFIG,
  RESERVED_SUBDOMAINS,
  defaultPrincipal,
  getCurrentAiPeriod,
  getCurrentPeriod,
  getPlanDetailsStrict,
  getPlanDetails,
  getPlanConfig,
  getPlansCatalog,
  getPlanLimit,
  sanitizePublicStore
} = require('./tenants/plans');

const {
  encryptStoreCredentials,
  decryptStoreCredentials,
  hashStorePassword,
  verifyStorePassword
} = require('./tenants/store-crypto');

const {
  storesCache,
  storeSecretsCache,
  cachedProducts,
  cachedOrders,
  storesLastSyncAt,
  productsLastSyncAt,
  ordersLastSyncAt
} = require('./tenants/store-cache');

const {
  getAllStores,
  getStoreById,
  getStoreBySubdomain,
  getStorePublic,
  ensureRequestStoreLoaded,
  resolveStoreFromRequest,
  getStoreSubscriptionAccess
} = require('./tenants/tenant-resolver');

const {
  verifyStoreCredentials,
  getStorePaymentCredentials,
  saveStorePaymentCredentials,
  clearStorePaymentCredentials
} = require('./tenants/store-secrets');

const {
  checkAndDeductAiCredit,
  checkAndConsumeAiQuota,
  refundAiCredit,
  getAiQuotaStatus
} = require('./tenants/ai-quota');

const {
  readStoreProducts,
  fetchStoreProductsFromDb,
  writeStoreProducts,
  saveSingleStoreProduct,
  adjustStoreStockAtomic,
  deleteStoreProduct,
  syncStoreProductsToFirestore,
  readStoreOrders,
  fetchStoreOrdersFromDb,
  writeStoreOrders,
  saveSingleStoreOrder,
  getSingleStoreOrder
} = require('./tenants/store-inventory');

const {
  getDefaultSectionsForStore,
  getStoreSections
} = require('./tenants/default-sections');

let isInitialized = false;
let initPromise = null;

/**
 * Normaliza un documento de Firestore preservando TODOS los campos de suscripción y pagos MP (PAY-01).
 */
function hydrateStoreFromDbDoc(st) {
  const planDefaults = getPlanDetails(st.plan || st.planId || 'Starter');
  const resolvedSubdomain = st.subdomain || st.id;
  return sanitizePublicStore({
    ...st,
    id: st.id,
    subdomain: resolvedSubdomain,
    fullDomain: st.fullDomain || `${resolvedSubdomain}.capfit.store`,
    name: st.name || `Tienda ${st.id}`,
    tagline: st.tagline || '',
    ownerEmail: st.ownerEmail || `admin@${resolvedSubdomain}.shop`,
    ownerUid: st.ownerUid || null,
    plan: st.plan || planDefaults.id,
    planId: st.planId || st.plan || planDefaults.id,
    about: st.about || null,
    sections: st.sections || null,
    aiMonthlyLimit: st.aiMonthlyLimit !== undefined ? Number(st.aiMonthlyLimit) : planDefaults.aiMonthlyLimit,
    aiGenerationsUsed: st.aiGenerationsUsed !== undefined ? Number(st.aiGenerationsUsed) : 0,
    aiPeriod: st.aiPeriod || getCurrentAiPeriod(),
    brandColor: st.brandColor || '#111111',
    createdAt: st.createdAt || new Date().toISOString(),
    active: st.active !== undefined ? Boolean(st.active) : true,
    subscriptionStatus: st.subscriptionStatus || 'active',
    subscriptionId: st.subscriptionId !== undefined ? st.subscriptionId : null,
    preapprovalId: st.preapprovalId !== undefined ? st.preapprovalId : null,
    pendingPreapprovalId: st.pendingPreapprovalId !== undefined ? st.pendingPreapprovalId : null,
    pendingPlanId: st.pendingPlanId !== undefined ? st.pendingPlanId : null,
    subscribedAt: st.subscribedAt !== undefined ? st.subscribedAt : null,
    payerEmail: st.payerEmail !== undefined ? st.payerEmail : null,
    subscriptionExpiresAt: st.subscriptionExpiresAt !== undefined ? st.subscriptionExpiresAt : null,
    gracePeriodEndsAt: st.gracePeriodEndsAt !== undefined ? st.gracePeriodEndsAt : null,
    mpConnected: Boolean(st.mpConnected),
    mpConnectionMode: st.mpConnectionMode || null,
    mpAccountLabel: st.mpAccountLabel || null,
    mpLiveMode: Boolean(st.mpLiveMode),
    mpUserId: st.mpUserId !== undefined ? st.mpUserId : null,
    mpConnectedAt: st.mpConnectedAt || null
  });
}

/**
 * Inicializa y sincroniza tiendas, productos y órdenes desde Firestore
 */
async function init() {
  if (isInitialized) return Array.from(storesCache.values());
  if (initPromise) return initPromise;

  initPromise = (async () => {
    try {
      if (FirebaseDb && typeof FirebaseDb.testConnection === 'function') {
        await FirebaseDb.testConnection();
      }

      const dbStores = await FirebaseDb.getStores();
      if (Array.isArray(dbStores) && dbStores.length > 0) {
        const now = Date.now();
        dbStores.forEach(st => {
          const sanitized = hydrateStoreFromDbDoc(st);
          storesCache.set(sanitized.id, sanitized);
          storesLastSyncAt.set(sanitized.id, now);
        });
      }

      if (!storesCache.has('principal')) {
        storesCache.set('principal', { ...defaultPrincipal });
      }

      // Cargar productos y órdenes en background
      for (const store of storesCache.values()) {
        const sId = store.id;
        try {
          const prods = await FirebaseDb.getProductsByStore(sId);
          cachedProducts.set(sId, Array.isArray(prods) ? prods : []);
        } catch (_) {
          cachedProducts.set(sId, []);
        }

        try {
          const ords = await FirebaseDb.getOrdersByStore(sId);
          cachedOrders.set(sId, Array.isArray(ords) ? ords : []);
        } catch (_) {
          cachedOrders.set(sId, []);
        }
      }

      isInitialized = true;
    } catch (err) {
      console.warn('[StoreManager] Aviso al sincronizar Firestore en init:', err.message);
    } finally {
      initPromise = null;
    }
    return Array.from(storesCache.values());
  })();

  return initPromise;
}

async function ensureInitialized() {
  if (!isInitialized) {
    await init();
  }
  return true;
}

/**
 * Crea o actualiza una tienda separando datos públicos (stores) de credenciales (store_secrets)
 */
async function createOrUpdateStoreWithSecrets(storeInput) {
  const {
    id,
    subdomain,
    name,
    tagline = '',
    about = '',
    adminUsername,
    adminPassword,
    username,
    password,
    plan = 'Starter',
    aiMonthlyLimit,
    active = true,
    brandColor = '#111111',
    ownerEmail = '',
    ownerUid = null
  } = storeInput;

  const storeId = String(id || subdomain || '').trim();
  if (!storeId) {
    throw new Error('Se requiere un id o subdomain para crear o actualizar la tienda.');
  }

  const planDefaults = getPlanDetails(plan);
  const resolvedLimit =
    typeof aiMonthlyLimit === 'number' ? aiMonthlyLimit : planDefaults.aiMonthlyLimit;

  const existing = storesCache.get(storeId) || {};

  // 1. Guardar en stores/{storeId} SIN CREDENCIALES
  const publicStoreData = {
    id: storeId,
    subdomain: subdomain || existing.subdomain || storeId,
    fullDomain: `${subdomain || existing.subdomain || storeId}.capfit.store`,
    name: name || existing.name || storeId,
    tagline: tagline !== undefined ? tagline : existing.tagline || '',
    about: about !== undefined ? about : existing.about || '',
    sections: storeInput.sections !== undefined ? storeInput.sections : (existing.sections || null),
    plan: planDefaults.id,
    planId: storeInput.planId || planDefaults.id,
    aiMonthlyLimit: resolvedLimit,
    aiGenerationsUsed: storeInput.aiGenerationsUsed !== undefined ? Number(storeInput.aiGenerationsUsed) : Number(existing.aiGenerationsUsed || 0),
    aiPeriod: storeInput.aiPeriod || existing.aiPeriod || getCurrentAiPeriod(),
    brandColor: brandColor || existing.brandColor || '#111111',
    ownerEmail: ownerEmail || existing.ownerEmail || '',
    ownerUid: ownerUid || existing.ownerUid || null,
    active: Boolean(active),
    subscriptionStatus: storeInput.subscriptionStatus !== undefined ? storeInput.subscriptionStatus : (existing.subscriptionStatus || 'active'),
    subscriptionId: storeInput.subscriptionId !== undefined ? storeInput.subscriptionId : (existing.subscriptionId || null),
    preapprovalId: storeInput.preapprovalId !== undefined ? storeInput.preapprovalId : (existing.preapprovalId || null),
    pendingPreapprovalId: storeInput.pendingPreapprovalId !== undefined ? storeInput.pendingPreapprovalId : (existing.pendingPreapprovalId || null),
    pendingPlanId: storeInput.pendingPlanId !== undefined ? storeInput.pendingPlanId : (existing.pendingPlanId || null),
    subscribedAt: storeInput.subscribedAt !== undefined ? storeInput.subscribedAt : (existing.subscribedAt || null),
    payerEmail: storeInput.payerEmail !== undefined ? storeInput.payerEmail : (existing.payerEmail || null),
    subscriptionExpiresAt: storeInput.subscriptionExpiresAt !== undefined ? storeInput.subscriptionExpiresAt : (existing.subscriptionExpiresAt || null),
    gracePeriodEndsAt: storeInput.gracePeriodEndsAt !== undefined ? storeInput.gracePeriodEndsAt : (existing.gracePeriodEndsAt || null),
    mpConnected: storeInput.mpConnected !== undefined ? Boolean(storeInput.mpConnected) : Boolean(existing.mpConnected),
    mpConnectionMode: storeInput.mpConnectionMode !== undefined ? storeInput.mpConnectionMode : (existing.mpConnectionMode || null),
    mpAccountLabel: storeInput.mpAccountLabel !== undefined ? storeInput.mpAccountLabel : (existing.mpAccountLabel || null),
    mpLiveMode: storeInput.mpLiveMode !== undefined ? Boolean(storeInput.mpLiveMode) : Boolean(existing.mpLiveMode),
    mpUserId: storeInput.mpUserId !== undefined ? storeInput.mpUserId : (existing.mpUserId || null),
    mpConnectedAt: storeInput.mpConnectedAt !== undefined ? storeInput.mpConnectedAt : (existing.mpConnectedAt || null),
    createdAt: existing.createdAt || new Date().toISOString(),
    adminUsername: FirebaseDb.DELETE_FIELD,
    adminPassword: FirebaseDb.DELETE_FIELD
  };

  try {
    await FirebaseDb.setDocData(['stores', storeId], publicStoreData, { merge: true });
  } catch (err) {
    console.warn('Error guardando store en Firestore:', err.message);
  }

  // 2. Guardar credenciales exclusivamente en store_secrets/{storeId} con contraseña hasheada (scrypt)
  const effectiveUser = adminUsername || username;
  const effectivePass = adminPassword || password;
  if (effectiveUser !== undefined || effectivePass !== undefined) {
    const existingSecret = storeSecretsCache.get(storeId) || {};
    const finalUser = effectiveUser || existingSecret.adminUsername || `admin_${storeId}`;
    const rawPass = effectivePass !== undefined ? effectivePass : (existingSecret.adminPassword || '');
    const hashedPass = rawPass ? hashStorePassword(rawPass) : '';
    storeSecretsCache.set(storeId, {
      ...existingSecret,
      storeId,
      adminUsername: finalUser,
      adminPassword: hashedPass
    });

    const secretData = {
      storeId,
      adminUsername: finalUser,
      adminPassword: hashedPass,
      updatedAt: FirebaseDb.SERVER_TIMESTAMP
    };
    try {
      await FirebaseDb.setDocData(['store_secrets', storeId], secretData, { merge: true });
    } catch (err) {
      console.warn('Error guardando store_secrets en Firestore:', err.message);
    }
  }

  const cleanCached = sanitizePublicStore({
    ...publicStoreData,
    createdAt: existing.createdAt || new Date().toISOString()
  });
  storesCache.set(storeId, cleanCached);
  storesLastSyncAt.set(storeId, Date.now());

  return cleanCached;
}

function createStore(params) {
  const cleanSub = (params.subdomain || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9-]/g, '')
    .replace(/^-+|-+$/g, '');

  if (!cleanSub) throw new Error('El subdominio es obligatorio y debe ser alfanumérico.');
  if (RESERVED_SUBDOMAINS.includes(cleanSub)) {
    throw new Error(`El subdominio "${cleanSub}" está reservado.`);
  }

  const cleanOwnerEmail = (params.ownerEmail || `contacto@${cleanSub}.com`).toLowerCase().trim();
  const cleanOwnerUid = params.ownerUid ? String(params.ownerUid).trim() : null;

  // Regla estricta: 1 correo = 1 tienda (y 1 UID = 1 tienda)
  for (const existing of storesCache.values()) {
    if (!existing || existing.id === cleanSub || existing.id === 'principal') continue;
    const exEmail = (existing.ownerEmail || '').toLowerCase().trim();
    if (cleanOwnerEmail && exEmail && exEmail === cleanOwnerEmail) {
      throw new Error(`El correo "${cleanOwnerEmail}" ya tiene una tienda registrada ("${existing.name}" en ${existing.subdomain}.capfit.store). Solo se permite una tienda por correo electrónico.`);
    }
    if (cleanOwnerUid && existing.ownerUid && String(existing.ownerUid) === cleanOwnerUid) {
      throw new Error(`Esta cuenta de usuario ya tiene una tienda registrada ("${existing.name}" en ${existing.subdomain}.capfit.store). Solo se permite una tienda por cuenta.`);
    }
  }

  const planDetails = getPlanDetails(params.plan || 'starter');
  const limit = params.aiMonthlyLimit !== undefined ? Number(params.aiMonthlyLimit) : planDetails.aiMonthlyLimit;

  const publicData = {
    id: cleanSub,
    subdomain: cleanSub,
    fullDomain: `${cleanSub}.capfit.store`,
    name: (params.name || `Tienda ${cleanSub}`).trim(),
    tagline: (params.tagline || 'Tienda personalizada').trim(),
    ownerEmail: cleanOwnerEmail,
    ownerUid: cleanOwnerUid,
    plan: planDetails.id,
    planId: planDetails.id,
    aiMonthlyLimit: limit,
    aiGenerationsUsed: 0,
    aiPeriod: getCurrentAiPeriod(),
    brandColor: params.brandColor || '#111111',
    createdAt: new Date().toISOString(),
    active: true
  };

  // Actualizar cachés en memoria de inmediato (sincrónico) antes de lanzar la escritura a Firestore
  const cleanCached = sanitizePublicStore(publicData);
  storesCache.set(cleanSub, cleanCached);
  storesLastSyncAt.set(cleanSub, Date.now());
  cachedProducts.set(cleanSub, []);
  productsLastSyncAt.set(cleanSub, Date.now());
  cachedOrders.set(cleanSub, []);
  ordersLastSyncAt.set(cleanSub, Date.now());

  const syncPromise = createOrUpdateStoreWithSecrets({
    ...publicData,
    adminUsername: params.username || params.adminUsername,
    adminPassword: params.password || params.adminPassword
  }).catch(e => console.warn('createStore background sync:', e.message));

  Object.defineProperty(publicData, 'syncPromise', {
    value: syncPromise,
    enumerable: false,
    configurable: true
  });

  return publicData;
}

function updateStore(idOrData, maybeUpdates) {
  let targetId = idOrData;
  let updates = maybeUpdates;

  if (typeof idOrData === 'object' && idOrData !== null && !maybeUpdates) {
    targetId = idOrData.id || idOrData.subdomain;
    updates = idOrData;
  }

  const s = getStoreById(targetId);
  if (!s) throw new Error('Tienda no encontrada');

  if (updates.ownerEmail !== undefined || updates.ownerUid !== undefined) {
    const nextEmail = updates.ownerEmail !== undefined ? String(updates.ownerEmail || '').toLowerCase().trim() : (s.ownerEmail || '').toLowerCase().trim();
    const nextUid = updates.ownerUid !== undefined ? (updates.ownerUid ? String(updates.ownerUid).trim() : null) : s.ownerUid;
    for (const existing of storesCache.values()) {
      if (!existing || existing.id === s.id || existing.id === 'principal') continue;
      const exEmail = (existing.ownerEmail || '').toLowerCase().trim();
      if (nextEmail && exEmail && exEmail === nextEmail) {
        throw new Error(`El correo "${nextEmail}" ya pertenece a la tienda "${existing.name}" (${existing.subdomain}.capfit.store). Solo se permite una tienda por correo.`);
      }
      if (nextUid && existing.ownerUid && String(existing.ownerUid) === nextUid) {
        throw new Error(`Esta cuenta de usuario ya es dueña de la tienda "${existing.name}" (${existing.subdomain}.capfit.store). Solo se permite una tienda por cuenta.`);
      }
    }
  }

  if (updates.name !== undefined) s.name = updates.name.trim();
  if (updates.tagline !== undefined) s.tagline = updates.tagline.trim();
  if (updates.ownerUid !== undefined) s.ownerUid = updates.ownerUid;
  if (updates.ownerEmail !== undefined) s.ownerEmail = String(updates.ownerEmail || '').toLowerCase().trim();
  if (updates.plan !== undefined) {
    const pDetails = getPlanDetails(updates.plan);
    s.plan = pDetails.id;
    s.planId = pDetails.id;
    if (updates.aiMonthlyLimit === undefined) {
      s.aiMonthlyLimit = pDetails.aiMonthlyLimit;
    }
  }
  if (updates.planId !== undefined) s.planId = updates.planId;
  if (updates.aiMonthlyLimit !== undefined) s.aiMonthlyLimit = Number(updates.aiMonthlyLimit);
  if (updates.aiGenerationsUsed !== undefined) s.aiGenerationsUsed = Number(updates.aiGenerationsUsed);
  if (updates.resetAiUsage === true) s.aiGenerationsUsed = 0;
  if (updates.brandColor !== undefined) s.brandColor = updates.brandColor;
  if (updates.about !== undefined) s.about = updates.about;
  if (updates.sections !== undefined) s.sections = updates.sections;
  if (updates.active !== undefined) s.active = Boolean(updates.active);
  if (updates.subscriptionStatus !== undefined) s.subscriptionStatus = updates.subscriptionStatus;
  if (updates.subscriptionId !== undefined) s.subscriptionId = updates.subscriptionId;
  if (updates.preapprovalId !== undefined) s.preapprovalId = updates.preapprovalId;
  if (updates.pendingPreapprovalId !== undefined) s.pendingPreapprovalId = updates.pendingPreapprovalId;
  if (updates.pendingPlanId !== undefined) s.pendingPlanId = updates.pendingPlanId;
  if (updates.subscribedAt !== undefined) s.subscribedAt = updates.subscribedAt;
  if (updates.payerEmail !== undefined) s.payerEmail = updates.payerEmail;
  if (updates.subscriptionExpiresAt !== undefined) s.subscriptionExpiresAt = updates.subscriptionExpiresAt;
  if (updates.gracePeriodEndsAt !== undefined) s.gracePeriodEndsAt = updates.gracePeriodEndsAt;
  if (updates.mpConnected !== undefined) s.mpConnected = Boolean(updates.mpConnected);
  if (updates.mpConnectionMode !== undefined) s.mpConnectionMode = updates.mpConnectionMode;
  if (updates.mpAccountLabel !== undefined) s.mpAccountLabel = updates.mpAccountLabel;
  if (updates.mpLiveMode !== undefined) s.mpLiveMode = Boolean(updates.mpLiveMode);
  if (updates.mpUserId !== undefined) s.mpUserId = updates.mpUserId;
  if (updates.mpConnectedAt !== undefined) s.mpConnectedAt = updates.mpConnectedAt;

  storesCache.set(s.id, sanitizePublicStore(s));
  storesLastSyncAt.set(s.id, Date.now());

  // Actualizar Firestore
  const syncPromise = createOrUpdateStoreWithSecrets({
    ...s,
    adminUsername: updates.adminUsername || updates.username,
    adminPassword: updates.adminPassword || updates.password
  }).catch(e => console.warn('updateStore sync:', e.message));

  Object.defineProperty(s, 'syncPromise', {
    value: syncPromise,
    enumerable: false,
    configurable: true
  });

  return s;
}

/**
 * Actualiza una tienda y espera explícitamente a que la escritura en Firestore finalice (Serverless-safe: PAY-02 / SUB-06).
 */
async function updateStoreAndSync(idOrData, maybeUpdates) {
  const updated = updateStore(idOrData, maybeUpdates);
  if (updated && updated.syncPromise) {
    await updated.syncPromise;
  }
  return updated;
}

async function updateStorePlanAndQuota(storeId, planName, customLimit = null) {
  const planDetails = getPlanDetails(planName);
  const newLimit = typeof customLimit === 'number' ? customLimit : planDetails.aiMonthlyLimit;

  return updateStoreAndSync(storeId, {
    plan: planDetails.id,
    planId: planDetails.id,
    aiMonthlyLimit: newLimit
  });
}

async function deleteStore(storeId) {
  if (!storeId || storeId === 'principal') {
    throw new Error('No se puede eliminar la tienda principal.');
  }
  try {
    await FirebaseDb.deleteStore(storeId);
    await FirebaseDb.deleteStoreSecret(storeId);
  } catch (_) {}
  storesCache.delete(storeId);
  storeSecretsCache.delete(storeId);
  cachedProducts.delete(storeId);
  cachedOrders.delete(storeId);
  storesLastSyncAt.delete(storeId);
  productsLastSyncAt.delete(storeId);
  ordersLastSyncAt.delete(storeId);
  return true;
}

function updateStoreSections(storeId, sectionKey, sectionData) {
  const store = getStoreById(storeId);
  if (!store) throw new Error('Tienda no encontrada');

  const currentSections = getStoreSections(storeId);
  let updatedSections = { ...currentSections };

  if (sectionKey && sectionData) {
    updatedSections[sectionKey] = {
      ...(updatedSections[sectionKey] || {}),
      ...sectionData
    };
  } else if (typeof sectionData === 'object' && !sectionKey) {
    updatedSections = { ...updatedSections, ...sectionData };
  }

  const updates = { sections: updatedSections };
  if (updatedSections.about) {
    updates.about = updatedSections.about;
  }

  updateStore(store.id, updates);
  return updatedSections;
}

// ── VINCULACIÓN DE DUEÑOS ──

function findStoresByOwner({ email, uid }) {
  const stores = getAllStores();
  const cleanEmail = (email || '').toLowerCase().trim();
  return stores.filter(s => {
    if (uid && s.ownerUid === uid) return true;
    if (cleanEmail && s.ownerEmail && s.ownerEmail.toLowerCase() === cleanEmail) return true;
    return false;
  });
}

function linkStoreOwner(arg1, arg2) {
  let storeId, uid, email, displayName, role;
  if (typeof arg1 === 'string' && arg2 && typeof arg2 === 'object') {
    storeId = arg1;
    uid = arg2.uid;
    email = arg2.email;
    displayName = arg2.displayName;
    role = arg2.role;
  } else if (arg1 && typeof arg1 === 'object') {
    storeId = arg1.storeId;
    uid = arg1.uid;
    email = arg1.email;
    displayName = arg1.displayName;
    role = arg1.role;
  }

  const store = getStoreById(storeId);
  const cleanEmail = (email || '').toLowerCase().trim();

  // Verificar que este correo o UID no sea dueño de otra tienda distinta (regla 1 correo = 1 tienda)
  const existingOwned = findStoresByOwner({ email: cleanEmail, uid });
  const conflictingStore = existingOwned.find(st => st.id !== 'principal' && (!store || st.id !== store.id));
  if (conflictingStore) {
    // Nunca sobrescribir otra tienda ni pisar store_owners con una segunda tienda; mantener su única tienda asignada
    return conflictingStore;
  }

  const promises = [];
  if (store) {
    if (uid) store.ownerUid = uid;
    if (cleanEmail) store.ownerEmail = cleanEmail;
    const updated = updateStore(store.id, { ownerUid: uid, ownerEmail: cleanEmail });
    if (updated && updated.syncPromise) promises.push(updated.syncPromise);
  }

  if (FirebaseDb && typeof FirebaseDb.saveStoreOwner === 'function' && (uid || cleanEmail)) {
    promises.push(
      FirebaseDb.saveStoreOwner({
        uid: uid || String(cleanEmail).toLowerCase().replace(/[^a-z0-9_-]/g, '_'),
        email: cleanEmail,
        displayName: displayName || (store ? store.name : ''),
        role: role || 'store_owner',
        storeId: store ? store.id : (storeId || ''),
        subdomain: store ? store.subdomain : '',
        createdAt: new Date().toISOString()
      }).catch(() => {})
    );
  }
  if (store) {
    Object.defineProperty(store, 'syncPromise', {
      value: Promise.all(promises),
      enumerable: false,
      configurable: true
    });
  }
  return store;
}

function getDatabaseInfo() {
  const status = FirebaseDb && typeof FirebaseDb.getConnectionStatus === 'function'
    ? FirebaseDb.getConnectionStatus()
    : { isConnected: true, connectionError: null, sdkMode: 'client', isAdminSdk: false };

  return {
    provider: 'Firebase Firestore',
    edition: 'Enterprise Cloud DB',
    projectId: 'capfit-6689b',
    databaseId: '(default)',
    sdkMode: status.sdkMode || 'client',
    isAdminSdk: Boolean(status.isAdminSdk),
    connected: status.isConnected,
    storageType: '100% Cloud Database (Firestore)',
    collections: ['stores', 'store_secrets', 'products', 'orders', 'ai_logs', 'store_owners', 'webhook_events'],
    multiTenant: true,
    statusText: status.isConnected ? 'Conectada y Operativa' : 'Verificando enlace'
  };
}

/**
 * Evaluación lazy sin cron extra (Vercel Free):
 * Si una tienda canceló voluntariamente (`cancelling`) y venció su período ya abonado (`subscriptionExpiresAt`),
 * la pasa automáticamente a plan FREE y sincroniza en Firestore (SUB-02 / Q5).
 */
async function reconcileStoreSubscriptionState(storeOrId) {
  const store = typeof storeOrId === 'object' && storeOrId !== null
    ? storeOrId
    : getStoreById(storeOrId);
  if (!store) return null;

  const access = getStoreSubscriptionAccess(store);
  if (access && access.needsFreeDowngrade) {
    const freePlan = PLAN_CONFIG.Free;
    return updateStoreAndSync(store.id, {
      plan: freePlan.name,
      planId: freePlan.id,
      aiMonthlyLimit: freePlan.aiMonthlyLimit,
      subscriptionStatus: 'active',
      subscriptionId: 'free_tier',
      preapprovalId: null,
      subscriptionExpiresAt: null,
      gracePeriodEndsAt: null
    });
  }
  return store;
}

const StoreManager = {
  // Configuración y Cuotas
  PLAN_CONFIG,
  defaultPrincipal,
  getCurrentAiPeriod,
  getCurrentPeriod,
  getPlanDetailsStrict,
  getPlanDetails,
  getPlanConfig,
  getPlansCatalog,
  getPlanLimit,

  // Inicialización y Resolución
  init,
  ensureInitialized,
  ensureRequestStoreLoaded,
  hydrateStoreFromDbDoc,
  sanitizePublicStore,
  getAllStores,
  getStoreById,
  getStoreBySubdomain,
  getStorePublic,
  resolveStoreFromRequest,

  // CRUD Tiendas y Secretos Aislados
  createOrUpdateStoreWithSecrets,
  createStore,
  updateStore,
  updateStoreAndSync,
  updateStorePlanAndQuota,
  deleteStore,
  verifyStoreCredentials,
  encryptStoreCredentials,
  decryptStoreCredentials,
  hashStorePassword,
  verifyStorePassword,
  getStorePaymentCredentials,
  saveStorePaymentCredentials,
  clearStorePaymentCredentials,
  getStoreSubscriptionAccess,
  reconcileStoreSubscriptionState,

  // Cuotas de IA
  checkAndDeductAiCredit,
  checkAndConsumeAiQuota,
  refundAiCredit,
  getAiQuotaStatus,

  // Catálogo y Órdenes
  readStoreProducts,
  fetchStoreProductsFromDb,
  writeStoreProducts,
  saveSingleStoreProduct,
  adjustStoreStockAtomic,
  deleteStoreProduct,
  syncStoreProductsToFirestore,
  readStoreOrders,
  fetchStoreOrdersFromDb,
  writeStoreOrders,
  saveSingleStoreOrder,
  getSingleStoreOrder,

  // Secciones
  getDefaultSectionsForStore,
  getStoreSections,
  updateStoreSections,

  // Cuentas y Diagnóstico
  findStoresByOwner,
  linkStoreOwner,
  getDatabaseInfo
};

module.exports = StoreManager;
module.exports.StoreManager = StoreManager;