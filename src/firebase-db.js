/**
 * Firebase Firestore & Storage Integration for CAPFIT Multi-Tenant SaaS
 *
 * Arquitectura de Seguridad (SEC-03):
 * - Modo Primario (Producción y recomendado): Firebase Admin SDK (`firebase-admin`)
 *   inicializado vía `FIREBASE_SERVICE_ACCOUNT_JSON`, `FIREBASE_CLIENT_EMAIL` +
 *   `FIREBASE_PRIVATE_KEY`, o `GOOGLE_APPLICATION_CREDENTIALS`. Permite cerrar
 *   `firestore.rules` eliminando todos los `request.auth == null`.
 * - Modo Respaldo (solo si aún no se cargó Service Account en entorno local):
 *   SDK Cliente (`firebase/firestore`) con advertencia explícita en logs.
 *
 * Expone primitivas unificadas (`getDocData`, `setDocData`, `updateDocData`,
 * `deleteDocData`, `queryCollection`, `runFirestoreTransaction`,
 * `adjustStoreProductsStockAtomic`, `claimWebhookEvent`) para que ningún módulo
 * del backend dependa directamente de `firebase/firestore`.
 */

const crypto = require('crypto');
const firebaseConfig = require('../firebase-applet-config.json');

// Sentinels agnósticos de SDK (traducidos automáticamente a Admin FieldValue o Client SDK)
const SERVER_TIMESTAMP = Object.freeze({ __capfitSentinel: 'serverTimestamp' });
const DELETE_FIELD = Object.freeze({ __capfitSentinel: 'deleteField' });
function incrementValue(n) {
  return { __capfitSentinel: 'increment', value: Number(n) || 0 };
}

let sdkMode = 'client';
let adminApp = null;
let adminDb = null;
let adminStorage = null;
let AdminFieldValue = null;

let clientApp = null;
let clientDb = null;
let clientStorage = null;
let clientFs = null;
let clientSt = null;

function parseServiceAccountFromEnv() {
  const rawJson = (process.env.FIREBASE_SERVICE_ACCOUNT_JSON || '').trim();
  if (rawJson) {
    try {
      const decoded = rawJson.startsWith('{')
        ? rawJson
        : Buffer.from(rawJson, 'base64').toString('utf8');
      const parsed = JSON.parse(decoded);
      if (parsed && parsed.client_email && parsed.private_key) {
        parsed.private_key = String(parsed.private_key).replace(/\\n/g, '\n');
        return parsed;
      }
    } catch (err) {
      console.error('❌ [FirebaseDb] Error parseando FIREBASE_SERVICE_ACCOUNT_JSON:', err.message);
    }
  }

  const clientEmail = (process.env.FIREBASE_CLIENT_EMAIL || '').trim();
  const privateKey = (process.env.FIREBASE_PRIVATE_KEY || '').trim();
  if (clientEmail && privateKey) {
    return {
      project_id: process.env.FIREBASE_PROJECT_ID || firebaseConfig.projectId,
      client_email: clientEmail,
      private_key: privateKey.replace(/\\n/g, '\n')
    };
  }

  return null;
}

function initFirebaseAdminIfConfigured() {
  const serviceAccount = parseServiceAccountFromEnv();
  const hasAppDefaultCreds = Boolean((process.env.GOOGLE_APPLICATION_CREDENTIALS || '').trim());

  if (!serviceAccount && !hasAppDefaultCreds) {
    return false;
  }

  try {
    const adminAppMod = require('firebase-admin/app');
    const adminFsMod = require('firebase-admin/firestore');
    const adminStMod = require('firebase-admin/storage');

    const projectId = (serviceAccount && serviceAccount.project_id) || process.env.FIREBASE_PROJECT_ID || firebaseConfig.projectId;
    const storageBucket = process.env.FIREBASE_STORAGE_BUCKET || firebaseConfig.storageBucket;

    const existingApps = adminAppMod.getApps();
    if (existingApps.length > 0) {
      adminApp = existingApps[0];
    } else {
      adminApp = adminAppMod.initializeApp({
        credential: serviceAccount
          ? adminAppMod.cert(serviceAccount)
          : adminAppMod.applicationDefault(),
        projectId,
        storageBucket
      });
    }

    const dbId = firebaseConfig.firestoreDatabaseId;
    adminDb = dbId && dbId !== '(default)'
      ? adminFsMod.getFirestore(adminApp, dbId)
      : adminFsMod.getFirestore(adminApp);
    if (typeof adminDb.settings === 'function') {
      try {
        adminDb.settings({ ignoreUndefinedProperties: true });
      } catch (_) {}
    }

    AdminFieldValue = adminFsMod.FieldValue;
    adminStorage = adminStMod.getStorage(adminApp);
    sdkMode = 'admin';
    return true;
  } catch (err) {
    console.error('❌ [FirebaseDb] Falló inicialización de Firebase Admin SDK:', err.message);
    return false;
  }
}

function initFirebaseClientFallback() {
  const isProd = process.env.NODE_ENV === 'production' || Boolean(process.env.VERCEL);
  const logLevel = isProd ? 'error' : 'warn';
  console[logLevel](
    isProd
      ? '🚨 [FirebaseDb] FIREBASE_SERVICE_ACCOUNT_JSON no configurada en producción. Usando SDK cliente temporal; configure la Service Account para operar con firestore.rules cerradas.'
      : '⚠️ [FirebaseDb] FIREBASE_SERVICE_ACCOUNT_JSON no configurada; iniciando en modo SDK cliente de respaldo.'
  );

  const { initializeApp } = require('firebase/app');
  clientFs = require('firebase/firestore');
  clientSt = require('firebase/storage');

  clientApp = initializeApp(firebaseConfig);
  clientDb = clientFs.getFirestore(clientApp, firebaseConfig.firestoreDatabaseId);
  clientStorage = clientSt.getStorage(
    clientApp,
    firebaseConfig.storageBucket ? `gs://${firebaseConfig.storageBucket}` : undefined
  );
  sdkMode = 'client';
}

if (!initFirebaseAdminIfConfigured()) {
  initFirebaseClientFallback();
}

const db = sdkMode === 'admin' ? adminDb : clientDb;
const app = sdkMode === 'admin' ? adminApp : clientApp;
const storage = sdkMode === 'admin' ? adminStorage : clientStorage;

let isConnected = false;
let connectionError = null;

const OperationType = {
  CREATE: 'create',
  UPDATE: 'update',
  DELETE: 'delete',
  LIST: 'list',
  GET: 'get',
  WRITE: 'write'
};

function handleFirestoreError(error, operationType, path) {
  const errInfo = {
    error: error instanceof Error ? error.message : String(error),
    operationType,
    path,
    sdkMode,
    timestamp: new Date().toISOString()
  };
  console.error('Firestore Error:', JSON.stringify(errInfo));
  return errInfo;
}

// ── TRADUCCIÓN DE SENTINELS Y REFERENCIAS UNIFICADAS ──

function translateWritePayload(value) {
  if (value === undefined) return undefined;
  if (value === null || typeof value !== 'object') return value;

  if (value.__capfitSentinel === 'serverTimestamp') {
    return sdkMode === 'admin' ? AdminFieldValue.serverTimestamp() : clientFs.serverTimestamp();
  }
  if (value.__capfitSentinel === 'deleteField') {
    return sdkMode === 'admin' ? AdminFieldValue.delete() : clientFs.deleteField();
  }
  if (value.__capfitSentinel === 'increment') {
    return sdkMode === 'admin'
      ? AdminFieldValue.increment(value.value)
      : clientFs.increment(value.value);
  }

  if (Array.isArray(value)) {
    return value.map(item => translateWritePayload(item)).filter(item => item !== undefined);
  }

  if (value instanceof Date) return value;

  const out = {};
  for (const [k, v] of Object.entries(value)) {
    if (v === undefined) continue;
    const translated = translateWritePayload(v);
    if (translated !== undefined) {
      out[k] = translated;
    }
  }
  return out;
}

function getDocRef(pathSegments) {
  const segs = Array.isArray(pathSegments)
    ? pathSegments.map(s => String(s))
    : String(pathSegments).split('/').filter(Boolean);

  if (sdkMode === 'admin') {
    return adminDb.doc(segs.join('/'));
  }
  return clientFs.doc(clientDb, ...segs);
}

function getCollectionRef(collectionSegments) {
  const segs = Array.isArray(collectionSegments)
    ? collectionSegments.map(s => String(s))
    : String(collectionSegments).split('/').filter(Boolean);

  if (sdkMode === 'admin') {
    return adminDb.collection(segs.join('/'));
  }
  return clientFs.collection(clientDb, ...segs);
}

function snapExists(snap) {
  if (!snap) return false;
  return typeof snap.exists === 'function' ? snap.exists() : Boolean(snap.exists);
}

// ── PRIMITIVAS UNIFICADAS (ADMIN + CLIENT FALLBACK) ──

async function getDocData(pathSegments) {
  const ref = getDocRef(pathSegments);
  const snap = sdkMode === 'admin' ? await ref.get() : await clientFs.getDoc(ref);
  if (!snapExists(snap)) return null;
  return { _docId: snap.id, ...snap.data() };
}

async function setDocData(pathSegments, data, options = { merge: true }) {
  const ref = getDocRef(pathSegments);
  const payload = translateWritePayload(data);
  if (sdkMode === 'admin') {
    await ref.set(payload, options);
  } else {
    await clientFs.setDoc(ref, payload, options);
  }
  return true;
}

async function updateDocData(pathSegments, data) {
  const ref = getDocRef(pathSegments);
  const payload = translateWritePayload(data);
  if (sdkMode === 'admin') {
    await ref.update(payload);
  } else {
    await clientFs.updateDoc(ref, payload);
  }
  return true;
}

async function deleteDocData(pathSegments) {
  const ref = getDocRef(pathSegments);
  if (sdkMode === 'admin') {
    await ref.delete();
  } else {
    await clientFs.deleteDoc(ref);
  }
  return true;
}

async function queryCollection(collectionSegments, filters = []) {
  const colRef = getCollectionRef(collectionSegments);

  if (sdkMode === 'admin') {
    let q = colRef;
    for (const [field, op, val] of filters) {
      q = q.where(field, op, val);
    }
    const snap = await q.get();
    const docs = [];
    snap.forEach(docSnap => {
      docs.push({ _docId: docSnap.id, ...docSnap.data() });
    });
    return docs;
  }

  let q = colRef;
  if (Array.isArray(filters) && filters.length > 0) {
    const clauses = filters.map(([field, op, val]) => clientFs.where(field, op, val));
    q = clientFs.query(colRef, ...clauses);
  }
  const snap = await clientFs.getDocs(q);
  const docs = [];
  snap.forEach(docSnap => {
    docs.push({ _docId: docSnap.id, ...docSnap.data() });
  });
  return docs;
}

async function runFirestoreTransaction(updateFn) {
  if (sdkMode === 'admin') {
    return adminDb.runTransaction(async (tx) => {
      const wrappedTx = {
        async get(pathSegments) {
          const ref = getDocRef(pathSegments);
          const snap = await tx.get(ref);
          return snapExists(snap) ? { _docId: snap.id, ...snap.data() } : null;
        },
        set(pathSegments, data, options = { merge: true }) {
          const ref = getDocRef(pathSegments);
          tx.set(ref, translateWritePayload(data), options);
        },
        update(pathSegments, data) {
          const ref = getDocRef(pathSegments);
          tx.update(ref, translateWritePayload(data));
        },
        delete(pathSegments) {
          const ref = getDocRef(pathSegments);
          tx.delete(ref);
        }
      };
      return updateFn(wrappedTx);
    });
  }

  return clientFs.runTransaction(clientDb, async (tx) => {
    const wrappedTx = {
      async get(pathSegments) {
        const ref = getDocRef(pathSegments);
        const snap = await tx.get(ref);
        return snapExists(snap) ? { _docId: snap.id, ...snap.data() } : null;
      },
      set(pathSegments, data, options = { merge: true }) {
        const ref = getDocRef(pathSegments);
        tx.set(ref, translateWritePayload(data), options);
      },
      update(pathSegments, data) {
        const ref = getDocRef(pathSegments);
        tx.update(ref, translateWritePayload(data));
      },
      delete(pathSegments) {
        const ref = getDocRef(pathSegments);
        tx.delete(ref);
      }
    };
    return updateFn(wrappedTx);
  });
}

// ── PRUEBA DE CONEXIÓN ──

async function testConnection() {
  try {
    if (sdkMode === 'admin') {
      await adminDb.doc('test/connection').get();
    } else {
      await clientFs.getDocFromServer(clientFs.doc(clientDb, 'test', 'connection'));
    }
    isConnected = true;
    connectionError = null;
    console.log(`✅ Conexión con Firebase Firestore verificada exitosamente (SDK: ${sdkMode}).`);
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration (client is offline).');
    }
    if (error.code === 'permission-denied' || error.code === 'not-found' || error.code === 7 || error.code === 5) {
      isConnected = true;
      console.log(`✅ Firebase Firestore accesible en la nube (SDK: ${sdkMode}, código: ${error.code}).`);
    } else {
      connectionError = error.message;
      console.warn('⚠️ Nota sobre Firebase Firestore:', error.message);
      if (!String(error.message || '').includes('offline')) {
        isConnected = true;
      }
    }
  }
}

// Iniciar prueba de conexión en arranque
testConnection();

// ── CRUD STORES ──

async function getStores() {
  try {
    const docs = await queryCollection(['stores']);
    return docs.map(({ _docId, ...data }) => ({ id: _docId, ...data }));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'stores');
    return [];
  }
}

async function getStoreByIdFromDb(storeId) {
  if (!storeId) return null;
  const cleanId = String(storeId).trim();
  try {
    const direct = await getDocData(['stores', cleanId]);
    if (direct) {
      const { _docId, ...data } = direct;
      return { id: _docId, ...data };
    }
    const matches = await queryCollection(['stores'], [['subdomain', '==', cleanId]]);
    if (matches.length > 0) {
      const { _docId, ...data } = matches[0];
      return { id: _docId, ...data };
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `stores/${cleanId}`);
  }
  return null;
}

async function saveStore(store) {
  try {
    await setDocData(['stores', String(store.id)], store, { merge: true });
    return true;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `stores/${store.id}`);
    return false;
  }
}

async function deleteStore(storeId) {
  try {
    await deleteDocData(['stores', String(storeId)]);
    return true;
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `stores/${storeId}`);
    return false;
  }
}

async function incrementStoreAiUsage(storeId, currentPeriod, resetFirst = false) {
  if (!storeId) return false;
  try {
    if (resetFirst) {
      await updateDocData(['stores', String(storeId)], {
        aiPeriod: currentPeriod,
        aiGenerationsUsed: 1,
        updatedAt: new Date().toISOString()
      });
    } else {
      await updateDocData(['stores', String(storeId)], {
        aiPeriod: currentPeriod,
        aiGenerationsUsed: incrementValue(1),
        updatedAt: new Date().toISOString()
      });
    }
    return true;
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `stores/${storeId}`);
    return false;
  }
}

// ── CRUD STORE SECRETS (PRIVATE PER-TENANT CREDENTIALS) ──

async function getStoreSecret(storeId) {
  if (!storeId) return null;
  const cleanId = String(storeId).trim();
  try {
    const snap = await getDocData(['store_secrets', cleanId]);
    if (!snap) return null;
    const { _docId, ...data } = snap;
    return { storeId: _docId, ...data };
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `store_secrets/${cleanId}`);
    return null;
  }
}

async function saveStoreSecret(storeId, secretData) {
  if (!storeId || !secretData) return false;
  const cleanId = String(storeId).trim();
  try {
    await setDocData(
      ['store_secrets', cleanId],
      {
        ...secretData,
        storeId: cleanId,
        updatedAt: new Date().toISOString()
      },
      { merge: true }
    );
    return true;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `store_secrets/${cleanId}`);
    return false;
  }
}

async function deleteStoreSecret(storeId) {
  if (!storeId) return false;
  const cleanId = String(storeId).trim();
  try {
    await deleteDocData(['store_secrets', cleanId]);
    return true;
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `store_secrets/${cleanId}`);
    return false;
  }
}

// ── CRUD PRODUCTS & ATOMIC STOCK TRANSACTIONS ──

function sanitizeProduct(p, storeId) {
  const sId = storeId || p.storeId || 'principal';
  const prodId = String(p.id || `prod_${Date.now()}`);
  return {
    id: prodId,
    storeId: sId,
    nombre: String(p.nombre || 'Producto sin nombre'),
    tipo: String(p.tipo || p.categoria || 'gorra').toLowerCase(),
    categoria: String(p.categoria || p.tipo || 'gorra'),
    marca: String(p.marca || 'CAPFIT'),
    coleccion: String(p.coleccion || 'Urbana'),
    precio: Number(p.precio) || 0,
    precioAnterior: p.precioAnterior !== null && p.precioAnterior !== undefined && p.precioAnterior !== '' ? Number(p.precioAnterior) : null,
    stock: p.stock !== undefined && p.stock !== null ? Number(p.stock) : 10,
    badge: p.badge || null,
    tag: p.badge || p.tag || '',
    imgPreview: p.imgPreview || p.imgFrontal || p.imagen || '',
    imgFrontal: p.imgFrontal || p.imgPreview || p.imagen || '',
    imagen: p.imagen || p.imgPreview || p.imgFrontal || '',
    colores: Array.isArray(p.colores) ? p.colores : [{ name: 'Negro', hex: '#111111' }],
    color: (p.colores && p.colores[0] && p.colores[0].name) || p.color || 'Varios',
    detalles: Array.isArray(p.detalles) ? p.detalles : ['Calidad premium', 'Garantía oficial'],
    descripcion: Array.isArray(p.detalles) ? p.detalles.join(', ') : (p.descripcion || ''),
    esNuevo: Boolean(p.badge && p.badge.toLowerCase().includes('nuevo')),
    destacado: Boolean(p.rating && p.rating >= 4.9),
    rating: p.rating ? Number(p.rating) : 4.9,
    reviews: p.reviews ? Number(p.reviews) : 50,
    updatedAt: new Date().toISOString()
  };
}

async function getProductsByStore(storeId) {
  const sId = storeId || 'principal';
  try {
    const subItems = await queryCollection(['stores', sId, 'products']);
    if (subItems.length > 0) {
      return subItems.map(({ _docId, ...data }) => ({ id: data.id || _docId, ...data }));
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, `stores/${sId}/products`);
  }

  try {
    const globalItems = await queryCollection(['products'], [['storeId', '==', sId]]);
    return globalItems.map(({ _docId, ...data }) => ({ id: data.id || _docId, ...data }));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'products');
    return [];
  }
}

async function saveProduct(product, storeId) {
  const clean = sanitizeProduct(product, storeId);
  const sId = clean.storeId;
  const prodId = clean.id;
  const compositeId = `${sId}__${prodId}`;

  let okSub = false;
  let okGlobal = false;

  try {
    await setDocData(['stores', sId, 'products', prodId], clean, { merge: true });
    okSub = true;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `stores/${sId}/products/${prodId}`);
  }

  try {
    await setDocData(['products', compositeId], clean, { merge: true });
    okGlobal = true;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `products/${compositeId}`);
  }

  return okSub || okGlobal;
}

async function deleteProduct(productId, storeId) {
  const sId = storeId || 'principal';
  const prodId = String(productId);
  const compositeId = `${sId}__${prodId}`;

  try {
    await deleteDocData(['stores', sId, 'products', prodId]);
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `stores/${sId}/products/${prodId}`);
  }

  try {
    await deleteDocData(['products', compositeId]);
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `products/${compositeId}`);
  }

  try {
    await deleteDocData(['products', prodId]);
  } catch (_) {}

  return true;
}

async function syncAllStoreProducts(storeId, products) {
  if (!Array.isArray(products) || products.length === 0) return { ok: true, count: 0 };
  const sId = storeId || 'principal';
  let synced = 0;
  for (const p of products) {
    try {
      const res = await saveProduct(p, sId);
      if (res) synced++;
    } catch (_) {}
  }
  return { ok: true, count: synced, total: products.length, storeId: sId };
}

/**
 * Ajusta stock de productos puntuales dentro de una transacción atómica de Firestore (SEC-05).
 * - Evita condiciones de carrera ante pagos simultáneos.
 * - Solo lee/escribe los productos involucrados (elimina write amplification).
 * - Para descuentos (`delta < 0`) sobre pagos ya aprobados (`allowClampToZero: true`),
 *   registra cualquier conflicto de stock sin tirar error para no perder un pedido ya cobrado.
 */
async function adjustStoreProductsStockAtomic(storeId, itemDeltas, options = {}) {
  const sId = String(storeId || 'principal').trim();
  const { allowClampToZero = true } = options;
  if (!Array.isArray(itemDeltas) || itemDeltas.length === 0) {
    return { ok: true, updatedProducts: [], conflicts: [] };
  }

  // Agrupar deltas repetidos por productId
  const aggregated = new Map();
  for (const item of itemDeltas) {
    if (!item || item.productId === undefined || item.productId === null) continue;
    const prodId = String(item.productId).trim();
    const delta = Number(item.delta) || 0;
    if (!prodId || delta === 0) continue;
    aggregated.set(prodId, (aggregated.get(prodId) || 0) + delta);
  }

  const entries = Array.from(aggregated.entries());
  if (entries.length === 0) {
    return { ok: true, updatedProducts: [], conflicts: [] };
  }

  try {
    return await runFirestoreTransaction(async (tx) => {
      const reads = [];
      // 1. Todas las lecturas primero (requisito de transacciones Firestore)
      for (const [prodId, delta] of entries) {
        const subPath = ['stores', sId, 'products', prodId];
        const globalPath = ['products', `${sId}__${prodId}`];
        const subDoc = await tx.get(subPath);
        const globalDoc = await tx.get(globalPath);
        reads.push({ prodId, delta, subPath, globalPath, subDoc, globalDoc });
      }

      const nowIso = new Date().toISOString();
      const updatedProducts = [];
      const conflicts = [];

      // 2. Calcular nuevos stocks y aplicar escrituras puntuales
      for (const entry of reads) {
        const source = entry.subDoc || entry.globalDoc;
        if (!source) {
          conflicts.push({
            productId: entry.prodId,
            reason: 'PRODUCT_NOT_FOUND',
            delta: entry.delta
          });
          continue;
        }

        const currentStock = Number(source.stock !== undefined && source.stock !== null ? source.stock : 0);
        let nextStock = currentStock + entry.delta;

        if (nextStock < 0) {
          conflicts.push({
            productId: entry.prodId,
            productName: source.nombre || entry.prodId,
            requested: Math.abs(entry.delta),
            available: currentStock,
            reason: 'INSUFFICIENT_STOCK'
          });
          if (!allowClampToZero) {
            throw new Error(`Stock insuficiente para ${source.nombre || entry.prodId} (disponible: ${currentStock})`);
          }
          nextStock = 0;
        }

        const patch = { stock: nextStock, updatedAt: nowIso };
        if (entry.subDoc) {
          tx.set(entry.subPath, patch, { merge: true });
        }
        if (entry.globalDoc) {
          tx.set(entry.globalPath, patch, { merge: true });
        }

        updatedProducts.push({
          id: entry.prodId,
          previousStock: currentStock,
          newStock: nextStock
        });
      }

      return { ok: true, updatedProducts, conflicts };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `stores/${sId}/products/* (atomic stock)`);
    return { ok: false, error: err.message, updatedProducts: [], conflicts: [] };
  }
}

// ── WEBHOOK IDEMPOTENCY (DISTRIBUIDA EN FIRESTORE + FAST-PATH MEMORIA) ──

const memoryClaimedWebhooks = new Set();

function sanitizeWebhookDocId(eventKey) {
  return String(eventKey || '')
    .trim()
    .replace(/[^a-zA-Z0-9_.:-]/g, '_')
    .slice(0, 180);
}

/**
 * Reclama de forma atómica un evento de webhook en `webhook_events/{eventKey}`.
 * Garantiza procesamiento único entre múltiples instancias Serverless en Vercel.
 */
async function claimWebhookEvent(eventKey, metadata = {}) {
  const safeId = sanitizeWebhookDocId(eventKey);
  if (!safeId) return { claimed: true, duplicate: false };

  if (memoryClaimedWebhooks.has(safeId)) {
    return { claimed: false, duplicate: true };
  }

  try {
    const result = await runFirestoreTransaction(async (tx) => {
      const existing = await tx.get(['webhook_events', safeId]);
      if (existing) {
        return { claimed: false, duplicate: true, existing };
      }
      tx.set(
        ['webhook_events', safeId],
        {
          eventKey: String(eventKey),
          ...metadata,
          claimedAt: new Date().toISOString()
        },
        { merge: false }
      );
      return { claimed: true, duplicate: false };
    });
    memoryClaimedWebhooks.add(safeId);
    return result;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `webhook_events/${safeId}`);
    // Si Firestore falla por permisos/red, evitar doble procesamiento dentro de la instancia actual
    memoryClaimedWebhooks.add(safeId);
    return { claimed: true, duplicate: false, fallbackMemoryOnly: true };
  }
}

async function releaseWebhookEvent(eventKey) {
  const safeId = sanitizeWebhookDocId(eventKey);
  if (!safeId) return false;
  memoryClaimedWebhooks.delete(safeId);
  try {
    await deleteDocData(['webhook_events', safeId]);
    return true;
  } catch (_) {
    return false;
  }
}

// ── CRUD ORDERS (COMPOSITE TENANT ISOLATION & FULL FIELD FIDELITY) ──

function getCompositeOrderDocId(storeId, orderId) {
  const cleanStore = String(storeId || 'principal').trim();
  const cleanOrder = String(orderId || '').trim().replace(/\//g, '_');
  if (cleanOrder.startsWith(`${cleanStore}__`)) {
    return cleanOrder;
  }
  return `${cleanStore}__${cleanOrder}`;
}

function normalizeOrderForPersistence(order, fallbackStoreId = null) {
  const sId = String(order.storeId || fallbackStoreId || 'principal').trim();
  const orderId = String(order.id || `ORD-${Date.now()}`).trim();
  const nowIso = new Date().toISOString();
  const totalVal = Number(order.total !== undefined ? order.total : order.totalAmount) || 0;
  const shippingVal = Number(order.shipping !== undefined ? order.shipping : order.shippingCost) || 0;
  const subtotalVal = Number(order.subtotal) !== undefined && !isNaN(Number(order.subtotal))
    ? Number(order.subtotal)
    : Math.max(0, totalVal - shippingVal);

  return {
    ...order,
    id: orderId,
    storeId: sId,
    userId: order.userId !== undefined ? order.userId : null,
    buyerEmail: order.buyerEmail || (order.customer && order.customer.email) || '',
    isClaimed: Boolean(order.isClaimed || order.userId),
    customer: order.customer || {},
    items: Array.isArray(order.items) ? order.items : [],
    subtotal: subtotalVal,
    shipping: shippingVal,
    shippingCost: shippingVal,
    total: totalVal,
    totalAmount: totalVal,
    currency: order.currency || 'ARS',
    paymentMethod: order.paymentMethod || 'Mercado Pago',
    paymentStatus: order.paymentStatus || 'Pendiente',
    shippingStatus: order.shippingStatus || 'Por preparar',
    shippingTracking: order.shippingTracking || {
      carrier: 'Andreani',
      trackingCode: order.trackingCode || '',
      shippedAt: null
    },
    trackingCode: order.trackingCode || (order.shippingTracking && order.shippingTracking.trackingCode) || '',
    notes: order.notes || '',
    status: order.status || 'pending',
    mpPreferenceId: order.mpPreferenceId || null,
    mpPaymentId: order.mpPaymentId || null,
    externalReference: order.externalReference || `ord_${sId}_${orderId}`,
    processedWebhookIds: Array.isArray(order.processedWebhookIds) ? order.processedWebhookIds : [],
    stockDeducted: Boolean(order.stockDeducted),
    stockRestored: Boolean(order.stockRestored),
    stockConflict: Boolean(order.stockConflict),
    customerStatsCounted: Boolean(order.customerStatsCounted),
    date: order.date || order.createdAt || nowIso,
    createdAt: order.createdAt || order.date || nowIso,
    paidAt: order.paidAt || null,
    updatedAt: nowIso
  };
}

async function getOrdersByStore(storeId) {
  const sId = String(storeId || 'principal').trim();
  try {
    const docs = await queryCollection(['orders'], [['storeId', '==', sId]]);
    const ordersMap = new Map();
    for (const { _docId, ...data } of docs) {
      if (data && data.id) {
        ordersMap.set(String(data.id), data);
      }
    }
    const orders = Array.from(ordersMap.values());
    orders.sort((a, b) => new Date(b.createdAt || b.date || 0) - new Date(a.createdAt || a.date || 0));
    return orders;
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'orders');
    return [];
  }
}

async function getOrderById(storeId, orderId) {
  if (!orderId) return null;
  const sId = String(storeId || 'principal').trim();
  const compositeId = getCompositeOrderDocId(sId, orderId);

  try {
    const compositeDoc = await getDocData(['orders', compositeId]);
    if (compositeDoc) {
      const { _docId, ...data } = compositeDoc;
      if (!data.storeId || String(data.storeId).toLowerCase() === sId.toLowerCase()) {
        return data;
      }
    }

    const legacyDoc = await getDocData(['orders', String(orderId).replace(/\//g, '_')]);
    if (legacyDoc) {
      const { _docId, ...data } = legacyDoc;
      if (!data.storeId || String(data.storeId).toLowerCase() === sId.toLowerCase()) {
        return data;
      }
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `orders/${compositeId}`);
  }
  return null;
}

async function getOrderByExternalReference(storeId, externalReference) {
  if (!externalReference) return null;
  const sId = String(storeId || 'principal').trim();
  try {
    const docs = await queryCollection(
      ['orders'],
      [
        ['storeId', '==', sId],
        ['externalReference', '==', String(externalReference)]
      ]
    );
    if (docs.length > 0) {
      const { _docId, ...data } = docs[0];
      return data;
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `orders?externalReference=${externalReference}`);
  }
  return null;
}

async function saveOrder(order, fallbackStoreId = null) {
  if (!order || !order.id) return false;
  const normalized = normalizeOrderForPersistence(order, fallbackStoreId);
  const compositeId = getCompositeOrderDocId(normalized.storeId, normalized.id);
  try {
    await setDocData(['orders', compositeId], normalized, { merge: true });
    return true;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `orders/${compositeId}`);
    return false;
  }
}

async function updateOrder(orderId, updates, storeId = null) {
  const sId = storeId || (updates && updates.storeId) || 'principal';
  const compositeId = getCompositeOrderDocId(sId, orderId);
  try {
    await setDocData(
      ['orders', compositeId],
      {
        ...updates,
        id: String(orderId),
        storeId: String(sId),
        updatedAt: new Date().toISOString()
      },
      { merge: true }
    );
    return true;
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `orders/${compositeId}`);
    return false;
  }
}

async function updateOrderIdempotent(storeId, orderId, updates, webhookEventKey = null) {
  const existing = await getOrderById(storeId, orderId);
  const baseOrder = existing || { id: orderId, storeId };
  const processedList = Array.isArray(baseOrder.processedWebhookIds) ? [...baseOrder.processedWebhookIds] : [];

  if (webhookEventKey && processedList.includes(String(webhookEventKey))) {
    return { ok: true, duplicate: true, order: baseOrder };
  }

  if (webhookEventKey) {
    processedList.push(String(webhookEventKey));
  }

  const merged = normalizeOrderForPersistence({
    ...baseOrder,
    ...updates,
    processedWebhookIds: processedList
  }, storeId);

  await saveOrder(merged, storeId);
  return { ok: true, duplicate: false, order: merged };
}

async function deleteOrder(orderId, storeId = 'principal') {
  const compositeId = getCompositeOrderDocId(storeId, orderId);
  try {
    await deleteDocData(['orders', compositeId]);
    return true;
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `orders/${compositeId}`);
    return false;
  }
}

// ── FIREBASE STORAGE: MULTI-TENANT PRODUCT IMAGES ──

async function uploadStoreProductImage({ storeId, filename, buffer, contentType = 'image/webp' }) {
  const cleanStoreId = String(storeId || 'principal').trim().replace(/[^a-zA-Z0-9_-]/g, '_');
  const cleanFilename = String(filename || `prod_${Date.now()}.webp`).replace(/[^a-zA-Z0-9._-]/g, '_');
  const storagePath = `stores/${cleanStoreId}/products/${cleanFilename}`;

  try {
    if (sdkMode === 'admin' && adminStorage) {
      const bucketName = process.env.FIREBASE_STORAGE_BUCKET || firebaseConfig.storageBucket;
      const bucket = adminStorage.bucket(bucketName);
      const file = bucket.file(storagePath);
      const downloadToken = crypto.randomUUID();
      await file.save(buffer, {
        metadata: {
          contentType,
          metadata: {
            storeId: cleanStoreId,
            uploadedAt: new Date().toISOString(),
            firebaseStorageDownloadTokens: downloadToken
          }
        }
      });
      const downloadUrl = `https://firebasestorage.googleapis.com/v0/b/${bucket.name}/o/${encodeURIComponent(storagePath)}?alt=media&token=${downloadToken}`;
      return {
        ok: true,
        storage: 'firebase_storage_admin',
        path: storagePath,
        url: downloadUrl
      };
    }

    const fileRef = clientSt.ref(clientStorage, storagePath);
    const snapshot = await clientSt.uploadBytes(fileRef, buffer, {
      contentType,
      customMetadata: {
        storeId: cleanStoreId,
        uploadedAt: new Date().toISOString()
      }
    });
    const downloadUrl = await clientSt.getDownloadURL(snapshot.ref);
    return {
      ok: true,
      storage: 'firebase_storage',
      path: storagePath,
      url: downloadUrl
    };
  } catch (err) {
    console.warn(`[FirebaseStorage] Aviso al subir ${storagePath} a Firebase Storage (${err.message}).`);
    return {
      ok: false,
      error: err.message,
      path: storagePath
    };
  }
}

// ── AUDIT AI LOGS ──

async function logAITryOn(logData) {
  try {
    const logId = `log_${Date.now()}_${Math.random().toString(36).substr(2, 6)}`;
    await setDocData(['ai_logs', logId], {
      id: logId,
      ...logData,
      timestamp: new Date().toISOString()
    }, { merge: false });
    return true;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, 'ai_logs');
    return false;
  }
}

// ── STORE OWNERS (ADMIN USERS) ──

async function saveStoreOwner(owner) {
  if (!owner || (!owner.uid && !owner.email)) return false;
  const docId = String(owner.uid || owner.email).trim().replace(/\//g, '_');
  try {
    await setDocData(
      ['store_owners', docId],
      {
        ...owner,
        uid: owner.uid || docId,
        updatedAt: new Date().toISOString()
      },
      { merge: true }
    );
    return true;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `store_owners/${docId}`);
    return false;
  }
}

async function getStoreOwner(uid) {
  try {
    const data = await getDocData(['store_owners', String(uid)]);
    if (!data) return null;
    const { _docId, ...rest } = data;
    return rest;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `store_owners/${uid}`);
    return null;
  }
}

module.exports = {
  db,
  app,
  storage,
  sdkMode,
  isAdminSdk: () => sdkMode === 'admin',
  SERVER_TIMESTAMP,
  DELETE_FIELD,
  incrementValue,
  getDocData,
  setDocData,
  updateDocData,
  deleteDocData,
  queryCollection,
  runFirestoreTransaction,
  adjustStoreProductsStockAtomic,
  claimWebhookEvent,
  releaseWebhookEvent,
  testConnection,
  handleFirestoreError,
  isConnected: () => isConnected,
  getConnectionStatus: () => ({
    isConnected,
    connectionError,
    sdkMode,
    isAdminSdk: sdkMode === 'admin',
    databaseId: firebaseConfig.firestoreDatabaseId,
    storageBucket: firebaseConfig.storageBucket
  }),
  getStores,
  getStoreByIdFromDb,
  saveStore,
  deleteStore,
  incrementStoreAiUsage,
  getStoreSecret,
  saveStoreSecret,
  deleteStoreSecret,
  getProductsByStore,
  saveProduct,
  deleteProduct,
  syncAllStoreProducts,
  getCompositeOrderDocId,
  normalizeOrderForPersistence,
  getOrdersByStore,
  getOrderById,
  getOrderByExternalReference,
  saveOrder,
  updateOrder,
  updateOrderIdempotent,
  deleteOrder,
  uploadStoreProductImage,
  logAITryOn,
  saveStoreOwner,
  getStoreOwner
};
