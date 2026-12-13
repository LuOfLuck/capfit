/**
 * CAPFIT - Firebase Authentication & Store Owner Identity Service
 * Connects directly to Firebase Auth SDK (Google & Email/Password)
 * Separates Store Owners (Admins) from regular shoppers (Customers).
 */

(function() {
  const FIREBASE_CONFIG = {
    apiKey: "AIzaSyAFz9zUuRPgy4n-tYP-3BxwmXldMBMUmhA",
    authDomain: "capfit-6689b.firebaseapp.com",
    projectId: "capfit-6689b",
    storageBucket: "capfit-6689b.firebasestorage.app",
    messagingSenderId: "278406793068",
    appId: "1:278406793068:web:da02f07bf8b13afdeb1549",
    measurementId: "G-RJFGW1349J"
  };

  const REST_SESSION_KEY = 'capfit_fb_rest_session';

  let authInstance = null;
  let authMode = null; // 'compat' | 'modular'
  let modularAuthMod = null;
  let currentFirebaseUser = null;
  let authInitialized = false;
  let initPromise = null;
  let lastInitError = null;
  const authStateListeners = [];

  function notifyAuthListeners(user) {
    authStateListeners.forEach(cb => {
      try { cb(user); } catch (e) { console.error('Auth listener error:', e); }
    });
  }

  // Construye un objeto compatible con FirebaseUser a partir de una sesión de Firebase Auth REST
  function createRestFirebaseUser(sessionData) {
    if (!sessionData || !sessionData.uid || !sessionData.idToken) return null;
    const state = {
      uid: sessionData.uid,
      email: sessionData.email || '',
      displayName: sessionData.displayName || '',
      photoURL: sessionData.photoURL || '',
      idToken: sessionData.idToken,
      refreshToken: sessionData.refreshToken || '',
      expiresAt: sessionData.expiresAt || (Date.now() + 50 * 60 * 1000)
    };

    const persistState = () => {
      try {
        sessionStorage.setItem(REST_SESSION_KEY, JSON.stringify(state));
      } catch (_) {}
    };
    persistState();

    const userObj = {
      _isRestSession: true,
      get uid() { return state.uid; },
      get email() { return state.email; },
      get displayName() { return state.displayName; },
      get photoURL() { return state.photoURL; },
      async getIdToken(forceRefresh = false) {
        const needsRefresh = forceRefresh || (Date.now() > state.expiresAt - 60 * 1000);
        if (needsRefresh && state.refreshToken) {
          try {
            const res = await fetch('/api/auth/firebase-rest', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ action: 'refreshToken', refreshToken: state.refreshToken })
            });
            const data = await res.json();
            if (res.ok && data.ok && data.idToken) {
              state.idToken = data.idToken;
              if (data.refreshToken) state.refreshToken = data.refreshToken;
              state.expiresAt = Date.now() + Number(data.expiresIn || 3600) * 1000;
              persistState();
            }
          } catch (_) {}
        }
        return state.idToken;
      },
      async updateProfile(profile = {}) {
        const token = await userObj.getIdToken(false);
        const res = await fetch('/api/auth/firebase-rest', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'updateProfile',
            idToken: token,
            displayName: profile.displayName,
            photoURL: profile.photoURL
          })
        });
        const data = await res.json();
        if (res.ok && data.ok) {
          if (profile.displayName !== undefined) state.displayName = profile.displayName;
          if (profile.photoURL !== undefined) state.photoURL = profile.photoURL;
          if (data.idToken) state.idToken = data.idToken;
          if (data.refreshToken) state.refreshToken = data.refreshToken;
          persistState();
        }
      }
    };
    return userObj;
  }

  function restoreRestSessionIfPresent() {
    try {
      const raw = sessionStorage.getItem(REST_SESSION_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      return createRestFirebaseUser(parsed);
    } catch (_) {
      return null;
    }
  }

  async function callFirebaseRestBridge(action, payload = {}) {
    const res = await fetch('/api/auth/firebase-rest', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, ...payload })
    });
    const data = await res.json();
    if (!res.ok || !data.ok) {
      const err = new Error(data.error || 'Error en autenticación con Firebase.');
      err.code = data.code || 'auth/internal-error';
      throw err;
    }
    return data;
  }

  function isClientNetworkOrEnvBlock(err) {
    if (!err) return false;
    const code = String(err.code || '');
    const msg = String(err.message || '');
    return (
      code === 'auth/network-request-failed' ||
      code === 'auth/internal-error' ||
      code === 'auth/operation-not-supported-in-this-environment' ||
      /Failed to fetch|NetworkError|ERR_TUNNEL|CSP|Content Security Policy/i.test(msg)
    );
  }

  // Subdominio del portal administrativo / panel de control
  function isAdminPortalDomain() {
    const host = (window.location.hostname || '').toLowerCase();
    const search = window.location.search || '';
    const hash = window.location.hash || '';
    const path = window.location.pathname || '';

    return (
      host === 'admin.capfit.store' ||
      host.startsWith('admin.') ||
      host === 'account.capfit.store' ||
      host.startsWith('account.') ||
      search.includes('admin=true') ||
      search.includes('subdomain=admin') ||
      search.includes('account=true') ||
      search.includes('subdomain=account') ||
      hash === '#admin' ||
      hash === '#account' ||
      hash === '#portal-duenos' ||
      path === '/admin' ||
      path === '/account'
    );
  }

  function isAccountPortalDomain() {
    return isAdminPortalDomain();
  }

  function loadClassicScript(src, timeoutMs = 8000) {
    return new Promise((resolve, reject) => {
      const existing = document.querySelector(`script[data-capfit-src="${src}"]`);
      if (existing && existing.dataset.loaded === 'true') {
        resolve();
        return;
      }
      const script = document.createElement('script');
      script.src = src;
      script.async = true;
      script.dataset.capfitSrc = src;

      // Heredar nonce CSP si el proxy de preview lo inyectó en otros scripts del documento
      const nonceEl = document.querySelector('script[nonce]');
      if (nonceEl && (nonceEl.nonce || nonceEl.getAttribute('nonce'))) {
        script.nonce = nonceEl.nonce || nonceEl.getAttribute('nonce');
      }

      let settled = false;
      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          script.remove();
          reject(new Error(`Timeout cargando ${src}`));
        }
      }, timeoutMs);

      script.onload = () => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          script.dataset.loaded = 'true';
          resolve();
        }
      };
      script.onerror = () => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          script.remove();
          reject(new Error(`No se pudo cargar ${src}`));
        }
      };
      document.head.appendChild(script);
    });
  }

  async function configureCompatAuthInstance() {
    if (!window.firebase || typeof window.firebase.auth !== 'function') {
      throw new Error('window.firebase.auth no disponible');
    }

    const app = (window.firebase.apps && window.firebase.apps.length)
      ? window.firebase.apps[0]
      : window.firebase.initializeApp(FIREBASE_CONFIG);
    const auth = app.auth();

    // En iframes donde localStorage/indexedDB está bloqueado, degradar a SESSION o NONE sin fallar
    try {
      await auth.setPersistence(window.firebase.auth.Auth.Persistence.LOCAL);
    } catch (_) {
      try {
        await auth.setPersistence(window.firebase.auth.Auth.Persistence.SESSION);
      } catch (__) {
        try {
          await auth.setPersistence(window.firebase.auth.Auth.Persistence.NONE);
        } catch (___) {}
      }
    }

    authMode = 'compat';
    authInstance = auth;

    authInstance.onAuthStateChanged((user) => {
      if (user) {
        try { sessionStorage.removeItem(REST_SESSION_KEY); } catch (_) {}
        currentFirebaseUser = user;
        notifyAuthListeners(user);
      } else if (currentFirebaseUser && currentFirebaseUser._isRestSession) {
        // Mantener la sesión REST activa si el SDK cliente no tiene sesión local
        notifyAuthListeners(currentFirebaseUser);
      } else {
        currentFirebaseUser = null;
        notifyAuthListeners(null);
      }
    });

    return authInstance;
  }

  async function initCompatAuth(baseUrl) {
    if (!window.firebase || !window.firebase.apps) {
      await loadClassicScript(`${baseUrl}/firebase-app-compat.js`);
    }
    if (!window.firebase || typeof window.firebase.auth !== 'function') {
      await loadClassicScript(`${baseUrl}/firebase-auth-compat.js`);
    }
    return configureCompatAuthInstance();
  }

  async function initModularAuth() {
    const appMod = await import('https://www.gstatic.com/firebasejs/10.13.0/firebase-app.js');
    const authMod = await import('https://www.gstatic.com/firebasejs/10.13.0/firebase-auth.js');

    const apps = appMod.getApps();
    const app = apps.length ? apps[0] : appMod.initializeApp(FIREBASE_CONFIG);

    let auth;
    try {
      const persistences = [
        authMod.indexedDBLocalPersistence,
        authMod.browserLocalPersistence,
        authMod.browserSessionPersistence,
        authMod.inMemoryPersistence
      ].filter(Boolean);

      if (typeof authMod.initializeAuth === 'function' && persistences.length > 0) {
        auth = authMod.initializeAuth(app, {
          persistence: persistences,
          popupRedirectResolver: authMod.browserPopupRedirectResolver
        });
      } else {
        auth = authMod.getAuth(app);
      }
    } catch (_) {
      auth = authMod.getAuth(app);
    }

    modularAuthMod = authMod;
    authMode = 'modular';
    authInstance = auth;

    authMod.onAuthStateChanged(authInstance, (user) => {
      if (user) {
        try { sessionStorage.removeItem(REST_SESSION_KEY); } catch (_) {}
        currentFirebaseUser = user;
        notifyAuthListeners(user);
      } else if (currentFirebaseUser && currentFirebaseUser._isRestSession) {
        notifyAuthListeners(currentFirebaseUser);
      } else {
        currentFirebaseUser = null;
        notifyAuthListeners(null);
      }
    });

    return authInstance;
  }

  // Inicializar SDK de Firebase Auth priorizando el bundle local ya cargado en index.html
  async function initAuth() {
    const restoredRestUser = restoreRestSessionIfPresent();
    if (restoredRestUser && !currentFirebaseUser) {
      currentFirebaseUser = restoredRestUser;
    }

    if (authInitialized && authInstance) return authInstance;
    if (initPromise) return initPromise;

    initPromise = (async () => {
      const errors = [];

      // 0. Prioridad máxima: SDK compat ya cargado estáticamente desde index.html (js/vendor/firebase-*-compat.js)
      if (window.firebase && typeof window.firebase.auth === 'function') {
        try {
          const auth = await configureCompatAuthInstance();
          authInitialized = true;
          lastInitError = null;
          return auth;
        } catch (err) {
          errors.push(`Preloaded Compat: ${err && err.message ? err.message : err}`);
        }
      }

      // 1. Ruta relativa local js/vendor (funciona bajo proxies con subruta y Vercel static)
      try {
        const auth = await initCompatAuth('js/vendor');
        authInitialized = true;
        lastInitError = null;
        return auth;
      } catch (err) {
        errors.push(`Local js/vendor: ${err && err.message ? err.message : err}`);
      }

      // 2. Fallback CDN compat (gstatic)
      try {
        const auth = await initCompatAuth('https://www.gstatic.com/firebasejs/10.13.0');
        authInitialized = true;
        lastInitError = null;
        return auth;
      } catch (err) {
        errors.push(`Compat CDN: ${err && err.message ? err.message : err}`);
      }

      // 3. Fallback ESM modular CDN (gstatic)
      try {
        const auth = await initModularAuth();
        authInitialized = true;
        lastInitError = null;
        return auth;
      } catch (err) {
        errors.push(`ESM CDN: ${err && err.message ? err.message : err}`);
      }

      lastInitError = errors.join(' | ');
      console.warn('Nota: Carga de Firebase Auth SDK:', lastInitError);
      authInitialized = false;
      authInstance = null;
      initPromise = null;
      if (currentFirebaseUser) {
        notifyAuthListeners(currentFirebaseUser);
      }
      return null;
    })();

    return initPromise;
  }

  function buildInitError() {
    const detail = lastInitError ? ` (${lastInitError})` : '';
    return new Error(`No se pudo inicializar Firebase Auth SDK${detail}`);
  }

  // Iniciar sesión con Google (Popup)
  async function signInWithGoogle() {
    const auth = await initAuth();
    if (!auth) throw buildInitError();

    try {
      let result;
      if (authMode === 'modular' && modularAuthMod) {
        const provider = new modularAuthMod.GoogleAuthProvider();
        provider.setCustomParameters({ prompt: 'select_account' });
        result = await modularAuthMod.signInWithPopup(auth, provider);
      } else {
        const provider = new window.firebase.auth.GoogleAuthProvider();
        provider.setCustomParameters({ prompt: 'select_account' });
        result = await auth.signInWithPopup(provider);
      }
      try { sessionStorage.removeItem(REST_SESSION_KEY); } catch (_) {}
      currentFirebaseUser = result.user;
      return result.user;
    } catch (err) {
      console.error('Error Google Sign-In:', err);
      const currentHost = window.location.hostname || window.location.host || 'desconocido';
      if (err.code === 'auth/unauthorized-domain') {
        throw new Error(`El dominio de esta vista previa ("${currentHost}") no está autorizado en Firebase Auth. Agregá exactamente "${currentHost}" en Firebase Console → Authentication → Settings → Authorized domains, o iniciá sesión abajo con tu Email y Contraseña.`);
      }
      if (err.code === 'auth/popup-blocked') {
        throw new Error('El navegador bloqueó la ventana emergente de Google. Abrí la vista previa en una pestaña nueva (ícono ↗) o iniciá sesión con tu Email y Contraseña.');
      }
      if (err.code === 'auth/popup-closed-by-user') {
        throw new Error(`La ventana de Google se cerró antes de completar el acceso (dominio actual del visor: "${currentHost}"). Si la ventana mostró "The requested action is invalid", agregá "${currentHost}" en Firebase Console → Authorized domains, o iniciá sesión con Email y Contraseña.`);
      }
      if (isClientNetworkOrEnvBlock(err)) {
        throw new Error(`El visor embebido de Antigravity ("${currentHost}") bloquea conexiones directas/popups hacia Google OAuth. Abrí la vista previa en una pestaña nueva (ícono ↗) o iniciá sesión directamente con tu Email y Contraseña.`);
      }
      throw err;
    }
  }

  // Iniciar sesión con Email y Contraseña (con puente automático por backend si el iframe bloquea googleapis)
  async function signInWithEmail(email, password) {
    const cleanEmail = String(email || '').trim();
    const cleanPass = String(password || '').trim();
    const auth = await initAuth();

    if (auth) {
      try {
        let result;
        if (authMode === 'modular' && modularAuthMod) {
          result = await modularAuthMod.signInWithEmailAndPassword(auth, cleanEmail, cleanPass);
        } else {
          result = await auth.signInWithEmailAndPassword(cleanEmail, cleanPass);
        }
        try { sessionStorage.removeItem(REST_SESSION_KEY); } catch (_) {}
        currentFirebaseUser = result.user;
        return result.user;
      } catch (err) {
        if (!isClientNetworkOrEnvBlock(err)) {
          console.error('Error Email Sign-In:', err);
          if (err.code === 'auth/user-not-found' || err.code === 'auth/wrong-password' || err.code === 'auth/invalid-credential') {
            throw new Error('Email o contraseña incorrectos.');
          }
          if (err.code === 'auth/invalid-email') {
            throw new Error('El formato del correo electrónico no es válido.');
          }
          if (err.code === 'auth/operation-not-allowed') {
            throw new Error('El proveedor Email/Contraseña requiere activación en Firebase Console.');
          }
          throw err;
        }
      }
    }

    // Puente oficial por servidor hacia Firebase Auth REST API
    const restData = await callFirebaseRestBridge('signInWithPassword', {
      email: cleanEmail,
      password: cleanPass
    });
    const restUser = createRestFirebaseUser({
      uid: restData.uid,
      email: restData.email,
      displayName: restData.displayName,
      photoURL: restData.photoURL,
      idToken: restData.idToken,
      refreshToken: restData.refreshToken,
      expiresAt: Date.now() + Number(restData.expiresIn || 3600) * 1000
    });
    currentFirebaseUser = restUser;
    notifyAuthListeners(restUser);
    return restUser;
  }

  // Registro de nuevo Dueño / Comprador con Email y Contraseña (con puente automático por backend)
  async function registerWithEmail(email, password) {
    const cleanEmail = String(email || '').trim();
    const cleanPass = String(password || '').trim();
    const auth = await initAuth();

    if (auth) {
      try {
        let result;
        if (authMode === 'modular' && modularAuthMod) {
          result = await modularAuthMod.createUserWithEmailAndPassword(auth, cleanEmail, cleanPass);
        } else {
          result = await auth.createUserWithEmailAndPassword(cleanEmail, cleanPass);
        }
        try { sessionStorage.removeItem(REST_SESSION_KEY); } catch (_) {}
        currentFirebaseUser = result.user;
        return result.user;
      } catch (err) {
        if (!isClientNetworkOrEnvBlock(err)) {
          console.error('Error Email Register:', err);
          if (err.code === 'auth/email-already-in-use') {
            throw new Error('Este correo ya se encuentra registrado. Iniciá sesión o probá con otro correo.');
          }
          if (err.code === 'auth/weak-password') {
            throw new Error('La contraseña debe tener al menos 6 caracteres.');
          }
          if (err.code === 'auth/operation-not-allowed') {
            throw new Error('El proveedor Email/Contraseña requiere activación en Firebase Console.');
          }
          throw err;
        }
      }
    }

    const restData = await callFirebaseRestBridge('signUp', {
      email: cleanEmail,
      password: cleanPass
    });
    const restUser = createRestFirebaseUser({
      uid: restData.uid,
      email: restData.email,
      displayName: restData.displayName,
      photoURL: restData.photoURL,
      idToken: restData.idToken,
      refreshToken: restData.refreshToken,
      expiresAt: Date.now() + Number(restData.expiresIn || 3600) * 1000
    });
    currentFirebaseUser = restUser;
    notifyAuthListeners(restUser);
    return restUser;
  }

  // Actualizar perfil del usuario (compatible con modo modular, compat y sesión REST)
  async function updateUserProfile(user, profile) {
    const targetUser = user || currentFirebaseUser;
    if (!targetUser || !profile) return;
    try {
      if (authMode === 'modular' && modularAuthMod && !targetUser._isRestSession && typeof modularAuthMod.updateProfile === 'function') {
        await modularAuthMod.updateProfile(targetUser, profile);
        return;
      }
      if (typeof targetUser.updateProfile === 'function') {
        await targetUser.updateProfile(profile);
        return;
      }
    } catch (err) {
      if (!isClientNetworkOrEnvBlock(err)) throw err;
    }

    if (typeof targetUser.getIdToken === 'function') {
      const idToken = await targetUser.getIdToken(false);
      await callFirebaseRestBridge('updateProfile', {
        idToken,
        displayName: profile.displayName,
        photoURL: profile.photoURL
      });
    }
  }

  // Cerrar sesión
  async function signOutUser() {
    try { sessionStorage.removeItem(REST_SESSION_KEY); } catch (_) {}
    const auth = await initAuth();
    if (auth) {
      try {
        if (authMode === 'modular' && modularAuthMod) {
          await modularAuthMod.signOut(auth);
        } else if (typeof auth.signOut === 'function') {
          await auth.signOut();
        }
      } catch (_) {}
    }
    currentFirebaseUser = null;
    notifyAuthListeners(null);
    sessionStorage.removeItem('capfit_session');
    sessionStorage.removeItem('capfit_role');
    sessionStorage.removeItem('capfit_store_id');
    sessionStorage.removeItem('capfit_store_subdomain');
    sessionStorage.removeItem('capfit_store_name');
    sessionStorage.removeItem('capfit_user_email');
    sessionStorage.removeItem('capfit_user_name');
    sessionStorage.removeItem('capfit_admin_auth_token');
    sessionStorage.removeItem('capfit_admin_role');
    sessionStorage.removeItem('capfit_admin_store_id');
    sessionStorage.removeItem('capfit_admin_store_name');
    sessionStorage.removeItem('capfit_admin_subdomain');
    localStorage.removeItem('capfit_active_store_id');
    if (window.CapfitCustomer && typeof window.CapfitCustomer.clearSession === 'function') {
      try { window.CapfitCustomer.clearSession(); } catch (_) {}
    }
  }

  // Restablecer contraseña (con puente automático por backend)
  async function resetPassword(email) {
    const cleanEmail = String(email || '').trim();
    const auth = await initAuth();
    if (auth) {
      try {
        if (authMode === 'modular' && modularAuthMod) {
          await modularAuthMod.sendPasswordResetEmail(auth, cleanEmail);
        } else {
          await auth.sendPasswordResetEmail(cleanEmail);
        }
        return;
      } catch (err) {
        if (!isClientNetworkOrEnvBlock(err)) throw err;
      }
    }
    await callFirebaseRestBridge('sendPasswordResetEmail', { email: cleanEmail });
  }

  // Verificar credenciales de Firebase Auth contra el backend de CAPFIT enviando el ID Token firmado (RS256)
  async function verifySessionWithBackend(firebaseUser, targetStoreId = null) {
    if (!firebaseUser) throw new Error('Usuario no autenticado en Firebase.');

    // 1. Obtener el ID Token criptográfico firmado por Google/Firebase
    const idToken = await firebaseUser.getIdToken(true);

    // 2. Sanitizar storeId objetivo para evitar IDs de desarrollo o prefijos ais-
    const cleanTargetStore = (targetStoreId && typeof targetStoreId === 'string' && !targetStoreId.startsWith('ais-') && targetStoreId !== 'admin_portal' && targetStoreId !== 'admin' && targetStoreId !== 'account')
      ? targetStoreId.trim()
      : ((window.Store && Store.getCurrentStoreId && !Store.getCurrentStoreId().startsWith('ais-') && Store.getCurrentStoreId() !== 'admin_portal' && Store.getCurrentStoreId() !== 'admin') ? Store.getCurrentStoreId() : null);

    const res = await fetch('/api/admin/auth/firebase-verify', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${idToken}`
      },
      body: JSON.stringify({
        idToken,
        uid: firebaseUser.uid,
        email: firebaseUser.email,
        displayName: firebaseUser.displayName || '',
        photoURL: firebaseUser.photoURL || '',
        targetStoreId: cleanTargetStore
      })
    });

    const data = await res.json();
    if (data.ok) {
      // Guardar sesión autorizada de administrador firmada con HMAC para la tienda validada
      sessionStorage.setItem('capfit_session', data.token);
      sessionStorage.setItem('capfit_admin_auth_token', data.token);
      sessionStorage.setItem('capfit_role', data.role);
      sessionStorage.setItem('capfit_admin_role', data.role);
      sessionStorage.setItem('capfit_store_id', data.storeId);
      sessionStorage.setItem('capfit_admin_store_id', data.storeId);
      sessionStorage.setItem('capfit_store_subdomain', data.subdomain || '');
      sessionStorage.setItem('capfit_admin_subdomain', data.subdomain || '');
      sessionStorage.setItem('capfit_store_name', data.storeName || '');
      sessionStorage.setItem('capfit_admin_store_name', data.storeName || '');
      sessionStorage.setItem('capfit_user_email', firebaseUser.email);
      sessionStorage.setItem('capfit_user_name', data.user?.displayName || firebaseUser.displayName || '');

      localStorage.setItem('capfit_active_store_id', data.storeId);
      return { verified: true, ...data };
    }

    // Usuario autenticado pero sin tienda asociada
    if (data.code === 'NO_STORE_REGISTERED') {
      return { verified: false, needRegisterStore: true, user: data.user || firebaseUser };
    }

    throw new Error(data.error || 'No se pudo verificar la sesión de administrador.');
  }

  // Registrar nueva tienda asociada al usuario de Firebase Auth
  async function registerStoreForOwner({ storeName, subdomain, plan, tagline, firebaseUser }) {
    const user = firebaseUser || currentFirebaseUser;
    if (!user) throw new Error('Debes autenticarte primero para registrar tu tienda.');

    const idToken = await user.getIdToken(true);

    const res = await fetch('/api/admin/auth/firebase-register', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${idToken}`
      },
      body: JSON.stringify({
        idToken,
        uid: user.uid,
        email: user.email,
        displayName: user.displayName || storeName,
        storeName,
        subdomain,
        plan: plan || 'free',
        tagline: tagline || `Tienda oficial ${storeName}`
      })
    });

    const data = await res.json();
    if (!data.ok) {
      const err = new Error(data.error || 'No se pudo crear la tienda.');
      if (data.code) err.code = data.code;
      if (data.storeId) err.storeId = data.storeId;
      if (data.subdomain) err.subdomain = data.subdomain;
      if (data.storeName) err.storeName = data.storeName;
      throw err;
    }

    // Guardar sesión autorizada firmada por el servidor
    sessionStorage.setItem('capfit_session', data.token);
    sessionStorage.setItem('capfit_admin_auth_token', data.token);
    sessionStorage.setItem('capfit_role', 'store_owner');
    sessionStorage.setItem('capfit_admin_role', 'store_owner');
    sessionStorage.setItem('capfit_store_id', data.storeId);
    sessionStorage.setItem('capfit_admin_store_id', data.storeId);
    sessionStorage.setItem('capfit_store_subdomain', data.subdomain);
    sessionStorage.setItem('capfit_admin_subdomain', data.subdomain);
    sessionStorage.setItem('capfit_store_name', data.storeName);
    sessionStorage.setItem('capfit_admin_store_name', data.storeName);
    sessionStorage.setItem('capfit_user_email', user.email);
    sessionStorage.setItem('capfit_user_name', user.displayName || data.storeName);
    localStorage.setItem('capfit_active_store_id', data.storeId);

    return data;
  }

  // Verificar si hay sesión de Backoffice activa con token firmado válido (formato HMAC o JWT con '.')
  function isBackofficeAuthenticated() {
    const token = sessionStorage.getItem('capfit_session');
    const role = sessionStorage.getItem('capfit_role');
    if (token && !token.includes('.')) {
      // Limpiar tokens planos heredados sin firma criptográfica
      sessionStorage.removeItem('capfit_session');
      return false;
    }
    return Boolean(token && token.includes('.') && (role === 'store_owner' || role === 'superadmin'));
  }

  function getStoredAdminSession() {
    const token = sessionStorage.getItem('capfit_session');
    if (token && !token.includes('.')) {
      sessionStorage.removeItem('capfit_session');
    }
    return {
      token: sessionStorage.getItem('capfit_session'),
      role: sessionStorage.getItem('capfit_role'),
      storeId: sessionStorage.getItem('capfit_store_id'),
      subdomain: sessionStorage.getItem('capfit_store_subdomain'),
      storeName: sessionStorage.getItem('capfit_store_name'),
      email: sessionStorage.getItem('capfit_user_email'),
      name: sessionStorage.getItem('capfit_user_name')
    };
  }

  async function getAuthHeaders(extraHeaders = {}) {
    const headers = { ...extraHeaders };
    const sessionToken = sessionStorage.getItem('capfit_session');
    if (sessionToken && sessionToken.includes('.')) {
      headers['Authorization'] = `Bearer ${sessionToken}`;
      return headers;
    }
    if (currentFirebaseUser && typeof currentFirebaseUser.getIdToken === 'function') {
      try {
        const idToken = await currentFirebaseUser.getIdToken();
        if (idToken) headers['Authorization'] = `Bearer ${idToken}`;
      } catch (_) {}
    }
    return headers;
  }

  // Exponer API global
  window.CapfitAuth = {
    init: initAuth,
    isAdminPortalDomain,
    isAccountPortalDomain,
    signInWithGoogle,
    signInWithEmail,
    registerWithEmail,
    updateUserProfile,
    resetPassword,
    signOutUser,
    verifySessionWithBackend,
    registerStoreForOwner,
    isBackofficeAuthenticated,
    getStoredAdminSession,
    getAuthHeaders,
    getCurrentUser: () => currentFirebaseUser,
    onAuthStateChanged: (cb) => {
      authStateListeners.push(cb);
      if (currentFirebaseUser) cb(currentFirebaseUser);
    }
  };

  // Autoejecutar inicialización silenciosa
  initAuth().catch(() => {});
})();
