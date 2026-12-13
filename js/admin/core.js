// ── CAPFIT Admin Core: Shared State, Session Helpers & Data Loaders ──

(() => {
  const KEYS = {
    SESSION: 'capfit_admin_auth_token',
    ROLE: 'capfit_admin_role',
    STORE_ID: 'capfit_admin_store_id',
    STORE_NAME: 'capfit_admin_store_name',
    SUBDOMAIN: 'capfit_admin_subdomain',
    USER_EMAIL: 'capfit_user_email',
    USER_NAME: 'capfit_user_name'
  };

  function sanitizeStoreId(s) {
    if (!s || typeof s !== 'string') return '';
    const clean = s.trim();
    if (clean.startsWith('ais-') || clean.includes('run.app') || clean.includes('localhost') || clean === 'admin_portal' || clean === 'admin' || clean === 'account') {
      return '';
    }
    return clean;
  }

  const storedStore =
    sanitizeStoreId(sessionStorage.getItem(KEYS.STORE_ID)) ||
    sanitizeStoreId(sessionStorage.getItem('capfit_store_id')) ||
    sanitizeStoreId(localStorage.getItem('capfit_active_store_id'));

  const state = {
    products: [],
    orders: [],
    activeTab: 'catalogo', // 'catalogo' | 'pedidos' | 'nuevo' | 'secciones' | 'configuracion' | 'suscripcion' | 'tiendas'
    activeSectionSubtab: 'home', // 'home' | 'about' | 'faq' | 'envios' | 'cambios' | 'contacto' | 'terminos' | 'privacidad'
    productSearch: '',
    productStockFilter: 'todos', // 'todos' | 'bajo' | 'agotado' | 'disponible'
    productTypeFilter: 'todos', // 'todos' | 'gorra' | 'anteojos' | 'gorro'
    orderSearch: '',
    orderPaymentFilter: 'todos',
    orderShippingFilter: 'todos',
    editingProduct: null,

    adminRole: sessionStorage.getItem(KEYS.ROLE) || sessionStorage.getItem('capfit_role') || 'store_owner',
    currentStoreId: storedStore || (window.Store && Store.getCurrentStoreId && sanitizeStoreId(Store.getCurrentStoreId()) ? sanitizeStoreId(Store.getCurrentStoreId()) : 'principal'),
    currentStoreName: sessionStorage.getItem(KEYS.STORE_NAME) || sessionStorage.getItem('capfit_store_name') || 'CAPFIT Store',
    currentSubdomain: sessionStorage.getItem(KEYS.SUBDOMAIN) || sessionStorage.getItem('capfit_store_subdomain') || 'tienda1',
    userEmail: sessionStorage.getItem(KEYS.USER_EMAIL) || '',
    userName: sessionStorage.getItem(KEYS.USER_NAME) || '',
    portalTab: 'login', // 'login' | 'register'
    aiQuota: null,
    mpPaymentConfig: null,
    allStores: [],
    loginMode: 'store' // 'store' | 'superadmin'
  };

  function getActiveAuthToken() {
    const t1 = sessionStorage.getItem(KEYS.SESSION);
    const t2 = sessionStorage.getItem('capfit_session');
    if (t1 && t1.startsWith('capfit_sess.')) return t1;
    if (t2 && t2.startsWith('capfit_sess.')) return t2;
    if (t1 && t1.includes('.')) return t1;
    if (t2 && t2.includes('.')) return t2;
    // Limpiar tokens planos antiguos no firmados
    if (t1 && !t1.includes('.')) sessionStorage.removeItem(KEYS.SESSION);
    if (t2 && !t2.includes('.')) sessionStorage.removeItem('capfit_session');
    return null;
  }

  function getAuthHeaders(extra = {}) {
    const headers = { ...extra };
    const token = getActiveAuthToken();
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }
    return headers;
  }

  function isLoggedIn() {
    return Boolean(getActiveAuthToken());
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function getStoreQuery() {
    return state.currentStoreId ? `?store=${encodeURIComponent(state.currentStoreId)}` : '';
  }

  function formatPrecio(n) {
    return '$' + Number(n || 0).toLocaleString('es-AR');
  }

  function formatDate(isoStr) {
    if (!isoStr) return '-';
    try {
      const d = new Date(isoStr);
      return d.toLocaleDateString('es-AR', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
      });
    } catch (e) {
      return isoStr;
    }
  }

  function persistSession({ token, role, storeId, storeName, subdomain, email, name }) {
    sessionStorage.setItem(KEYS.SESSION, token);
    sessionStorage.setItem('capfit_session', token);
    sessionStorage.setItem(KEYS.ROLE, role);
    sessionStorage.setItem(KEYS.STORE_ID, storeId);
    sessionStorage.setItem(KEYS.STORE_NAME, storeName);
    sessionStorage.setItem(KEYS.SUBDOMAIN, subdomain);
    if (email !== undefined) sessionStorage.setItem(KEYS.USER_EMAIL, email);
    if (name !== undefined) sessionStorage.setItem(KEYS.USER_NAME, name);
    localStorage.setItem('capfit_active_store_id', storeId);
  }

  // ── Data Fetching ──
  async function loadProducts() {
    try {
      const res = await fetch(`/api/products${getStoreQuery()}`, {
        headers: getAuthHeaders()
      });
      if (res.ok) {
        state.products = await res.json();
      }
    } catch (e) {
      console.error('[Admin] Error cargando productos:', e);
    }
  }

  async function loadOrders() {
    try {
      const res = await fetch(`/api/orders${getStoreQuery()}`, {
        headers: getAuthHeaders()
      });
      if (res.ok) {
        state.orders = await res.json();
      }
    } catch (e) {
      console.error('[Admin] Error cargando pedidos:', e);
    }
  }

  async function loadStoreQuota() {
    try {
      const res = await fetch(`/api/store/current${getStoreQuery()}`, {
        headers: getAuthHeaders()
      });
      if (res.ok) {
        const data = await res.json();
        if (data.ok && data.store) {
          // Proteger contra sobreescritura accidental con 'principal' si estamos gestionando otra tienda
          const returnedId = (data.store.id || '').toLowerCase();
          const returnedSub = (data.store.subdomain || '').toLowerCase();
          const requestedId = (state.currentStoreId || '').toLowerCase();
          if (requestedId && requestedId !== 'principal' && returnedId === 'principal' && returnedSub !== requestedId) {
            return;
          }
          state.aiQuota = data.aiQuota;
          state.currentStoreName = data.store.name || state.currentStoreName;
          state.currentSubdomain = data.store.subdomain || state.currentStoreId;
          sessionStorage.setItem(KEYS.STORE_NAME, state.currentStoreName);
          sessionStorage.setItem(KEYS.SUBDOMAIN, state.currentSubdomain);
          sessionStorage.setItem('capfit_store_name', state.currentStoreName);
          sessionStorage.setItem('capfit_store_subdomain', state.currentSubdomain);
          if (window.Store && Store.updateHeaderLogo) {
            Store.updateHeaderLogo(data.store);
          }
        }
      }
    } catch (e) {
      console.warn('[Admin] Error cargando cuota:', e);
    }
  }

  async function loadAllStores() {
    if (state.adminRole !== 'superadmin') return;
    try {
      const res = await fetch('/api/admin/stores', {
        headers: getAuthHeaders()
      });
      if (res.ok) {
        state.allStores = await res.json();
      }
    } catch (e) {
      console.error('[Admin] Error cargando lista SaaS de tiendas:', e);
    }
  }

  async function loadStoreMpConfig() {
    if (!isLoggedIn()) return;
    try {
      const res = await fetch(`/api/mp/credentials/status${getStoreQuery()}`, {
        headers: getAuthHeaders()
      });
      if (res.ok) {
        const data = await res.json();
        if (data && data.ok) {
          state.mpPaymentConfig = data;
        }
      }
    } catch (e) {
      console.warn('[Admin] Error cargando estado Mercado Pago de tienda:', e);
    }
  }

  async function refreshData() {
    await Promise.all([loadProducts(), loadOrders(), loadStoreQuota(), loadStoreMpConfig(), loadAllStores()]);
    if (window._CapfitAdmin.renderDashboard) {
      window._CapfitAdmin.renderDashboard();
    }
  }

  function getMetrics() {
    const totalVentas = state.orders
      .filter(o => o.paymentStatus === 'Aprobado')
      .reduce((sum, o) => sum + (Number(o.total) || 0), 0);

    const totalOrders = state.orders.length;
    const pendingShipping = state.orders.filter(o => o.shippingStatus === 'Por preparar').length;
    const totalProducts = state.products.length;
    const lowStockCount = state.products.filter(p => (p.stock !== undefined && p.stock <= 5)).length;

    return {
      totalVentas,
      totalOrders,
      pendingShipping,
      totalProducts,
      lowStockCount
    };
  }

  function switchActiveStore(storeId) {
    const clean = sanitizeStoreId(storeId) || 'principal';
    state.currentStoreId = clean;
    sessionStorage.setItem(KEYS.STORE_ID, clean);
    sessionStorage.setItem('capfit_store_id', clean);
    localStorage.setItem('capfit_active_store_id', clean);

    const found = state.allStores.find(s => s.id === clean);
    if (found) {
      state.currentStoreName = found.name || clean;
      state.currentSubdomain = found.subdomain || clean;
      sessionStorage.setItem(KEYS.STORE_NAME, state.currentStoreName);
      sessionStorage.setItem(KEYS.SUBDOMAIN, state.currentSubdomain);
      if (window.Store && Store.updateHeaderLogo) {
        Store.updateHeaderLogo(found);
      }
    }

    refreshData();
  }

  window._CapfitAdmin = {
    KEYS,
    state,
    sanitizeStoreId,
    getActiveAuthToken,
    getAuthHeaders,
    isLoggedIn,
    escapeHtml,
    getStoreQuery,
    formatPrecio,
    formatDate,
    persistSession,
    loadProducts,
    loadOrders,
    loadStoreQuota,
    loadAllStores,
    loadStoreMpConfig,
    refreshData,
    getMetrics,
    switchActiveStore
  };
})();
