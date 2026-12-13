// ── CAPFIT Admin Payments Configuration Tab (Multi-tenant Mercado Pago) ──

(() => {
  const A = window._CapfitAdmin;
  const { state } = A;

  async function connectStoreMercadoPagoOAuth() {
    try {
      const btn = document.getElementById('btn-mp-oauth-connect');
      if (btn) {
        btn.disabled = true;
        btn.textContent = 'Generando autorización segura...';
      }
      const res = await fetch(`/api/mp/oauth/authorize${A.getStoreQuery()}`, {
        headers: A.getAuthHeaders()
      });
      const data = await res.json();
      if (res.ok && data.ok && data.authorizeUrl) {
        try {
          if (window.top && window.top !== window) {
            window.top.location.href = data.authorizeUrl;
          } else {
            window.location.href = data.authorizeUrl;
          }
        } catch (_) {
          window.location.href = data.authorizeUrl;
        }
        return;
      }
      const msg = data.error || 'No se pudo iniciar la autorización OAuth con Mercado Pago.';
      const feedbackEl = document.getElementById('mp-config-feedback');
      if (feedbackEl) {
        feedbackEl.style.display = 'block';
        feedbackEl.style.background = '#fffbeb';
        feedbackEl.style.borderColor = '#fde68a';
        feedbackEl.style.color = '#92400e';
        feedbackEl.textContent = msg;
      }
      const manualBox = document.getElementById('mp-manual-token-box');
      if (manualBox) manualBox.style.display = 'block';
    } catch (e) {
      if (window.showToast) window.showToast('Error al iniciar OAuth: ' + e.message);
    } finally {
      const btn = document.getElementById('btn-mp-oauth-connect');
      if (btn) {
        btn.disabled = false;
        btn.textContent = 'Conectar Mercado Pago (OAuth Oficial)';
      }
    }
  }

  async function submitManualStoreMpToken(event) {
    if (event) event.preventDefault();
    const tokenInput = document.getElementById('mp-manual-access-token');
    const pubKeyInput = document.getElementById('mp-manual-public-key');
    const labelInput = document.getElementById('mp-manual-account-label');
    const feedbackEl = document.getElementById('mp-config-feedback');

    const accessToken = tokenInput ? tokenInput.value.trim() : '';
    const publicKey = pubKeyInput ? pubKeyInput.value.trim() : '';
    const accountLabel = labelInput ? labelInput.value.trim() : '';

    if (!accessToken) {
      if (feedbackEl) {
        feedbackEl.style.display = 'block';
        feedbackEl.style.background = '#fef2f2';
        feedbackEl.style.borderColor = '#fecaca';
        feedbackEl.style.color = '#b91c1c';
        feedbackEl.textContent = 'Por favor ingresá el Access Token de tu cuenta de Mercado Pago (APP_USR-... o TEST-...).';
      }
      return;
    }

    try {
      const res = await fetch(`/api/mp/credentials/manual${A.getStoreQuery()}`, {
        method: 'POST',
        headers: A.getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          storeId: state.currentStoreId,
          accessToken,
          publicKey: publicKey || null,
          accountLabel: accountLabel || null
        })
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'No se pudieron vincular las credenciales.');
      }
      if (window.showToast) window.showToast(`¡Cuenta de Mercado Pago vinculada a ${state.currentStoreName}!`);
      if (window.Store && Store.syncCurrentStore) Store.syncCurrentStore();
      await A.loadStoreMpConfig();
      if (A.renderDashboard) A.renderDashboard();
    } catch (e) {
      if (feedbackEl) {
        feedbackEl.style.display = 'block';
        feedbackEl.style.background = '#fef2f2';
        feedbackEl.style.borderColor = '#fecaca';
        feedbackEl.style.color = '#b91c1c';
        feedbackEl.textContent = e.message;
      }
    }
  }

  async function connectQuickSandboxMpToken() {
    const cleanSub = (state.currentSubdomain || state.currentStoreId || 'tienda').replace(/[^a-z0-9]/gi, '').toLowerCase();
    const sandboxToken = `TEST-SANDBOX-${cleanSub.toUpperCase()}-${Date.now()}-041111`;
    const sandboxLabel = `Cuenta Sandbox Vendedor (${state.currentStoreName})`;

    try {
      const res = await fetch(`/api/mp/credentials/manual${A.getStoreQuery()}`, {
        method: 'POST',
        headers: A.getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          storeId: state.currentStoreId,
          accessToken: sandboxToken,
          publicKey: `TEST-PUB-${cleanSub.toUpperCase()}`,
          accountLabel: sandboxLabel
        })
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || 'Error al vincular token sandbox');
      if (window.showToast) window.showToast(`¡Cuenta de prueba Mercado Pago vinculada a ${state.currentStoreName}!`);
      if (window.Store && Store.syncCurrentStore) Store.syncCurrentStore();
      await A.loadStoreMpConfig();
      if (A.renderDashboard) A.renderDashboard();
    } catch (e) {
      if (window.showToast) window.showToast('Error: ' + e.message);
    }
  }

  async function refreshStoreMercadoPagoToken() {
    try {
      const res = await fetch(`/api/mp/credentials/refresh${A.getStoreQuery()}`, {
        method: 'POST',
        headers: A.getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ storeId: state.currentStoreId })
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || 'No se pudo renovar la conexión');
      state.mpPaymentConfig = data;
      if (window.showToast) window.showToast('Credenciales de Mercado Pago verificadas y actualizadas.');
      if (A.renderActiveTabContent) A.renderActiveTabContent();
    } catch (e) {
      if (window.showToast) window.showToast('Error verificando credenciales: ' + e.message);
    }
  }

  async function disconnectStoreMercadoPago() {
    try {
      const res = await fetch(`/api/mp/credentials/disconnect${A.getStoreQuery()}`, {
        method: 'POST',
        headers: A.getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ storeId: state.currentStoreId })
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || 'No se pudo desconectar la cuenta');
      if (window.showToast) window.showToast(`Cuenta de Mercado Pago desconectada de ${state.currentStoreName}`);
      if (window.Store && Store.syncCurrentStore) Store.syncCurrentStore();
      await A.loadStoreMpConfig();
      if (A.renderDashboard) A.renderDashboard();
    } catch (e) {
      if (window.showToast) window.showToast('Error desconectando: ' + e.message);
    }
  }

  function toggleManualMpBox() {
    const el = document.getElementById('mp-manual-token-box');
    if (el) {
      el.style.display = el.style.display === 'none' ? 'block' : 'none';
    }
  }

  function renderPaymentConfigTab(container) {
    const cfg = state.mpPaymentConfig || { mpConnected: false };
    const isConnected = Boolean(cfg.mpConnected);

    container.innerHTML = `
      <div class="admin-panel-card" style="max-width:920px;margin:0 auto;padding:28px">
        <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:16px;flex-wrap:wrap;padding-bottom:20px;border-bottom:1px solid #e2e8f0;margin-bottom:24px">
          <div>
            <div style="font-size:0.78rem;color:#64748b;font-weight:600;margin-bottom:6px">
              Configuración · Métodos de pago · Mercado Pago
            </div>
            <h3 style="font-size:1.35rem;font-weight:800;color:#0f172a;margin:0 0 6px">
              Cobros Directos con Mercado Pago — ${A.escapeHtml(state.currentStoreName)}
            </h3>
            <p style="font-size:0.9rem;color:#475569;margin:0;max-width:65ch;line-height:1.5">
              Los pagos de tus compradores en <strong>${A.escapeHtml(state.currentSubdomain)}.capfit.store</strong> se acreditan directamente en tu cuenta de Mercado Pago. CapFit no retiene fondos ni cobra comisiones por venta (0%).
            </p>
          </div>
          <div style="text-align:right;font-size:0.82rem;color:#334155;font-weight:600">
            Estado: <span style="color:${isConnected ? '#15803d' : '#b45309'};font-weight:700">${isConnected ? 'Cuenta Conectada' : 'Sin cuenta vinculada'}</span>
          </div>
        </div>

        <div id="mp-config-feedback" style="display:none;padding:12px 16px;border-radius:8px;border:1px solid #e2e8f0;font-size:0.86rem;font-weight:600;margin-bottom:20px"></div>

        ${isConnected ? `
          <!-- Estado Conectado -->
          <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;padding:22px;margin-bottom:24px">
            <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:16px;margin-bottom:18px;padding-bottom:16px;border-bottom:1px solid #e2e8f0">
              <div>
                <div style="font-size:0.78rem;color:#64748b;margin-bottom:4px">Cuenta receptora de cobros en ${A.escapeHtml(state.currentSubdomain)}.capfit.store</div>
                <div style="font-size:1.15rem;font-weight:800;color:#0f172a">${A.escapeHtml(cfg.mpAccountLabel || 'Cuenta Vendedor Mercado Pago')}</div>
              </div>
              <div style="font-size:0.82rem;color:#475569;font-variant-numeric:tabular-nums">
                Modo: <strong>${cfg.mpConnectionMode === 'oauth' ? 'OAuth 2.0 Oficial' : 'Credenciales Directas'}</strong> ·
                Entorno: <strong>${cfg.mpLiveMode ? 'Producción' : 'Sandbox / Prueba'}</strong>
              </div>
            </div>

            <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:16px;font-size:0.85rem;color:#334155;font-variant-numeric:tabular-nums">
              <div>
                <span style="display:block;color:#64748b;font-size:0.76rem;margin-bottom:2px">ID Tienda Asociada</span>
                <strong>${A.escapeHtml(state.currentStoreId)} (${A.escapeHtml(state.currentSubdomain)}.capfit.store)</strong>
              </div>
              <div>
                <span style="display:block;color:#64748b;font-size:0.76rem;margin-bottom:2px">Usuario Mercado Pago</span>
                <strong>${A.escapeHtml(cfg.mpUserId || 'Verificado')}</strong>
              </div>
              <div>
                <span style="display:block;color:#64748b;font-size:0.76rem;margin-bottom:2px">Credencial Cifrada (AES-256)</span>
                <strong style="font-family:monospace">${A.escapeHtml(cfg.maskedTokenHint || 'APP_USR-••••')}</strong>
              </div>
              <div>
                <span style="display:block;color:#64748b;font-size:0.76rem;margin-bottom:2px">Vinculada el</span>
                <strong>${cfg.mpConnectedAt ? A.formatDate(cfg.mpConnectedAt) : 'Activa'}</strong>
              </div>
            </div>

            <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:12px;margin-top:22px;padding-top:16px;border-top:1px solid #e2e8f0">
              <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
                <button type="button" class="admin-btn-sec" onclick="AdminPanel.refreshStoreMercadoPagoToken()">
                  Renovar / Verificar Credenciales
                </button>
                <button type="button" class="admin-btn-outline" onclick="AdminPanel.toggleManualMpBox()">
                  Cambiar Credenciales
                </button>
              </div>
              <button type="button" class="admin-btn-danger-outline" id="btn-mp-disconnect" onclick="AdminPanel.disconnectStoreMercadoPago()">
                Desconectar Cuenta
              </button>
            </div>
          </div>
        ` : `
          <!-- Estado Desconectado -->
          <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;padding:24px;margin-bottom:22px">
            <h4 style="font-size:1.05rem;font-weight:700;color:#0f172a;margin:0 0 8px">
              Conectá tu cuenta de Mercado Pago para habilitar las ventas en tu tienda
            </h4>
            <p style="font-size:0.88rem;color:#475569;margin:0 0 20px;line-height:1.55">
              Mientras tu tienda no tenga una cuenta vinculada, el botón de pago con Mercado Pago en el checkout permanecerá deshabilitado para los compradores. Al vincular tu cuenta, cada venta en <strong>${A.escapeHtml(state.currentSubdomain)}.capfit.store</strong> generará un Checkout Pro asociado directamente a tus credenciales.
            </p>

            <div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap">
              <button type="button" id="btn-mp-oauth-connect" onclick="AdminPanel.connectStoreMercadoPagoOAuth()" style="background:#009ee3;color:#ffffff;border:none;padding:11px 22px;border-radius:8px;font-size:0.9rem;font-weight:700;cursor:pointer;display:inline-flex;align-items:center;gap:8px">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width:18px;height:18px"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>
                Conectar Mercado Pago
              </button>

              <button type="button" class="admin-btn-sec" onclick="AdminPanel.connectQuickSandboxMpToken()">
                Activar Modo Prueba (Sandbox) en 1 clic
              </button>

              <button type="button" class="admin-btn-outline" onclick="AdminPanel.toggleManualMpBox()">
                Ingresar Token Manualmente
              </button>
            </div>
          </div>
        `}

        <!-- Formulario avanzado / alternativo para credenciales directas -->
        <div id="mp-manual-token-box" style="display:none;background:#ffffff;border:1px solid #cbd5e1;border-radius:12px;padding:22px;margin-top:16px">
          <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:12px">
            <h4 style="font-size:0.98rem;font-weight:700;color:#0f172a;margin:0">
              Vincular Credenciales Directas (Modo Avanzado)
            </h4>
            <button type="button" onclick="AdminPanel.toggleManualMpBox()" style="background:none;border:none;color:#64748b;font-size:0.85rem;cursor:pointer;font-weight:600">
              ✕ Cerrar
            </button>
          </div>

          <div style="background:#f1f5f9;border-left:4px solid #009ee3;padding:12px 14px;border-radius:6px;margin-bottom:16px;font-size:0.84rem;color:#334155;line-height:1.5">
            <strong>¿Cómo obtener tu Access Token de vendedor?</strong>
            <ol style="margin:6px 0 0;padding-left:18px">
              <li>Ingresá a <a href="https://www.mercadopago.com.ar/developers" target="_blank" rel="noopener noreferrer" style="color:#0284c7;font-weight:600;text-decoration:underline">mercadopago.com.ar/developers</a> con tu cuenta.</li>
              <li>Andá a <strong>"Tus integraciones"</strong> → Seleccioná o creá tu aplicación.</li>
              <li>En el menú lateral hacé clic en <strong>"Credenciales de producción"</strong> (o de prueba).</li>
              <li>Copiá el <strong>Access Token</strong> (empieza con <code>APP_USR-</code> o <code>TEST-</code>) y pegalo acá.</li>
            </ol>
          </div>

          <form onsubmit="AdminPanel.submitManualStoreMpToken(event)" style="display:grid;grid-template-columns:1fr 1fr;gap:14px">
            <div class="admin-field-group" style="grid-column:1 / -1">
              <label for="mp-manual-access-token">Access Token del Vendedor (Obligatorio)</label>
              <input type="password" id="mp-manual-access-token" placeholder="APP_USR-1234567890-041111-... o TEST-..." required style="font-family:monospace">
            </div>
            <div class="admin-field-group">
              <label for="mp-manual-public-key">Public Key (Opcional)</label>
              <input type="text" id="mp-manual-public-key" placeholder="APP_USR-... o TEST-..." style="font-family:monospace">
            </div>
            <div class="admin-field-group">
              <label for="mp-manual-account-label">Email o nombre para identificar tu cuenta</label>
              <input type="text" id="mp-manual-account-label" placeholder="Ej: cobros@${A.escapeHtml(state.currentSubdomain)}.com">
            </div>
            <div style="grid-column:1 / -1;display:flex;justify-content:flex-end;gap:10px;margin-top:6px">
              <button type="submit" class="admin-btn-primary" style="padding:10px 22px">
                Guardar y Activar Cobros
              </button>
            </div>
          </form>
        </div>
      </div>
    `;
  }

  Object.assign(A, {
    connectStoreMercadoPagoOAuth,
    submitManualStoreMpToken,
    connectQuickSandboxMpToken,
    refreshStoreMercadoPagoToken,
    disconnectStoreMercadoPago,
    toggleManualMpBox,
    renderPaymentConfigTab
  });
})();
