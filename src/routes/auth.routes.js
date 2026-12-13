/**
 * CAPFIT — Rutas de Autenticación (Admin Login, Firebase REST Bridge, Verify y Register)
 */

const StoreManager = require('../store-manager');
const FirebaseDb = require('../firebase-db');
const CustomerService = require('../customer-service');
const AuthGuard = require('../auth-guard');
const { readBody, sendJson, httpsReq } = require('../http/utils');

function matchesStoreIdentifier(st, ident) {
  if (!st || !ident) return false;
  const low = ident.toLowerCase();
  if (st.id && st.id.toLowerCase() === low) return true;
  if (st.subdomain && st.subdomain.toLowerCase() === low) return true;
  if (st.ownerEmail && st.ownerEmail.toLowerCase() === low) return true;
  if (st.name && st.name.toLowerCase() === low) return true;
  if (st.id && `admin_${st.id.toLowerCase()}` === low) return true;
  if (st.subdomain && `admin_${st.subdomain.toLowerCase()}` === low) return true;
  if (low.startsWith('admin_') && low.replace('admin_', '') === st.id.toLowerCase()) return true;
  return false;
}

function mapFirebaseRestError(rawMsg) {
  const msg = String(rawMsg || 'UNKNOWN_ERROR');
  if (msg.includes('EMAIL_NOT_FOUND') || msg.includes('INVALID_PASSWORD') || msg.includes('INVALID_LOGIN_CREDENTIALS')) {
    return { code: 'auth/invalid-credential', message: 'Email o contraseña incorrectos.' };
  }
  if (msg.includes('INVALID_EMAIL')) {
    return { code: 'auth/invalid-email', message: 'El formato del correo electrónico no es válido.' };
  }
  if (msg.includes('EMAIL_EXISTS')) {
    return { code: 'auth/email-already-in-use', message: 'Este correo ya se encuentra registrado. Iniciá sesión o probá con otro correo.' };
  }
  if (msg.includes('WEAK_PASSWORD')) {
    return { code: 'auth/weak-password', message: 'La contraseña debe tener al menos 6 caracteres.' };
  }
  if (msg.includes('OPERATION_NOT_ALLOWED') || msg.includes('ADMIN_ONLY_OPERATION')) {
    return { code: 'auth/operation-not-allowed', message: 'El proveedor Email/Contraseña requiere activación en Firebase Console (Authentication → Sign-in method → Correo electrónico/contraseña).' };
  }
  if (msg.includes('USER_DISABLED')) {
    return { code: 'auth/user-disabled', message: 'Esta cuenta de usuario ha sido deshabilitada.' };
  }
  if (msg.includes('TOO_MANY_ATTEMPTS_TRY_LATER')) {
    return { code: 'auth/too-many-requests', message: 'Demasiados intentos fallidos. Esperá unos minutos e intentá de nuevo.' };
  }
  return { code: 'auth/internal-error', message: msg };
}

async function handleAuthRoutes({ req, res, reqPath, currentStore }) {
  // 1. POST /api/admin/login (Login SuperAdmin o Dueño de Tienda validado contra store_secrets / ADMIN_PASSWORD)
  if (reqPath === '/api/admin/login' && req.method === 'POST') {
    try {
      const raw = await readBody(req);
      const { username, password, storeId } = JSON.parse(raw.toString() || '{}');
      const expectedSuperPassword = (process.env.ADMIN_PASSWORD || '').trim();
      const cleanPass = (password || '').trim();
      const cleanUser = (username || '').trim();
      const cleanStoreId = (storeId && typeof storeId === 'string' && !storeId.startsWith('ais-')) ? storeId.trim() : '';

      if (!cleanPass) {
        sendJson(res, 400, { ok: false, error: 'Por favor, ingresá la contraseña.' });
        return true;
      }

      // Rechazar explícitamente contraseñas de demostración históricas
      const forbiddenDemoPasswords = ['123456', 'tienda1pass', 'tienda2pass', 'capfit2026'];
      if (forbiddenDemoPasswords.includes(cleanPass) && (!expectedSuperPassword || cleanPass !== expectedSuperPassword)) {
        sendJson(res, 401, {
          ok: false,
          error: 'Las contraseñas de prueba están deshabilitadas. Iniciá sesión con tu cuenta verificada o tus credenciales privadas.'
        });
        return true;
      }

      const allStores = StoreManager.getAllStores();

      // 1. Verificar si es login de SuperAdmin con clave maestra configurada en variable de entorno
      const superadminEmail = (process.env.SUPERADMIN_EMAIL || 'lucasg33322@gmail.com').toLowerCase().trim();
      const isSuperAdminUser = !cleanUser || cleanUser.toLowerCase() === 'admin' || cleanUser.toLowerCase() === 'superadmin' || cleanUser.toLowerCase() === 'admin@capfit.shop' || cleanUser.toLowerCase() === superadminEmail;

      if (expectedSuperPassword && cleanPass === expectedSuperPassword) {
        let targetStore = null;
        if (cleanUser && !isSuperAdminUser) {
          targetStore = allStores.find(s => matchesStoreIdentifier(s, cleanUser));
        }
        if (!targetStore && cleanStoreId) {
          targetStore = StoreManager.getStoreById(cleanStoreId) || StoreManager.getStoreBySubdomain(cleanStoreId);
        }
        if (!targetStore) {
          targetStore = (currentStore && currentStore.id !== 'principal' ? currentStore : null) || StoreManager.getStoreById('principal') || allStores[0];
        }

        const resolvedStoreId = targetStore ? targetStore.id : 'principal';
        const signedToken = AuthGuard.signSessionToken({
          uid: 'superadmin',
          email: superadminEmail,
          role: 'superadmin',
          storeId: resolvedStoreId,
          ownedStoreIds: allStores.map(s => s.id)
        });

        sendJson(res, 200, {
          ok: true,
          role: 'superadmin',
          storeId: resolvedStoreId,
          subdomain: targetStore ? targetStore.subdomain : 'capfit',
          storeName: targetStore ? targetStore.name : 'CAPFIT Platform Admin',
          token: signedToken,
          message: `Autenticación exitosa como Administrador de la Plataforma (${targetStore ? targetStore.name : 'CAPFIT'})`
        });
        return true;
      }

      // 2. Verificar credenciales de tienda específica contra store_secrets
      let candidateStores = [];
      if (cleanUser) {
        candidateStores = allStores.filter(s => matchesStoreIdentifier(s, cleanUser));
      }
      if (cleanStoreId) {
        const explicitStore = StoreManager.getStoreById(cleanStoreId) || StoreManager.getStoreBySubdomain(cleanStoreId);
        if (explicitStore && !candidateStores.some(s => s.id === explicitStore.id)) {
          candidateStores.push(explicitStore);
        }
      }
      if (currentStore && currentStore.id !== 'principal' && !candidateStores.some(s => s.id === currentStore.id)) {
        candidateStores.push(currentStore);
      }

      let matchedStore = null;
      for (const st of candidateStores) {
        const check = await StoreManager.verifyStoreCredentials(st.id, cleanUser, cleanPass);
        if (check && check.valid) {
          matchedStore = st;
          break;
        }
      }

      if (matchedStore) {
        const signedToken = AuthGuard.signSessionToken({
          uid: matchedStore.ownerUid || `owner:${matchedStore.id}`,
          email: matchedStore.ownerEmail || cleanUser,
          role: 'store_owner',
          storeId: matchedStore.id,
          ownedStoreIds: [matchedStore.id]
        });

        sendJson(res, 200, {
          ok: true,
          role: 'store_owner',
          storeId: matchedStore.id,
          subdomain: matchedStore.subdomain,
          storeName: matchedStore.name,
          plan: matchedStore.plan || 'Starter',
          token: signedToken,
          message: `Bienvenido al panel de ${matchedStore.name}`
        });
        return true;
      }

      sendJson(res, 401, {
        ok: false,
        error: 'Credenciales inválidas. Comprobá el usuario/email y contraseña de tu tienda.'
      });
    } catch (e) {
      sendJson(res, 400, { ok: false, error: 'Datos de login inválidos: ' + e.message });
    }
    return true;
  }

  // 1.04 POST /api/auth/firebase-rest (Puente oficial a Firebase Auth REST API para entornos/iframes que bloquean gstatic/googleapis en cliente)
  if (reqPath === '/api/auth/firebase-rest' && req.method === 'POST') {
    try {
      const raw = await readBody(req);
      const body = JSON.parse(raw.toString() || '{}');
      const action = String(body.action || '').trim();
      const fbAppletCfg = require('../../firebase-applet-config.json');
      const fbApiKey = (process.env.FIREBASE_API_KEY || (fbAppletCfg && fbAppletCfg.apiKey) || '').trim();

      if (!fbApiKey) {
        sendJson(res, 500, { ok: false, error: 'FIREBASE_API_KEY no configurada en el servidor.' }, req);
        return true;
      }

      let host = 'identitytoolkit.googleapis.com';
      let endpointPath = '';
      let payloadObj = null;

      if (action === 'signInWithPassword') {
        endpointPath = `/v1/accounts:signInWithPassword?key=${encodeURIComponent(fbApiKey)}`;
        payloadObj = {
          email: String(body.email || '').trim(),
          password: String(body.password || ''),
          returnSecureToken: true
        };
      } else if (action === 'signUp') {
        endpointPath = `/v1/accounts:signUp?key=${encodeURIComponent(fbApiKey)}`;
        payloadObj = {
          email: String(body.email || '').trim(),
          password: String(body.password || ''),
          returnSecureToken: true
        };
      } else if (action === 'updateProfile') {
        endpointPath = `/v1/accounts:update?key=${encodeURIComponent(fbApiKey)}`;
        payloadObj = {
          idToken: String(body.idToken || ''),
          returnSecureToken: true
        };
        if (body.displayName !== undefined) payloadObj.displayName = String(body.displayName);
        if (body.photoURL !== undefined) payloadObj.photoUrl = String(body.photoURL);
      } else if (action === 'sendPasswordResetEmail') {
        endpointPath = `/v1/accounts:sendOobCode?key=${encodeURIComponent(fbApiKey)}`;
        payloadObj = {
          requestType: 'PASSWORD_RESET',
          email: String(body.email || '').trim()
        };
      } else if (action === 'refreshToken') {
        host = 'securetoken.googleapis.com';
        endpointPath = `/v1/token?key=${encodeURIComponent(fbApiKey)}`;
        payloadObj = {
          grant_type: 'refresh_token',
          refresh_token: String(body.refreshToken || '')
        };
      } else {
        sendJson(res, 400, { ok: false, error: `Acción no soportada: ${action}` }, req);
        return true;
      }

      const reqBuf = Buffer.from(JSON.stringify(payloadObj), 'utf8');
      const fbRes = await httpsReq(host, endpointPath, 'POST', {
        'Content-Type': 'application/json',
        'Content-Length': reqBuf.length
      }, reqBuf);

      let fbData = {};
      try {
        fbData = JSON.parse(fbRes.body.toString('utf8') || '{}');
      } catch (_) {}

      if (fbRes.status < 200 || fbRes.status >= 300 || fbData.error) {
        const rawErr = (fbData.error && fbData.error.message) || `HTTP_${fbRes.status}`;
        const mapped = mapFirebaseRestError(rawErr);
        sendJson(res, 400, { ok: false, code: mapped.code, error: mapped.message, rawError: rawErr }, req);
        return true;
      }

      if (action === 'refreshToken') {
        sendJson(res, 200, {
          ok: true,
          idToken: fbData.id_token,
          refreshToken: fbData.refresh_token,
          expiresIn: Number(fbData.expires_in || 3600),
          uid: fbData.user_id
        }, req);
        return true;
      }

      if (action === 'sendPasswordResetEmail') {
        sendJson(res, 200, { ok: true, email: fbData.email }, req);
        return true;
      }

      sendJson(res, 200, {
        ok: true,
        uid: fbData.localId,
        email: fbData.email || String(body.email || '').trim(),
        displayName: fbData.displayName || '',
        photoURL: fbData.photoUrl || fbData.profilePicture || '',
        idToken: fbData.idToken,
        refreshToken: fbData.refreshToken,
        expiresIn: Number(fbData.expiresIn || 3600)
      }, req);
    } catch (e) {
      sendJson(res, 500, { ok: false, code: 'auth/internal-error', error: e.message }, req);
    }
    return true;
  }

  // 1.05 POST /api/admin/auth/firebase-verify (Verificación criptográfica de Firebase ID Token y emisión de sesión HMAC)
  if (reqPath === '/api/admin/auth/firebase-verify' && req.method === 'POST') {
    try {
      const raw = await readBody(req);
      const body = JSON.parse(raw.toString() || '{}');
      const idToken = AuthGuard.extractTokenFromRequest(req) || body.idToken || '';

      if (!idToken) {
        sendJson(res, 401, { ok: false, error: 'Token de identidad Firebase (idToken) requerido para verificar la sesión.' });
        return true;
      }

      const verifiedToken = await AuthGuard.verifyFirebaseIdToken(idToken);
      if (!verifiedToken.verified) {
        sendJson(res, 401, { ok: false, error: verifiedToken.error });
        return true;
      }

      const uid = verifiedToken.uid;
      const cleanEmail = verifiedToken.email;
      const displayName = body.displayName || verifiedToken.name || '';
      const photoURL = body.photoURL || verifiedToken.picture || '';
      const verifiedClaims = verifiedToken.claims || {};

      const superadminEmail = (process.env.SUPERADMIN_EMAIL || 'lucasg33322@gmail.com').toLowerCase().trim();
      const targetStoreId = body.targetStoreId || null;
      const cleanTargetStoreId = (targetStoreId && typeof targetStoreId === 'string' && !targetStoreId.startsWith('ais-')) ? targetStoreId.trim() : null;

      // 1. Consultar documento del usuario en Firestore directamente desde el servidor
      let ownerDoc = null;
      if (FirebaseDb && typeof FirebaseDb.getStoreOwner === 'function') {
        try {
          ownerDoc = await FirebaseDb.getStoreOwner(uid);
        } catch (dbErr) {
          console.warn('[firebase-verify] No se pudo leer store_owners doc:', dbErr.message);
        }
      }

      // 2. Extraer storeId y rol validados desde Custom Claims firmados en el JWT o Documento de Firestore
      const claimStoreId = verifiedClaims.storeId || verifiedClaims.store_id || null;
      const claimRole = verifiedClaims.role || (verifiedClaims.admin === true ? 'superadmin' : null);

      const docStoreId = ownerDoc ? (ownerDoc.storeId || (Array.isArray(ownerDoc.stores) && ownerDoc.stores[0])) : null;
      const docRole = ownerDoc ? ownerDoc.role : null;

      if (cleanTargetStoreId && cleanTargetStoreId !== 'principal' && cleanTargetStoreId !== 'admin_portal' && cleanTargetStoreId !== 'admin') {
        if (!StoreManager.getStoreById(cleanTargetStoreId) && typeof StoreManager.getStorePublic === 'function') {
          await StoreManager.getStorePublic(cleanTargetStoreId).catch(() => {});
        }
      }

      if (docStoreId && !StoreManager.getStoreById(docStoreId) && typeof StoreManager.getStorePublic === 'function') {
        await StoreManager.getStorePublic(docStoreId).catch(() => {});
      }

      let ownedStores = StoreManager.findStoresByOwner({ email: cleanEmail, uid });
      if (ownedStores.length === 0 && CustomerService && typeof CustomerService.detectOwnedStores === 'function') {
        try {
          const detectedIds = await CustomerService.detectOwnedStores(cleanEmail, uid);
          for (const dId of detectedIds) {
            if (!StoreManager.getStoreById(dId) && typeof StoreManager.getStorePublic === 'function') {
              await StoreManager.getStorePublic(dId).catch(() => {});
            }
          }
          ownedStores = StoreManager.findStoresByOwner({ email: cleanEmail, uid });
        } catch (_) {}
      }

      const allStores = StoreManager.getAllStores();
      const isSuperAdmin = (claimRole === 'superadmin') || (docRole === 'superadmin') || (cleanEmail === superadminEmail) || (cleanEmail === 'admin@capfit.shop');

      const validOwnedStoreIds = new Set(ownedStores.map(s => s.id).filter(id => id !== 'principal'));
      if (claimStoreId && claimStoreId !== 'principal') validOwnedStoreIds.add(String(claimStoreId));
      if (docStoreId && docStoreId !== 'principal') validOwnedStoreIds.add(String(docStoreId));

      let targetStore = null;
      if (ownedStores.length > 0) {
        targetStore = ownedStores.find(s => s.id !== 'principal') || ownedStores[0];
      }
      if (!targetStore && (claimStoreId || docStoreId)) {
        const preferredId = claimStoreId || docStoreId;
        targetStore = StoreManager.getStoreById(preferredId) || StoreManager.getStoreBySubdomain(preferredId);
      }
      if (isSuperAdmin && cleanTargetStoreId) {
        const requestedStore = StoreManager.getStoreById(cleanTargetStoreId) || StoreManager.getStoreBySubdomain(cleanTargetStoreId);
        if (requestedStore) {
          targetStore = requestedStore;
        }
      }

      // 3. Caso: Store Owner validado por Custom Claims, Documento Firestore o Propiedad de Tienda
      if (targetStore && validOwnedStoreIds.has(targetStore.id) && !isSuperAdmin) {
        const linked = StoreManager.linkStoreOwner({
          storeId: targetStore.id,
          uid,
          email: cleanEmail,
          displayName: displayName || targetStore.name,
          role: 'store_owner'
        });
        if (linked && linked.syncPromise) await linked.syncPromise;

        const signedToken = AuthGuard.signSessionToken({
          uid,
          email: cleanEmail,
          role: 'store_owner',
          storeId: targetStore.id,
          ownedStoreIds: [targetStore.id]
        });

        sendJson(res, 200, {
          ok: true,
          role: 'store_owner',
          storeId: targetStore.id,
          subdomain: targetStore.subdomain,
          storeName: targetStore.name,
          plan: targetStore.plan || 'Starter',
          verifiedVia: claimStoreId ? 'custom_claims' : (docStoreId ? 'firestore_document' : 'store_ownership'),
          token: signedToken,
          user: { uid, email: cleanEmail, displayName: displayName || targetStore.name, photoURL },
          message: `Acceso concedido a ${targetStore.name} (${targetStore.subdomain}.capfit.store)`
        });
        return true;
      }

      // 4. Caso: SuperAdmin de la plataforma
      if (isSuperAdmin) {
        const storeToManage = targetStore || StoreManager.getStoreById('principal') || allStores[0];
        const resolvedStoreId = storeToManage ? storeToManage.id : 'principal';
        const signedToken = AuthGuard.signSessionToken({
          uid,
          email: cleanEmail,
          role: 'superadmin',
          storeId: resolvedStoreId,
          ownedStoreIds: allStores.map(s => s.id)
        });

        sendJson(res, 200, {
          ok: true,
          role: 'superadmin',
          storeId: resolvedStoreId,
          subdomain: storeToManage ? storeToManage.subdomain : 'capfit',
          storeName: storeToManage ? storeToManage.name : 'CAPFIT Platform Admin',
          token: signedToken,
          user: { uid, email: cleanEmail, displayName: displayName || 'SuperAdmin', photoURL },
          message: `Autenticación exitosa como Administrador de la Plataforma (${storeToManage ? storeToManage.name : 'CAPFIT'})`
        });
        return true;
      }

      // 5. Caso: Usuario autenticado pero aún no tiene tienda registrada como dueño ni claims asignados
      sendJson(res, 200, {
        ok: false,
        code: 'NO_STORE_REGISTERED',
        error: 'Tu usuario está autenticado con Firebase Auth, pero aún no tiene una tienda registrada como Dueño.',
        user: { uid, email: cleanEmail, displayName, photoURL }
      });
    } catch (e) {
      sendJson(res, 500, { ok: false, error: e.message });
    }
    return true;
  }

  // 1.06 POST /api/admin/auth/firebase-register (Registro de nueva tienda para Dueño vía Firebase Auth verificado)
  if (reqPath === '/api/admin/auth/firebase-register' && req.method === 'POST') {
    try {
      const raw = await readBody(req);
      const body = JSON.parse(raw.toString() || '{}');
      const { displayName, storeName, subdomain, tagline } = body;
      const idToken = AuthGuard.extractTokenFromRequest(req) || body.idToken || '';

      if (!idToken) {
        sendJson(res, 401, { ok: false, error: 'Se requiere token de identidad Firebase Auth (idToken) verificado.' });
        return true;
      }

      const verifiedToken = await AuthGuard.verifyFirebaseIdToken(idToken);
      if (!verifiedToken.verified) {
        sendJson(res, 401, { ok: false, error: verifiedToken.error });
        return true;
      }

      const uid = verifiedToken.uid;
      const cleanEmail = (verifiedToken.email || '').toLowerCase().trim();

      if (!subdomain || !storeName) {
        sendJson(res, 400, { ok: false, error: 'El nombre de la tienda y el subdominio son obligatorios.' });
        return true;
      }

      const cleanSubCheck = String(subdomain).toLowerCase().trim().replace(/[^a-z0-9-]/g, '').replace(/^-+|-+$/g, '');

      // 1. Regla estricta: 1 correo = 1 tienda
      if (FirebaseDb && typeof FirebaseDb.getStoreOwner === 'function') {
        try {
          const existingOwnerDoc = await FirebaseDb.getStoreOwner(uid);
          const docStoreId = existingOwnerDoc && (existingOwnerDoc.storeId || (Array.isArray(existingOwnerDoc.stores) && existingOwnerDoc.stores[0]));
          if (docStoreId && docStoreId !== 'principal') {
            if (!StoreManager.getStoreById(docStoreId) && typeof StoreManager.getStorePublic === 'function') {
              await StoreManager.getStorePublic(docStoreId).catch(() => {});
            }
          }
        } catch (_) {}
      }

      if (CustomerService && typeof CustomerService.detectOwnedStores === 'function') {
        try {
          const detectedIds = await CustomerService.detectOwnedStores(cleanEmail, uid);
          for (const dId of detectedIds) {
            if (!StoreManager.getStoreById(dId) && typeof StoreManager.getStorePublic === 'function') {
              await StoreManager.getStorePublic(dId).catch(() => {});
            }
          }
        } catch (_) {}
      }

      const alreadyOwnedStores = StoreManager.findStoresByOwner({ email: cleanEmail, uid }).filter(s => s.id !== 'principal');
      if (alreadyOwnedStores.length > 0) {
        const primaryOwned = alreadyOwnedStores[0];
        sendJson(res, 409, {
          ok: false,
          code: 'EMAIL_ALREADY_HAS_STORE',
          storeId: primaryOwned.id,
          subdomain: primaryOwned.subdomain,
          storeName: primaryOwned.name,
          error: `El correo "${cleanEmail}" ya tiene una tienda vinculada ("${primaryOwned.name}" en ${primaryOwned.subdomain}.capfit.store). Solo se permite una tienda por correo electrónico. Iniciá sesión para administrarla.`
        });
        return true;
      }

      // 2. Verificar que el subdominio no pertenezca ya a otra tienda existente
      const existingStore = StoreManager.getStoreById(cleanSubCheck) ||
        (typeof StoreManager.getStorePublic === 'function' ? await StoreManager.getStorePublic(cleanSubCheck).catch(() => null) : null);
      if (existingStore) {
        sendJson(res, 409, { ok: false, error: `El subdominio "${cleanSubCheck}" ya está registrado por otra tienda.` });
        return true;
      }

      const newStore = StoreManager.createStore({
        subdomain,
        name: storeName,
        username: subdomain.toLowerCase().replace(/[^a-z0-9]/g, ''),
        ownerEmail: cleanEmail,
        ownerUid: uid,
        plan: 'free',
        tagline: tagline || `Tienda oficial de gorras de ${storeName}`
      });
      if (newStore && newStore.syncPromise) {
        await newStore.syncPromise;
      }

      const linked = StoreManager.linkStoreOwner({
        storeId: newStore.id,
        uid,
        email: cleanEmail,
        displayName: displayName || verifiedToken.name || storeName,
        role: 'store_owner'
      });
      if (linked && linked.syncPromise) {
        await linked.syncPromise;
      }

      const signedToken = AuthGuard.signSessionToken({
        uid,
        email: cleanEmail,
        role: 'store_owner',
        storeId: newStore.id,
        ownedStoreIds: [newStore.id]
      });

      sendJson(res, 201, {
        ok: true,
        role: 'store_owner',
        storeId: newStore.id,
        subdomain: newStore.subdomain,
        storeName: newStore.name,
        plan: newStore.plan,
        store: newStore,
        token: signedToken,
        message: `¡Tienda "${newStore.name}" creada exitosamente! Subdominio: ${newStore.subdomain}.capfit.store`
      });
    } catch (e) {
      sendJson(res, 400, { ok: false, error: e.message });
    }
    return true;
  }

  return false;
}

module.exports = {
  handleAuthRoutes
};
