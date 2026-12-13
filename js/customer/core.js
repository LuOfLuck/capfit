/**
 * CAPFIT ID — Core State, Session Sync, Header Auth UI & Quick Selfies Bar
 */

(() => {
  'use strict';

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function formatPrice(num) {
    return new Intl.NumberFormat('es-AR', {
      style: 'currency',
      currency: 'ARS',
      maximumFractionDigits: 0
    }).format(num || 0);
  }

  function formatDate(isoStr) {
    if (!isoStr) return '';
    try {
      const d = new Date(isoStr);
      return d.toLocaleDateString('es-AR', { day: '2-digit', month: 'short', year: 'numeric' });
    } catch (_) {
      return isoStr;
    }
  }

  function calculateCapSize(cm) {
    const val = Number(cm);
    if (!val || isNaN(val)) return '';
    if (val < 55) return 'S (53-55 cm)';
    if (val <= 57.5) return 'M (56-57 cm)';
    if (val <= 59.5) return 'L (58-59 cm)';
    return 'XL (60-62 cm)';
  }

  // Estado reactivo compartido entre módulos de js/customer/
  const state = {
    currentUser: null,
    userProfile: null,
    storeCustomer: null,
    ownedStores: [],
    isOwnerOfCurrentStore: false,
    activeTab: 'fitProfile', // 'fitProfile' | 'selfies' | 'addresses' | 'orders' | 'wishlist'
    authMode: 'login',
    isSyncing: false
  };

  function getCurrentStoreId() {
    if (window.Store && typeof window.Store.getCurrentStoreId === 'function') {
      const id = window.Store.getCurrentStoreId();
      if (id && !id.startsWith('ais-')) return id;
    }
    return 'principal';
  }

  async function getCustomerAuthHeaders(extra = {}) {
    const headers = { ...extra };
    if (state.currentUser && typeof state.currentUser.getIdToken === 'function') {
      try {
        const idToken = await state.currentUser.getIdToken();
        if (idToken) headers['Authorization'] = `Bearer ${idToken}`;
      } catch (_) {}
    }
    return headers;
  }

  /**
   * Sincroniza la sesión con el backend /api/customer/sync-session
   */
  async function syncCustomerSession(firebaseUser) {
    if (!firebaseUser || !firebaseUser.uid) {
      state.currentUser = null;
      state.userProfile = null;
      state.storeCustomer = null;
      state.ownedStores = [];
      state.isOwnerOfCurrentStore = false;
      updateHeaderAuthUI();
      updateTryOnQuickSelfies();
      return null;
    }

    state.currentUser = firebaseUser;
    state.isSyncing = true;

    try {
      const currentStoreId = getCurrentStoreId();
      const idToken = typeof firebaseUser.getIdToken === 'function' ? await firebaseUser.getIdToken() : '';
      const res = await fetch('/api/customer/sync-session', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Store-Id': currentStoreId,
          ...(idToken ? { 'Authorization': `Bearer ${idToken}` } : {})
        },
        body: JSON.stringify({
          idToken,
          uid: firebaseUser.uid,
          email: firebaseUser.email,
          displayName: firebaseUser.displayName || '',
          photoURL: firebaseUser.photoURL || '',
          currentStoreId
        })
      });

      const data = await res.json();
      if (data && data.ok) {
        state.userProfile = data.user;
        state.storeCustomer = data.storeCustomer;
        state.ownedStores = data.ownedStores || [];
        state.isOwnerOfCurrentStore = Boolean(data.isOwnerOfCurrentStore);

        // Reconocimiento Automático de Dueño de Tienda (Opción A):
        // Conectar sesión administrativa solo si no hay ya una sesión administrativa HMAC activa en el Backoffice
        if ((state.isOwnerOfCurrentStore || state.ownedStores.length > 0) && idToken) {
          const existingAdminToken = sessionStorage.getItem('capfit_admin_auth_token') || sessionStorage.getItem('capfit_session') || '';
          const existingAdminStore = sessionStorage.getItem('capfit_admin_store_id') || sessionStorage.getItem('capfit_store_id') || '';
          const hasHmacAdminToken = existingAdminToken.startsWith('capfit_sess.');
          const activeStore = (existingAdminStore && existingAdminStore !== 'principal' && state.ownedStores.includes(existingAdminStore))
            ? existingAdminStore
            : (state.isOwnerOfCurrentStore ? currentStoreId : (state.ownedStores[0] || existingAdminStore || 'principal'));

          if (!hasHmacAdminToken) {
            sessionStorage.setItem('capfit_session', idToken);
            sessionStorage.setItem('capfit_admin_auth_token', idToken);
          }
          if (!sessionStorage.getItem('capfit_role')) {
            sessionStorage.setItem('capfit_role', 'store_owner');
          }
          if (!existingAdminStore || existingAdminStore === 'principal') {
            sessionStorage.setItem('capfit_store_id', activeStore);
          }
          sessionStorage.setItem('capfit_user_email', state.userProfile.email);
          sessionStorage.setItem('capfit_user_name', state.userProfile.displayName || '');
        }

        console.log('✅ CapFit ID sincronizado con éxito:', state.userProfile.email, {
          ownedStores: state.ownedStores,
          isOwnerOfCurrentStore: state.isOwnerOfCurrentStore
        });
      }
    } catch (err) {
      console.warn('[CapfitCustomer] Error sincronizando sesión:', err.message);
    } finally {
      state.isSyncing = false;
      updateHeaderAuthUI();
      updateTryOnQuickSelfies();
      if (window._CapfitCustomer.refreshAccountModalIfOpen) {
        window._CapfitCustomer.refreshAccountModalIfOpen();
      }
    }

    return state.userProfile;
  }

  /**
   * Actualiza el botón de usuario en la barra de navegación superior
   */
  function updateHeaderAuthUI() {
    const avatarEl = document.getElementById('nav-account-avatar');
    const labelEl = document.getElementById('nav-account-label');
    const ownerBadgeEl = document.getElementById('nav-owner-badge');

    if (!state.currentUser || !state.userProfile) {
      if (avatarEl) {
        avatarEl.innerHTML = `
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width:20px;height:20px">
            <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"></path>
            <circle cx="12" cy="7" r="4"></circle>
          </svg>
        `;
      }
      if (labelEl) labelEl.textContent = 'Mi Cuenta';
      if (ownerBadgeEl) ownerBadgeEl.style.display = 'none';
      return;
    }

    const name = state.userProfile.displayName || state.currentUser.displayName || state.currentUser.email.split('@')[0];
    const initial = (name.charAt(0) || 'U').toUpperCase();

    if (avatarEl) {
      if (state.userProfile.photoURL) {
        avatarEl.innerHTML = `<img src="${escapeHtml(state.userProfile.photoURL)}" alt="${escapeHtml(name)}" style="width:24px;height:24px;border-radius:50%;object-fit:cover;">`;
      } else {
        avatarEl.innerHTML = `<span style="display:flex;align-items:center;justify-content:center;width:24px;height:24px;background:#0f172a;color:#ffffff;border-radius:50%;font-size:0.75rem;font-weight:700;">${initial}</span>`;
      }
    }

    if (labelEl) {
      const shortName = name.split(' ')[0];
      labelEl.textContent = shortName;
    }

    if (ownerBadgeEl) {
      if (state.isOwnerOfCurrentStore || state.ownedStores.length > 0) {
        ownerBadgeEl.style.display = 'inline-flex';
        ownerBadgeEl.title = 'Dueño de Tienda verificado';
      } else {
        ownerBadgeEl.style.display = 'none';
      }
    }
  }

  /**
   * Muestra la barra de selfies guardadas en la vista del probador (#view-probador)
   */
  function updateTryOnQuickSelfies() {
    const bar = document.getElementById('tryon-capfit-selfies-bar');
    const container = document.getElementById('tryon-selfies-chips');
    if (!bar || !container) return;

    const selfies = (state.userProfile && Array.isArray(state.userProfile.baseSelfies)) ? state.userProfile.baseSelfies : [];
    if (!state.currentUser || selfies.length === 0) {
      bar.style.display = 'none';
      container.innerHTML = '';
      return;
    }

    bar.style.display = 'block';
    container.innerHTML = selfies.map((s, idx) => `
      <button class="tryon-selfie-chip ${s.isDefault ? 'active-default' : ''}" onclick="window.CapfitCustomer.useSelfieInTryOn('${s.id}')" title="Usar esta foto para probar">
        <img src="${escapeHtml(s.imageUrl)}" alt="Selfie ${idx + 1}" style="width:36px;height:36px;border-radius:50%;object-fit:cover;">
        <span>${s.isDefault ? 'Principal' : `Selfie #${idx + 1}`}</span>
      </button>
    `).join('') + `
      <button class="tryon-selfie-chip add-chip" onclick="window.CapfitCustomer.openAccountModal('selfies')" title="Gestionar mis fotos en CapFit ID">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width:16px;height:16px"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
        <span>Gestionar</span>
      </button>
    `;
  }

  /**
   * Aplica una selfie guardada directamente en el lienzo del probador
   */
  async function useSelfieInTryOn(selfieId) {
    if (!state.userProfile || !Array.isArray(state.userProfile.baseSelfies)) return;
    const selfie = state.userProfile.baseSelfies.find(s => s.id === selfieId);
    if (!selfie || !selfie.imageUrl) return;

    if (window.navigateToView) window.navigateToView('probador');

    const ph = document.getElementById('cam-placeholder');
    const vf = document.getElementById('video-feed');
    const overlay = document.getElementById('loading-overlay');
    const runBtn = document.getElementById('btn-run-tryon');
    const canvas = document.getElementById('output-canvas');

    if (vf) vf.style.display = 'none';
    if (ph) ph.style.display = 'none';
    if (overlay) overlay.style.display = 'none';

    window.userPhoto = selfie.imageUrl;
    window.fotoUsuarioData = selfie.imageUrl;

    if (canvas) {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        canvas.width = img.naturalWidth || 600;
        canvas.height = img.naturalHeight || 800;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        canvas.style.display = 'block';
      };
      img.src = selfie.imageUrl;
    }

    if (runBtn) {
      runBtn.disabled = false;
      runBtn.style.opacity = '1';
    }

    if (window.setStep) window.setStep(3);
    if (window.showToast) window.showToast('✨ Foto de tu CapFit ID cargada para probar');
  }

  /**
   * Guarda una generación en el historial try_on_generations/{genId}
   */
  async function recordTryOnGeneration({ productId, productSnapshot, resultImageUrl }) {
    try {
      const storeId = getCurrentStoreId();
      const res = await fetch('/api/tryon/record-generation', {
        method: 'POST',
        headers: await getCustomerAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          storeId,
          userId: state.currentUser ? state.currentUser.uid : null,
          isOwnerTest: state.isOwnerOfCurrentStore,
          productId,
          productSnapshot,
          resultImageUrl
        })
      });
      return await res.json();
    } catch (err) {
      console.warn('[recordTryOnGeneration] Error:', err.message);
      return { ok: false, error: err.message };
    }
  }

  /**
   * Limpia el estado en memoria de CapFit ID inmediatamente (invocado también por AdminPanel.logout)
   */
  function clearCustomerSessionState() {
    state.currentUser = null;
    state.userProfile = null;
    state.storeCustomer = null;
    state.ownedStores = [];
    state.isOwnerOfCurrentStore = false;
    updateHeaderAuthUI();
    updateTryOnQuickSelfies();
    if (window._CapfitCustomer.closeAccountModal) {
      window._CapfitCustomer.closeAccountModal();
    }
  }

  /**
   * Cierre de sesión de CapFit ID
   */
  async function handleSignOut() {
    if (window.CapfitAuth && typeof window.CapfitAuth.signOutUser === 'function') {
      await window.CapfitAuth.signOutUser();
    }
    clearCustomerSessionState();
    if (window.showToast) window.showToast('Sesión cerrada');
  }

  function getDefaultAddress() {
    if (!state.userProfile || !Array.isArray(state.userProfile.addresses) || state.userProfile.addresses.length === 0) {
      return null;
    }
    return state.userProfile.addresses.find(a => a.isDefault) || state.userProfile.addresses[0];
  }

  window._CapfitCustomer = {
    state,
    escapeHtml,
    formatPrice,
    formatDate,
    calculateCapSize,
    getCurrentStoreId,
    getCustomerAuthHeaders,
    syncCustomerSession,
    updateHeaderAuthUI,
    updateTryOnQuickSelfies,
    useSelfieInTryOn,
    recordTryOnGeneration,
    clearCustomerSessionState,
    handleSignOut,
    getDefaultAddress
  };
})();
