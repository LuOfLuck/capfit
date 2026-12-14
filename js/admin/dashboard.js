// ── CAPFIT Admin Dashboard Shell, Metrics, Entrypoint & Public API ──

(() => {
  const A = window._CapfitAdmin;
  const { state } = A;

  const MONTHS_ES = [
    'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
    'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'
  ];

  function formatBillingPeriodLabel(periodStr) {
    let year;
    let monthIdx;
    if (typeof periodStr === 'string' && /^\d{4}-\d{2}$/.test(periodStr.trim())) {
      const [y, m] = periodStr.trim().split('-').map(Number);
      if (m >= 1 && m <= 12) {
        year = y;
        monthIdx = m - 1;
      }
    }
    if (year === undefined || monthIdx === undefined) {
      const now = new Date();
      year = now.getUTCFullYear();
      monthIdx = now.getUTCMonth();
    }
    const nextMonthIdx = (monthIdx + 1) % 12;
    return `📅 Período: ${MONTHS_ES[monthIdx]} ${year} · Se reinicia el 1° de ${MONTHS_ES[nextMonthIdx]}`;
  }

  function renderMetrics() {
    const metricsWrap = document.getElementById('admin-metrics-row');
    if (!metricsWrap) return;

    const m = A.getMetrics();
    const fallbackPeriod = new Date().toISOString().slice(0, 7);
    const quota = state.aiQuota || { used: 0, limit: 20, remaining: 20, percentUsed: 0, period: fallbackPeriod };
    const quotaPercent = Math.min(100, Math.round((quota.used / (quota.limit || 20)) * 100));
    const isQuotaExhausted = quota.used >= quota.limit;
    const isQuotaWarning = quotaPercent >= 80 && !isQuotaExhausted;

    let progressBarClass = '';
    if (isQuotaExhausted) progressBarClass = 'danger';
    else if (isQuotaWarning) progressBarClass = 'warning';

    metricsWrap.innerHTML = `
      <!-- AI Quota Card -->
      <div class="admin-quota-card">
        <div class="quota-card-header">
          <div class="quota-card-title">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width:18px;height:18px;color:#10b981"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>
            <span>Consumo Mensual de IA (Probador Virtual)</span>
          </div>
          <span class="saas-badge-plan">${A.escapeHtml(quota.plan || 'Plan Standard')}</span>
        </div>

        <div style="display:flex;align-items:baseline;justify-content:space-between">
          <div style="font-size:1.6rem;font-weight:800;color:var(--gray-900)">
            ${quota.used} <span style="font-size:0.9rem;font-weight:600;color:var(--gray-500)">/ ${quota.limit} fotos generadas</span>
          </div>
          <div style="font-weight:700;font-size:0.88rem;color:${isQuotaExhausted ? '#dc2626' : (isQuotaWarning ? '#d97706' : '#059669')}">
            ${isQuotaExhausted ? '¡Cupo mensual alcanzado!' : `${quota.remaining} disponibles este mes`}
          </div>
        </div>

        <div class="quota-progress-track">
          <div class="quota-progress-bar ${progressBarClass}" style="width: ${quotaPercent}%"></div>
        </div>

        <div class="quota-card-footer">
          <span>${A.escapeHtml(formatBillingPeriodLabel(quota.period))}</span>
          ${state.adminRole === 'superadmin' ? `
            <button class="admin-btn-sec-sm" onclick="AdminPanel.openEditStoreQuotaModal('${state.currentStoreId}')" style="padding:2px 8px;font-size:0.72rem">
              ⚙️ Ajustar Límite / Reiniciar Mes
            </button>
          ` : `
            <button class="admin-btn-sec-sm" onclick="AdminPanel.switchTab('suscripcion')" style="padding:3px 10px;font-size:0.75rem;font-weight:700;background:#10b981;color:#fff;border:none;cursor:pointer;border-radius:6px;display:inline-flex;align-items:center;gap:4px">
              ⭐ Gestionar / Mejorar Plan
            </button>
          `}
        </div>
      </div>

      <div class="admin-stat-card">
        <div class="stat-icon-wrap green">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="12" y1="1" x2="12" y2="23"/><path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/></svg>
        </div>
        <div class="stat-info">
          <span class="stat-label">Ventas Cobradas</span>
          <strong class="stat-val">${A.formatPrecio(m.totalVentas)}</strong>
          <span class="stat-hint">Total en pedidos aprobados</span>
        </div>
      </div>

      <div class="admin-stat-card">
        <div class="stat-icon-wrap blue">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="1" y="3" width="15" height="13"/><polygon points="16 8 20 8 23 11 23 16 16 16 16 8"/><circle cx="5.5" cy="18.5" r="2.5"/><circle cx="18.5" cy="18.5" r="2.5"/></svg>
        </div>
        <div class="stat-info">
          <span class="stat-label">Por Despachar</span>
          <strong class="stat-val ${m.pendingShipping > 0 ? 'highlight-alert' : ''}">${m.pendingShipping} <small>pedidos</small></strong>
          <span class="stat-hint">${m.totalOrders} pedidos totales</span>
        </div>
      </div>

      <div class="admin-stat-card">
        <div class="stat-icon-wrap dark">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 17 12 22 22 17"/><polyline points="2 12 12 17 22 12"/></svg>
        </div>
        <div class="stat-info">
          <span class="stat-label">Catálogo Activo</span>
          <strong class="stat-val">${m.totalProducts} <small>modelos</small></strong>
          <span class="stat-hint">Gorras de esta tienda</span>
        </div>
      </div>

      <div class="admin-stat-card">
        <div class="stat-icon-wrap ${m.lowStockCount > 0 ? 'orange' : 'green'}">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
        </div>
        <div class="stat-info">
          <span class="stat-label">Stock Crítico (≤ 5)</span>
          <strong class="stat-val ${m.lowStockCount > 0 ? 'highlight-warning' : ''}">${m.lowStockCount} <small>artículos</small></strong>
          <span class="stat-hint">${m.lowStockCount > 0 ? 'Requieren reposición' : 'Inventario en orden'}</span>
        </div>
      </div>
    `;
  }

  function renderDashboard() {
    const container = document.getElementById('admin-content-area');
    if (!container) return;

    const isSuper = state.adminRole === 'superadmin';

    container.innerHTML = `
      <!-- Admin Top Navigation Bar -->
      <div class="admin-topbar">
        <div class="admin-topbar-left">
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
            <div class="admin-badge-status">
              <span class="pulse-dot"></span>
              ${isSuper ? '👑 SuperAdmin SaaS' : '🏪 Dueño de Tienda'}
            </div>
            <span style="display:inline-flex;align-items:center;gap:5px;background:#eff6ff;border:1px solid #bfdbfe;color:#1d4ed8;font-size:0.76rem;padding:3px 10px;border-radius:6px;font-weight:700">
              Gestionando: ${A.escapeHtml(state.currentStoreName)} (${A.escapeHtml(state.currentSubdomain)}.capfit.store)
            </span>
            ${state.userEmail ? `
              <span style="display:inline-flex;align-items:center;gap:4px;background:#f8fafc;border:1px solid #e2e8f0;color:#475569;font-size:0.72rem;padding:3px 8px;border-radius:6px;font-weight:600">
                👤 ${A.escapeHtml(state.userEmail)}
              </span>
            ` : ''}
          </div>
          <h2 class="admin-main-heading">${A.escapeHtml(state.currentStoreName)}</h2>
        </div>

        <div class="admin-topbar-actions">
          ${isSuper && state.allStores.length > 0 ? `
            <div style="display:flex;align-items:center;gap:6px;background:#f8fafc;border:1px solid #cbd5e1;padding:4px 10px;border-radius:8px">
              <span style="font-size:0.75rem;color:#334155;font-weight:700">Cambiar tienda:</span>
              <select class="admin-select-status" style="font-size:0.82rem;padding:4px 8px;font-weight:700" onchange="AdminPanel.switchActiveStore(this.value)">
                ${state.allStores.map(s => `
                  <option value="${A.escapeHtml(s.id)}" ${s.id === state.currentStoreId ? 'selected' : ''}>${A.escapeHtml(s.name)} (${A.escapeHtml(s.subdomain)}.capfit.store)</option>
                `).join('')}
              </select>
            </div>
          ` : ''}

          <button class="admin-btn-sec" onclick="AdminPanel.openNewProductModal()">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width:16px;height:16px"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
            Nueva Gorra
          </button>
          <button class="admin-btn-sec" onclick="AdminPanel.refreshData()" title="Actualizar datos">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width:16px;height:16px"><polyline points="23 4 23 10 17 10"/><polyline points="1 20 1 14 7 14"/><path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"/></svg>
            Refrescar
          </button>
          <button class="admin-btn-outline" onclick="AdminPanel.openStorefront()" title="Ver la tienda como cliente">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width:16px;height:16px"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
            Ver Tienda
          </button>
          <button class="admin-btn-danger-outline" onclick="AdminPanel.logout()" title="Cerrar sesión">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width:16px;height:16px"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/></svg>
            Salir
          </button>
        </div>
      </div>

      <!-- KPI Metrics Overview -->
      <div id="admin-metrics-row" class="admin-metrics-grid"></div>

      <!-- Tabs Header -->
      <div class="admin-tabs-nav">
        <button class="admin-tab-btn ${state.activeTab === 'catalogo' ? 'active' : ''}" onclick="AdminPanel.switchTab('catalogo')">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 17 12 22 22 17"/><polyline points="2 12 12 17 22 12"/></svg>
          Catálogo & Stock
          <span class="tab-badge">${state.products.length}</span>
        </button>
        <button class="admin-tab-btn ${state.activeTab === 'pedidos' ? 'active' : ''}" onclick="AdminPanel.switchTab('pedidos')">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M6 2L3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z"/><line x1="3" y1="6" x2="21" y2="6"/><path d="M16 10a4 4 0 0 1-8 0"/></svg>
          Pedidos & Envíos
          <span class="tab-badge">${state.orders.length}</span>
        </button>
        <button class="admin-tab-btn ${state.activeTab === 'nuevo' ? 'active' : ''}" onclick="AdminPanel.switchTab('nuevo')">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="16"/><line x1="8" y1="12" x2="16" y2="12"/></svg>
          Cargar Nueva Gorra
        </button>
        <button class="admin-tab-btn ${state.activeTab === 'secciones' ? 'active' : ''}" onclick="AdminPanel.switchTab('secciones')">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
          Páginas & Secciones
        </button>
        <button class="admin-tab-btn ${state.activeTab === 'configuracion' ? 'active' : ''}" onclick="AdminPanel.switchTab('configuracion')">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>
          Configuración & Pagos
          <span class="tab-badge" style="background:${state.mpPaymentConfig && state.mpPaymentConfig.mpConnected ? '#0284c7' : '#64748b'};color:#ffffff;font-weight:700">${state.mpPaymentConfig && state.mpPaymentConfig.mpConnected ? 'MP Activo' : 'MP'}</span>
        </button>
        <button class="admin-tab-btn ${state.activeTab === 'suscripcion' ? 'active' : ''}" onclick="AdminPanel.switchTab('suscripcion')">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="1" y="4" width="22" height="16" rx="2" ry="2"/><line x1="1" y1="10" x2="23" y2="10"/></svg>
          Mi Suscripción
          <span class="tab-badge" style="background:#10b981;color:#ffffff;font-weight:700">${A.escapeHtml((state.aiQuota && state.aiQuota.plan) || 'FREE')}</span>
        </button>
      </div>

      <!-- Tab Content Area -->
      <div id="admin-tab-content-area" class="admin-tab-content-wrap"></div>
    `;

    renderMetrics();
    renderActiveTabContent();
  }

  function renderActiveTabContent() {
    const tabArea = document.getElementById('admin-tab-content-area');
    if (!tabArea) return;

    if (state.activeTab === 'catalogo') {
      A.renderCatalogTab(tabArea);
    } else if (state.activeTab === 'pedidos') {
      A.renderOrdersTab(tabArea);
    } else if (state.activeTab === 'nuevo') {
      A.renderNewProductTab(tabArea);
    } else if (state.activeTab === 'secciones') {
      A.renderSectionsTab(tabArea);
    } else if (state.activeTab === 'configuracion') {
      A.renderPaymentConfigTab(tabArea);
    } else if (state.activeTab === 'suscripcion') {
      if (window.SuscripcionManager) {
        SuscripcionManager.renderInto(tabArea);
      }
    } else if (state.activeTab === 'tiendas') {
      A.renderStoresTab(tabArea);
    }
  }

  function switchTab(tab) {
    state.activeTab = tab;
    renderDashboard();
  }

  async function render() {
    if (!A.isLoggedIn()) {
      A.renderLoginView();
      return;
    }

    const container = document.getElementById('admin-content-area');
    if (container && (!container.innerHTML || container.innerHTML.includes('auth-card') || container.innerHTML.includes('admin-login-card'))) {
      container.innerHTML = `
        <div style="display:flex;flex-direction:column;align-items:center;justify-content:center;padding:60px 20px;color:#64748b;min-height:300px">
          <div class="spinner" style="width:34px;height:34px;border:3px solid #e2e8f0;border-top-color:#0f172a;border-radius:50%;animation:spin 0.8s linear infinite;margin-bottom:14px"></div>
          <span style="font-size:0.92rem;font-weight:500">Cargando panel de administración...</span>
        </div>
      `;
    }

    await Promise.all([A.loadProducts(), A.loadOrders(), A.loadStoreQuota(), A.loadStoreMpConfig(), A.loadAllStores()]);

    // Soportar parámetros de retorno (?mp_oauth=success|error) y deep-linking (?tab=secciones&section=about)
    try {
      const urlParams = new URLSearchParams(window.location.search);
      let shouldCleanUrl = false;

      const mpOauthState = urlParams.get('mp_oauth');
      if (mpOauthState === 'success' || mpOauthState === 'error') {
        state.activeTab = 'configuracion';
        if (window.showToast) {
          window.showToast(
            mpOauthState === 'success'
              ? '¡Cuenta de Mercado Pago conectada exitosamente a tu tienda!'
              : ('Aviso OAuth Mercado Pago: ' + (urlParams.get('mp_oauth_msg') || 'No se pudo completar la vinculación'))
          );
        }
        urlParams.delete('mp_oauth');
        urlParams.delete('mp_oauth_msg');
        shouldCleanUrl = true;
      }

      const validTabs = ['catalogo', 'pedidos', 'nuevo', 'secciones', 'configuracion', 'suscripcion', 'tiendas'];
      const reqTab = (urlParams.get('tab') || '').trim().toLowerCase();
      if (reqTab && validTabs.includes(reqTab)) {
        state.activeTab = reqTab;
        urlParams.delete('tab');
        shouldCleanUrl = true;
      }

      const reqSection = (urlParams.get('section') || '').trim().toLowerCase();
      if (reqSection) {
        state.activeSectionSubtab = reqSection;
        urlParams.delete('section');
        shouldCleanUrl = true;
      }

      if (shouldCleanUrl) {
        const cleanSearch = urlParams.toString();
        window.history.replaceState({}, '', window.location.pathname + (cleanSearch ? `?${cleanSearch}` : '') + window.location.hash);
      }
    } catch (_) {}

    renderDashboard();
  }

  Object.assign(A, {
    renderMetrics,
    renderDashboard,
    renderActiveTabContent,
    switchTab,
    render
  });

  // ── Public API: mantiene 100% de compatibilidad con onclick="AdminPanel.*" y scripts externos ──
  const AdminPanel = {
    init: render,
    isLoggedIn: A.isLoggedIn,
    getCurrentStoreId: () => (state.currentStoreId && state.currentStoreId !== 'admin_portal' && state.currentStoreId !== 'admin') ? state.currentStoreId : 'principal',
    getCurrentStoreName: () => state.currentStoreName,
    openStorefront: A.openStorefront,
    login: A.login,
    logout: A.logout,
    submitLogin: A.submitLogin,
    loginWithGoogle: A.loginWithGoogle,
    loginWithFirebaseEmail: A.loginWithFirebaseEmail,
    submitFirebaseEmailLogin: A.submitFirebaseEmailLogin,
    registerNewStoreOwner: A.registerNewStoreOwner,
    submitRegisterStoreOwner: A.submitRegisterStoreOwner,
    setPortalTab: A.setPortalTab,
    syncSubdomainSuggestion: A.syncSubdomainSuggestion,
    updateSubdomainPreview: A.updateSubdomainPreview,
    setLoginMode: A.setLoginMode,
    fillDemoLogin: A.fillDemoLogin,
    switchActiveStore: A.switchActiveStore,
    openCreateStoreModal: A.openCreateStoreModal,
    submitCreateStore: A.submitCreateStore,
    openEditStoreQuotaModal: A.openEditStoreQuotaModal,
    submitEditStoreQuota: A.submitEditStoreQuota,
    togglePasswordVisibility: A.togglePasswordVisibility,
    handleForgotPassword: A.handleForgotPassword,
    showTermsModal: A.showTermsModal,
    showPrivacyModal: A.showPrivacyModal,
    switchTab,
    refreshData: A.refreshData,
    loadProducts: A.loadProducts,
    loadOrders: A.loadOrders,
    loadStoreQuota: A.loadStoreQuota,
    loadStoreMpConfig: A.loadStoreMpConfig,
    connectStoreMercadoPagoOAuth: A.connectStoreMercadoPagoOAuth,
    submitManualStoreMpToken: A.submitManualStoreMpToken,
    refreshStoreMercadoPagoToken: A.refreshStoreMercadoPagoToken,
    disconnectStoreMercadoPago: A.disconnectStoreMercadoPago,
    toggleManualMpBox: A.toggleManualMpBox,
    filterProducts: A.filterProducts,
    filterStock: A.filterStock,
    filterType: A.filterType,
    syncCatalogToFirestore: A.syncCatalogToFirestore,
    filterOrders: A.filterOrders,
    filterOrderPayment: A.filterOrderPayment,
    filterOrderShipping: A.filterOrderShipping,
    adjustStock: A.adjustStock,
    updateProductStock: A.updateProductStock,
    updateProductPrice: A.updateProductPrice,
    handleInlinePriceChange: A.handleInlinePriceChange,
    handleInlinePrevPriceChange: A.handleInlinePrevPriceChange,
    deleteProduct: A.deleteProduct,
    triggerPhotoUpload: A.triggerPhotoUpload,
    triggerModalPhotoUpload: A.triggerModalPhotoUpload,
    handleModalImageSelect: A.handleModalImageSelect,
    handleNewProductImageSelect: A.handleNewProductImageSelect,
    openEditProductModal: A.openEditProductModal,
    submitEditProduct: A.submitEditProduct,
    openNewProductModal: A.openNewProductModal,
    submitNewProduct: A.submitNewProduct,
    addColorVariant: A.addColorVariant,
    saveTracking: A.saveTracking,
    updateOrderStatus: A.updateOrderStatus,
    openSectionsEditor: A.openSectionsEditor,
    switchSectionSubtab: A.switchSectionSubtab,
    saveCurrentSectionForm: A.saveCurrentSectionForm,
    resetCurrentSectionForm: A.resetCurrentSectionForm,
    addFaqItemRow: A.addFaqItemRow,
    removeFaqItemRow: A.removeFaqItemRow
  };

  window.AdminPanel = AdminPanel;
})();
