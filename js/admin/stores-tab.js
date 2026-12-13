// ── CAPFIT Admin SaaS Multi-Tenant Stores Tab (SuperAdmin) ──

(() => {
  const A = window._CapfitAdmin;
  const { state } = A;

  function renderStoresTab(container) {
    container.innerHTML = `
      <!-- Cloud Database Banner -->
      <div style="background:rgba(16,185,129,0.06);border:1px solid rgba(16,185,129,0.25);border-radius:10px;padding:12px 16px;margin-bottom:20px;display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:12px">
        <div style="display:flex;align-items:center;gap:12px">
          <div>
            <div style="font-size:0.75rem;color:var(--gray-600);margin-top:3px">
              Proyecto: <code>applied-sunlight-dgtt6</code> | Base: <code>ai-studio-capfit-89d6a925-ec0e-426b-9d91-c793f721e963</code> | Tablas: <code>stores</code>, <code>products</code>, <code>orders</code>, <code>ai_logs</code>
            </div>
          </div>
        </div>
        <div style="font-size:0.76rem;font-weight:600;color:#047857;background:#ecfdf5;padding:6px 12px;border-radius:6px;border:1px solid #a7f3d0">
           Persistencia global para todas las tiendas
        </div>
      </div>

      <div class="admin-panel-card">
        <div class="admin-card-header-actions" style="margin-bottom:20px">
          <div>
            <h3 style="font-size:1.1rem;font-weight:700">Red de Tiendas y Subdominios Registrados</h3>
            <p style="font-size:0.8rem;color:var(--gray-500);margin-top:2px">
              Cada cliente tiene su tienda independiente en <code>*.capfit.store</code> con catálogo, stock y cupo mensual de imágenes IA.
            </p>
          </div>
          <button class="admin-btn-primary" onclick="AdminPanel.openCreateStoreModal()">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width:16px;height:16px"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
            + Crear Nueva Tienda
          </button>
        </div>

        <div class="saas-stores-grid">
          ${state.allStores.map(st => {
            const q = st.aiQuota || { used: 0, limit: 100, remaining: 100 };
            const pct = Math.min(100, Math.round((q.used / (q.limit || 100)) * 100));
            const isCur = st.id === state.currentStoreId;
            const isExhausted = q.used >= q.limit;

            return `
              <div class="saas-store-card ${isCur ? 'current' : ''}">
                <div class="saas-store-header">
                  <div>
                    <div class="saas-store-title">${A.escapeHtml(st.name)} ${isCur ? '⭐ (Activa)' : ''}</div>
                    <span class="saas-store-domain">${A.escapeHtml(st.subdomain)}.capfit.store</span>
                  </div>
                  <span class="saas-badge-plan">${A.escapeHtml(st.plan || 'Plan Standard')}</span>
                </div>

                <!-- Credenciales del dueño -->
                <div class="saas-store-creds">
                  <div><strong>Usuario dueño:</strong> <code>${A.escapeHtml(st.adminUsername || 'admin_' + st.id)}</code></div>
                  <div><strong>Contraseña:</strong> <code>${A.escapeHtml(st.adminPassword || '••••••')}</code></div>
                  <div><strong>Catálogo:</strong> ${st.productsCount || 0} modelos · ${st.ordersCount || 0} pedidos</div>
                </div>

                <!-- Cuota mensual de IA -->
                <div style="display:flex;flex-direction:column;gap:6px">
                  <div style="display:flex;justify-content:space-between;font-size:0.78rem">
                    <span>Imágenes IA del mes:</span>
                    <strong style="color:${isExhausted ? '#dc2626' : '#059669'}">${q.used} / ${q.limit}</strong>
                  </div>
                  <div class="quota-progress-track">
                    <div class="quota-progress-bar ${isExhausted ? 'danger' : (pct >= 80 ? 'warning' : '')}" style="width:${pct}%"></div>
                  </div>
                  <div style="font-size:0.72rem;color:var(--gray-500);text-align:right">
                    ${isExhausted ? '⚠️ Cupo agotado este mes' : `${q.remaining} disponibles`}
                  </div>
                </div>

                <!-- Botones de Acción -->
                <div class="saas-store-actions">
                  <button class="admin-btn-sec-sm" onclick="AdminPanel.switchActiveStore('${st.id}'); AdminPanel.switchTab('catalogo');">
                    📦 Administrar Catálogo
                  </button>
                  <button class="admin-btn-sec-sm" onclick="AdminPanel.openEditStoreQuotaModal('${st.id}')">
                    ⚡ Cuota & Plan
                  </button>
                  <button class="admin-btn-outline" style="padding:4px 8px;font-size:0.75rem" onclick="AdminPanel.openStorefront('${st.id}', '${st.subdomain || st.id}')">
                    🌐 Ver Tienda
                  </button>
                </div>
              </div>
            `;
          }).join('')}
        </div>
      </div>
    `;
  }

  function openCreateStoreModal() {
    const existing = document.getElementById('admin-create-store-modal');
    if (existing) existing.remove();

    const modal = document.createElement('div');
    modal.id = 'admin-create-store-modal';
    modal.className = 'admin-modal-overlay';
    modal.innerHTML = `
      <div class="admin-modal-box" style="max-width:540px">
        <div class="admin-modal-header">
          <h3>Crear Nueva Tienda Multitenant</h3>
          <button type="button" class="admin-modal-close" onclick="document.getElementById('admin-create-store-modal').remove()">×</button>
        </div>

        <form onsubmit="event.preventDefault(); AdminPanel.submitCreateStore();">
          <p style="font-size:0.8rem;color:var(--gray-600);margin-bottom:14px">
            Se registrará la tienda con su propio subdominio en <code>capfit.store</code> y se clonará la plantilla inicial de gorras para que el dueño empiece a vender de inmediato.
          </p>

          <div class="admin-field-group" style="margin-bottom:12px">
            <label>Nombre de la Tienda *</label>
            <input type="text" id="new-store-name" placeholder="Ej: Urban Caps & Co." required>
          </div>

          <div class="admin-field-group" style="margin-bottom:12px">
            <label>Subdominio deseado (*.capfit.store) *</label>
            <div style="display:flex;align-items:center;gap:6px">
              <input type="text" id="new-store-subdomain" placeholder="tienda3" style="flex:1" required pattern="[a-z0-9\\-]+" title="Solo letras minúsculas, números y guiones">
              <span style="font-family:monospace;font-size:0.85rem;color:var(--gray-500)">.capfit.store</span>
            </div>
          </div>

          <div class="admin-field-group" style="margin-bottom:12px">
            <label>Usuario del Dueño *</label>
            <input type="text" id="new-store-user" placeholder="Ej: admin_tienda3" required>
          </div>

          <div class="admin-field-group" style="margin-bottom:12px">
            <label>Contraseña del Dueño *</label>
            <input type="text" id="new-store-pass" placeholder="Ej: tienda3pass" required>
          </div>

          <div class="admin-form-grid" style="grid-template-columns:1fr 1fr;gap:12px;margin-bottom:16px">
            <div class="admin-field-group">
              <label>Plan de Suscripción</label>
              <select id="new-store-plan" onchange="document.getElementById('new-store-limit').value = this.value === 'Pro' ? 250 : (this.value === 'Enterprise' ? 500 : 100)">
                <option value="Starter (100)">Starter (100 fotos/mes)</option>
                <option value="Pro">Pro (250 fotos/mes)</option>
                <option value="Enterprise">Enterprise (500 fotos/mes)</option>
              </select>
            </div>
            <div class="admin-field-group">
              <label>Límite Mensual de Fotos IA</label>
              <input type="number" id="new-store-limit" value="100" min="10" step="10" required>
            </div>
          </div>

          <div class="admin-modal-footer">
            <button type="button" class="admin-btn-outline" onclick="document.getElementById('admin-create-store-modal').remove()">Cancelar</button>
            <button type="submit" class="admin-btn-primary">Registrar y Crear Tienda</button>
          </div>
        </form>
      </div>
    `;

    document.body.appendChild(modal);
  }

  async function submitCreateStore() {
    const name = document.getElementById('new-store-name')?.value?.trim();
    const subdomain = document.getElementById('new-store-subdomain')?.value?.trim().toLowerCase();
    const username = document.getElementById('new-store-user')?.value?.trim();
    const password = document.getElementById('new-store-pass')?.value?.trim();
    const plan = document.getElementById('new-store-plan')?.value || 'Starter';
    const limit = parseInt(document.getElementById('new-store-limit')?.value, 10) || 100;

    if (!name || !subdomain || !username || !password) {
      alert('Por favor completá todos los campos.');
      return;
    }

    try {
      if (window.showToast) window.showToast('Creando nueva tienda en la nube...');
      const res = await fetch('/api/admin/stores', {
        method: 'POST',
        headers: A.getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          name,
          subdomain,
          adminUsername: username,
          adminPassword: password,
          plan,
          aiMonthlyLimit: limit
        })
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || 'No se pudo crear la tienda');

      const modal = document.getElementById('admin-create-store-modal');
      if (modal) modal.remove();

      if (window.showToast) window.showToast(`¡Tienda "${name}" creada en ${subdomain}.capfit.store!`);
      await A.refreshData();
    } catch (e) {
      alert('Error creando la tienda: ' + e.message);
    }
  }

  function openEditStoreQuotaModal(storeId) {
    const targetStore = state.allStores.find(s => s.id === storeId) || {
      id: storeId,
      name: state.currentStoreName,
      subdomain: state.currentSubdomain
    };
    const q = targetStore.aiQuota || state.aiQuota || { used: 0, limit: 100 };

    const existing = document.getElementById('admin-quota-modal');
    if (existing) existing.remove();

    const modal = document.createElement('div');
    modal.id = 'admin-quota-modal';
    modal.className = 'admin-modal-overlay';
    modal.innerHTML = `
      <div class="admin-modal-box" style="max-width:480px">
        <div class="admin-modal-header">
          <h3>Configurar Cuota de IA · ${A.escapeHtml(targetStore.name)}</h3>
          <button type="button" class="admin-modal-close" onclick="document.getElementById('admin-quota-modal').remove()">×</button>
        </div>

        <form onsubmit="event.preventDefault(); AdminPanel.submitEditStoreQuota('${storeId}');">
          <div style="background:#f8fafc;padding:12px;border-radius:8px;font-size:0.8rem;margin-bottom:14px">
            <div><strong>Subdominio:</strong> ${A.escapeHtml(targetStore.subdomain)}.capfit.store</div>
            <div><strong>Consumo actual del mes:</strong> ${q.used} de ${q.limit} fotos generadas</div>
          </div>

          <div class="admin-field-group" style="margin-bottom:12px">
            <label>Plan de la Tienda</label>
            <select id="edit-quota-plan">
              <option value="Starter" ${targetStore.plan === 'Starter' ? 'selected' : ''}>Starter (100 fotos)</option>
              <option value="Pro" ${targetStore.plan === 'Pro' ? 'selected' : ''}>Pro (250 fotos)</option>
              <option value="Enterprise" ${targetStore.plan === 'Enterprise' ? 'selected' : ''}>Enterprise (500 fotos)</option>
            </select>
          </div>

          <div class="admin-field-group" style="margin-bottom:16px">
            <label>Límite Máximo Mensual de Fotos con IA</label>
            <input type="number" id="edit-quota-limit" value="${q.limit || 100}" min="10" step="10" required>
            <small style="color:var(--gray-500);font-size:0.75rem">Cada prueba virtual en el probador descuenta 1 imagen.</small>
          </div>

          <div style="padding:10px 12px;background:#fef3c7;border:1px solid #fde68a;border-radius:8px;margin-bottom:16px;font-size:0.78rem;color:#92400e;display:flex;align-items:center;justify-content:space-between">
            <span>¿Querés reiniciar las fotos del mes a 0?</span>
            <button type="button" class="admin-btn-sec-sm" style="background:#ffffff" onclick="document.getElementById('edit-quota-reset-flag').value = '1'; this.textContent = '✓ Listo para reiniciar';">
              Reiniciar Mes
            </button>
          </div>
          <input type="hidden" id="edit-quota-reset-flag" value="0">

          <div class="admin-modal-footer">
            <button type="button" class="admin-btn-outline" onclick="document.getElementById('admin-quota-modal').remove()">Cancelar</button>
            <button type="submit" class="admin-btn-primary">Guardar Configuración</button>
          </div>
        </form>
      </div>
    `;

    document.body.appendChild(modal);
  }

  async function submitEditStoreQuota(storeId) {
    const plan = document.getElementById('edit-quota-plan')?.value || 'Starter';
    const limit = parseInt(document.getElementById('edit-quota-limit')?.value, 10) || 100;
    const resetMonth = document.getElementById('edit-quota-reset-flag')?.value === '1';

    const updates = {
      plan,
      aiMonthlyLimit: limit
    };
    if (resetMonth) {
      updates.aiGenerationsUsed = 0;
    }

    try {
      const res = await fetch(`/api/admin/stores/${encodeURIComponent(storeId)}`, {
        method: 'PUT',
        headers: A.getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(updates)
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || 'Error al actualizar cuota');

      const modal = document.getElementById('admin-quota-modal');
      if (modal) modal.remove();

      if (window.showToast) window.showToast('¡Cuota mensual y plan actualizados!');
      await A.refreshData();
    } catch (e) {
      alert('No se pudo actualizar: ' + e.message);
    }
  }

  Object.assign(A, {
    renderStoresTab,
    openCreateStoreModal,
    submitCreateStore,
    openEditStoreQuotaModal,
    submitEditStoreQuota
  });
})();
