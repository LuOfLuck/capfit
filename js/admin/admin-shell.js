// ── CAPFIT Admin Shell & Router (for standalone admin.html) ──

(() => {
  const BASE = window.__CAPFIT_BASE_PATH__ || '';

  function isAdminPortalDomain() {
    return true;
  }
  window.isAdminPortalDomain = isAdminPortalDomain;

  function buildStorefrontUrl(viewName = 'inicio') {
    const host = (window.location.hostname || '').toLowerCase();
    const adminState = window._CapfitAdmin ? window._CapfitAdmin.state : null;
    const rawSub = adminState ? adminState.currentSubdomain : '';
    const rawId = adminState ? adminState.currentStoreId : (window.Store && Store.getCurrentStoreId ? Store.getCurrentStoreId() : 'principal');

    const sub = (rawSub && rawSub !== 'capfit' && rawSub !== 'principal' && rawSub !== 'tienda1')
      ? rawSub
      : ((rawId && rawId !== 'principal' && rawId !== 'admin_portal' && rawId !== 'admin') ? rawId : 'principal');

    const cleanView = (viewName || 'inicio').trim().replace(/^#\/?|^[/\\]+/, '');
    const hashPart = cleanView && cleanView !== 'inicio' ? `#${cleanView}` : '';

    if (host.endsWith('capfit.store')) {
      const origin = (sub === 'principal' || sub === 'capfit')
        ? 'https://app.capfit.store'
        : `https://${sub}.capfit.store`;
      return `${origin}/${hashPart}`;
    }

    const params = new URLSearchParams();
    if (sub && sub !== 'principal' && sub !== 'capfit') {
      params.set('store', sub);
    }
    const query = params.toString();
    return `${BASE}/${query ? `?${query}` : ''}${hashPart}`;
  }

  window.navigateToView = function(viewName) {
    let cleanName = (viewName || '').trim().replace(/^#\/?|^[/\\]+/, '');
    if (!cleanName || cleanName === 'account' || cleanName === 'portal-duenos') {
      cleanName = 'admin';
    }
    if (cleanName === 'suscripciones' || cleanName === 'planes' || cleanName === 'pricing') {
      cleanName = 'suscripcion';
    }

    // Si el usuario intenta ir a una vista pública de tienda (ej. "Volver a la tienda" o "Vista Previa" de secciones), redirigir al storefront
    if (cleanName !== 'admin' && cleanName !== 'suscripcion') {
      window.location.href = buildStorefrontUrl(cleanName);
      return;
    }

    // El panel de suscripciones requiere sesión administrativa activa
    if (cleanName === 'suscripcion') {
      const isAuthAdmin = (window.AdminPanel && typeof window.AdminPanel.isLoggedIn === 'function')
        ? window.AdminPanel.isLoggedIn()
        : Boolean(sessionStorage.getItem('capfit_admin_auth_token') || sessionStorage.getItem('capfit_session'));
      if (!isAuthAdmin) {
        cleanName = 'admin';
      }
    }

    document.querySelectorAll('.app-view').forEach(v => v.classList.remove('active-view'));
    const target = document.getElementById(`view-${cleanName}`) || document.getElementById('view-admin');
    if (target) {
      target.classList.add('active-view');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }

    const expectedHash = cleanName === 'suscripcion' ? '#suscripcion' : '';
    if (window.location.hash !== expectedHash && (cleanName === 'suscripcion' || window.location.hash === '#suscripcion')) {
      try {
        history.replaceState(null, '', expectedHash || (window.location.pathname + window.location.search));
      } catch (_) {}
    }

    if (cleanName === 'suscripcion') {
      if (window.SuscripcionManager && typeof window.SuscripcionManager.render === 'function') {
        window.SuscripcionManager.render();
      }
    } else if (window.AdminPanel && typeof window.AdminPanel.init === 'function') {
      window.AdminPanel.init();
    }
  };

  window.handleAdminLink = function(e) {
    if (e && typeof e.preventDefault === 'function') e.preventDefault();
    window.navigateToView('admin');
  };

  function resolveInitialAdminView() {
    const hash = window.location.hash.replace('#', '').trim().toLowerCase();
    const rawPath = window.location.pathname.replace(/^\/+|\/+$/g, '').toLowerCase();

    if (hash === 'suscripcion' || hash === 'suscripciones' || hash === 'planes' || hash === 'pricing') {
      return 'suscripcion';
    }
    if (rawPath === 'suscripcion' || rawPath === 'suscripciones' || rawPath === 'planes') {
      return 'suscripcion';
    }
    return 'admin';
  }

  function handleAdminRoute() {
    document.body.classList.add('is-admin-domain');

    // En producción (*.capfit.store), forzar acceso al panel desde admin.capfit.store
    const host = (window.location.hostname || '').toLowerCase();
    const isCapfitDomain = host.endsWith('capfit.store');
    const isAdminDomain = host === 'admin.capfit.store' || host.startsWith('admin.') || host === 'account.capfit.store' || host.startsWith('account.');
    if (isCapfitDomain && !isAdminDomain) {
      window.location.href = `https://admin.capfit.store/${window.location.search}${window.location.hash}`;
      return;
    }

    window.navigateToView(resolveInitialAdminView());
  }

  document.addEventListener('DOMContentLoaded', () => {
    window.addEventListener('hashchange', handleAdminRoute);
    window.addEventListener('popstate', handleAdminRoute);

    if (window.Store && typeof window.Store.syncCurrentStore === 'function') {
      window.Store.syncCurrentStore().catch(() => {});
    }

    handleAdminRoute();
  });
})();
