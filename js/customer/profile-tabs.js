/**
 * CAPFIT ID — Authenticated Profile Shell, Fit Profile & Base Selfies Tabs
 */

(() => {
  'use strict';

  const C = window._CapfitCustomer;
  const { state } = C;

  function renderAuthModal(container) {
    const user = state.userProfile || {};
    const name = user.displayName || state.currentUser.displayName || state.currentUser.email.split('@')[0];
    const email = user.email || state.currentUser.email;
    const fitProfile = user.fitProfile || { headCircumferenceCm: '', preferredStyles: [], fittedSize: '' };
    const selfies = Array.isArray(user.baseSelfies) ? user.baseSelfies : [];
    const addresses = Array.isArray(user.addresses) ? user.addresses : [];
    const wishlistIds = (state.storeCustomer && Array.isArray(state.storeCustomer.wishlistProductIds)) ? state.storeCustomer.wishlistProductIds : [];
    const stats = (state.storeCustomer && state.storeCustomer.stats) ? state.storeCustomer.stats : { totalOrders: 0, totalSpent: 0, tryOnsCount: 0 };

    const isOwner = state.isOwnerOfCurrentStore || state.ownedStores.length > 0;

    container.innerHTML = `
      <div class="capfit-profile-layout">
        <!-- ── HEADER PERFIL ── -->
        <div class="capfit-profile-header">
          <div class="capfit-user-info">
            <div class="capfit-user-avatar">
              ${user.photoURL ? `<img src="${C.escapeHtml(user.photoURL)}" alt="${C.escapeHtml(name)}">` : `<span>${C.escapeHtml(name.charAt(0).toUpperCase())}</span>`}
            </div>
            <div>
              <div class="capfit-user-row">
                <h3 class="capfit-user-name">${C.escapeHtml(name)}</h3>
                <span class="capfit-global-tag">CapFit ID</span>
              </div>
              <p class="capfit-user-email">${C.escapeHtml(email)}</p>
            </div>
          </div>

          ${isOwner ? `
            <div class="capfit-owner-banner">
              <div class="owner-badge-text">
                <span class="crown-icon">👑</span>
                <span><strong>Dueño de Tienda</strong> (Reconocimiento Automático)</span>
              </div>
              <button class="btn-owner-backoffice" onclick="window.CapfitCustomer.goToBackoffice()">
                Ir al Panel de Dueño →
              </button>
            </div>
          ` : ''}
        </div>

        <!-- ── NAVEGACIÓN DE PESTAÑAS ── -->
        <div class="capfit-profile-nav">
          <button class="profile-nav-tab ${state.activeTab === 'fitProfile' ? 'active' : ''}" onclick="window.CapfitCustomer.setTab('fitProfile')">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/></svg>
            <span>Mis Medidas</span>
          </button>
          <button class="profile-nav-tab ${state.activeTab === 'selfies' ? 'active' : ''}" onclick="window.CapfitCustomer.setTab('selfies')">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/></svg>
            <span>Mis Selfies (${selfies.length})</span>
          </button>
          <button class="profile-nav-tab ${state.activeTab === 'addresses' ? 'active' : ''}" onclick="window.CapfitCustomer.setTab('addresses')">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/></svg>
            <span>Direcciones (${addresses.length})</span>
          </button>
          <button class="profile-nav-tab ${state.activeTab === 'orders' ? 'active' : ''}" onclick="window.CapfitCustomer.setTab('orders')">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="1" y="3" width="15" height="13"/><polygon points="16 8 20 8 23 11 23 16 16 16 16 8"/><circle cx="5.5" cy="18.5" r="2.5"/><circle cx="18.5" cy="18.5" r="2.5"/></svg>
            <span>Mis Pedidos (${stats.totalOrders || 0})</span>
          </button>
          <button class="profile-nav-tab ${state.activeTab === 'wishlist' ? 'active' : ''}" onclick="window.CapfitCustomer.setTab('wishlist')">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg>
            <span>Favoritos (${wishlistIds.length})</span>
          </button>
        </div>

        <!-- ── CONTENIDO DE LA PESTAÑA ACTIVA ── -->
        <div class="capfit-tab-content">
          ${renderTabContent(state.activeTab, { user, fitProfile, selfies, addresses, wishlistIds, stats })}
        </div>

        <!-- ── FOOTER PERFIL ── -->
        <div class="capfit-profile-footer">
          <button class="btn-signout" onclick="window.CapfitCustomer.handleSignOut()">
            Cerrar Sesión
          </button>
        </div>
      </div>
    `;
  }

  function setTab(tabName) {
    state.activeTab = tabName;
    C.renderAccountModalContent();
  }

  function goToBackoffice() {
    C.closeAccountModal();
    if (window.navigateToView) {
      window.navigateToView('admin');
    }
  }

  function renderTabContent(tab, data) {
    if (tab === 'fitProfile') return renderFitProfileTab(data);
    if (tab === 'selfies') return renderSelfiesTab(data);
    if (tab === 'addresses' && C.renderAddressesTab) return C.renderAddressesTab(data);
    if (tab === 'orders' && C.renderOrdersTab) return C.renderOrdersTab(data);
    if (tab === 'wishlist' && C.renderWishlistTab) return C.renderWishlistTab(data);
    return '';
  }

  // ── Pestaña 1: Medidas de Calce (Fit Profile) ──
  function renderFitProfileTab({ fitProfile, user }) {
    const currentCm = fitProfile.headCircumferenceCm || '';
    const currentSize = fitProfile.fittedSize || (currentCm ? C.calculateCapSize(currentCm) : 'No definida');
    const styles = Array.isArray(fitProfile.preferredStyles) ? fitProfile.preferredStyles : [];

    const availableStyles = ['Urbana', 'Vintage', 'Minimal', 'Trucker', 'Snapback', 'Beanie', 'Curva'];

    return `
      <div class="fit-profile-section">
        <div class="fit-highlight-card">
          <div class="fit-badge">CALCE AUTOMÁTICO</div>
          <div class="fit-size-display">
            <span class="fit-size-val">${C.escapeHtml(currentSize || 'Ingresá tu medida')}</span>
            <span class="fit-size-desc">Talle recomendado para gorras cerradas y snapbacks</span>
          </div>
        </div>

        <form onsubmit="window.CapfitCustomer.saveFitProfileForm(event)" class="fit-form">
          <div class="capfit-form-field">
            <label for="fit-cm">
              <strong>Circunferencia de tu cabeza (en cm)</strong>
              <span class="field-hint">Medí alrededor de tu cabeza 1 cm por encima de las cejas.</span>
            </label>
            <div class="cm-input-row">
              <input type="number" id="fit-cm" step="0.5" min="50" max="65" value="${currentCm}" placeholder="Ej: 57" oninput="window.CapfitCustomer.onCmInputChange(this.value)">
              <span class="unit-pill">cm</span>
            </div>
            <div id="live-size-preview" class="live-size-preview">
              ${currentCm ? `Talle estimado: <strong>${C.calculateCapSize(currentCm)}</strong>` : ''}
            </div>
          </div>

          <div class="capfit-form-field">
            <label><strong>Estilos preferidos</strong></label>
            <div class="styles-pills-selector">
              ${availableStyles.map(s => `
                <label class="style-checkbox-pill ${styles.includes(s) ? 'selected' : ''}">
                  <input type="checkbox" name="fit_styles" value="${s}" ${styles.includes(s) ? 'checked' : ''} onchange="this.parentElement.classList.toggle('selected', this.checked)">
                  <span>${s}</span>
                </label>
              `).join('')}
            </div>
          </div>

          <div class="capfit-form-row">
            <div class="capfit-form-field half">
              <label for="fit-phone">Teléfono / WhatsApp</label>
              <input type="tel" id="fit-phone" value="${C.escapeHtml(user.phone || '')}" placeholder="+54 9 11 ...">
            </div>
            <div class="capfit-form-field half">
              <label for="fit-dni">DNI / Identificación</label>
              <input type="text" id="fit-dni" value="${C.escapeHtml(user.dni || '')}" placeholder="Número de DNI">
            </div>
          </div>

          <button type="submit" class="btn-capfit-primary">Guardar Mis Medidas</button>
        </form>
      </div>
    `;
  }

  function onCmInputChange(val) {
    const preview = document.getElementById('live-size-preview');
    if (!preview) return;
    const size = C.calculateCapSize(val);
    preview.innerHTML = size ? `Talle estimado: <strong>${size}</strong>` : '';
  }

  async function saveFitProfileForm(e) {
    e.preventDefault();
    const cm = document.getElementById('fit-cm')?.value;
    const phone = document.getElementById('fit-phone')?.value;
    const dni = document.getElementById('fit-dni')?.value;

    const selectedStyles = [];
    document.querySelectorAll('input[name="fit_styles"]:checked').forEach(cb => selectedStyles.push(cb.value));

    const fittedSize = C.calculateCapSize(cm);

    try {
      const res = await fetch('/api/customer/profile', {
        method: 'PUT',
        headers: await C.getCustomerAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          uid: state.currentUser.uid,
          phone: phone ? phone.trim() : '',
          dni: dni ? dni.trim() : '',
          fitProfile: {
            headCircumferenceCm: cm ? Number(cm) : null,
            preferredStyles: selectedStyles,
            fittedSize
          }
        })
      });

      const data = await res.json();
      if (data.ok) {
        state.userProfile = data.user;
        if (window.showToast) window.showToast('¡Medidas de calce guardadas con éxito!');
        C.renderAccountModalContent();
      }
    } catch (err) {
      alert('Error guardando medidas: ' + err.message);
    }
  }

  // ── Pestaña 2: Mis Selfies del Probador Virtual (Base Selfies) ──
  function renderSelfiesTab({ selfies }) {
    return `
      <div class="selfies-section">
        <div class="selfies-header-desc">
          <p>
            Tus selfies validadas se guardan en tu <strong>CapFit ID</strong> para que puedas probarte cualquier gorra en 1 solo clic en todas las tiendas, sin tener que volver a sacarte fotos.
          </p>
          <div class="selfies-cta-row">
            <label class="btn-upload-selfie">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width:16px;height:16px"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>
              <span>Subir Nueva Selfie</span>
              <input type="file" accept="image/*" style="display:none;" onchange="window.CapfitCustomer.handleUploadSelfie(event)">
            </label>
            <button class="btn-camera-selfie" onclick="window.CapfitCustomer.openCameraForSelfie()">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width:16px;height:16px"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/></svg>
              <span>Usar Cámara</span>
            </button>
          </div>
        </div>

        <div id="selfie-upload-loader" style="display:none;padding:16px;text-align:center;font-size:0.9rem;color:#475569;">
          ⏳ Validando y comprimiendo rostro para IA...
        </div>

        ${selfies.length === 0 ? `
          <div class="empty-state-card">
            <div class="empty-icon">🤳</div>
            <h4>No tenés selfies guardadas todavía</h4>
            <p>Subí una foto frontal de tu rostro bien iluminada para empezar a probar gorras al instante.</p>
          </div>
        ` : `
          <div class="selfies-grid">
            ${selfies.map((s, i) => `
              <div class="selfie-card ${s.isDefault ? 'default' : ''}">
                <div class="selfie-img-wrap">
                  <img src="${C.escapeHtml(s.imageUrl)}" alt="Selfie ${i + 1}">
                  ${s.isDefault ? `<span class="selfie-badge-default">Predeterminada</span>` : ''}
                </div>
                <div class="selfie-actions">
                  <button class="btn-use-tryon" onclick="window.CapfitCustomer.useSelfieInTryOn('${s.id}')">
                    Probar ahora →
                  </button>
                  <button class="btn-icon-del" onclick="window.CapfitCustomer.deleteSelfie('${s.id}')" title="Eliminar selfie">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
                  </button>
                </div>
              </div>
            `).join('')}
          </div>
        `}
      </div>
    `;
  }

  function readFileAsDataUrl(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
  }

  async function handleUploadSelfie(e) {
    const file = e.target.files && e.target.files[0];
    if (!file) return;

    const loader = document.getElementById('selfie-upload-loader');
    if (loader) loader.style.display = 'block';

    try {
      let compressedDataUrl;
      if (window.compressImageFile) {
        compressedDataUrl = await window.compressImageFile(file, 900, 0.85);
      } else {
        compressedDataUrl = await readFileAsDataUrl(file);
      }

      if (window.detectFaceInImage) {
        const faceRes = await window.detectFaceInImage(compressedDataUrl);
        if (faceRes && faceRes.detected === false) {
          if (!confirm('No detectamos un rostro claramente centrado en la imagen. ¿Deseás guardarla de todas formas?')) {
            if (loader) loader.style.display = 'none';
            return;
          }
        }
      }

      const res = await fetch('/api/customer/selfies', {
        method: 'POST',
        headers: await C.getCustomerAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          uid: state.currentUser.uid,
          selfie: {
            id: `selfie_${Date.now()}`,
            imageUrl: compressedDataUrl,
            isDefault: true
          }
        })
      });

      const data = await res.json();
      if (data.ok) {
        state.userProfile.baseSelfies = data.baseSelfies;
        if (window.showToast) window.showToast('¡Selfie guardada en tu CapFit ID!');
        C.updateTryOnQuickSelfies();
        C.renderAccountModalContent();
      }
    } catch (err) {
      alert('Error al guardar selfie: ' + err.message);
    } finally {
      if (loader) loader.style.display = 'none';
    }
  }

  function openCameraForSelfie() {
    C.closeAccountModal();
    if (window.navigateToView) window.navigateToView('probador');
    if (window.startCamera) window.startCamera();
  }

  async function deleteSelfie(selfieId) {
    if (!confirm('¿Seguro que deseás eliminar esta selfie?')) return;
    try {
      const res = await fetch('/api/customer/selfies', {
        method: 'DELETE',
        headers: await C.getCustomerAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ uid: state.currentUser.uid, selfieId })
      });
      const data = await res.json();
      if (data.ok) {
        state.userProfile.baseSelfies = data.baseSelfies;
        C.updateTryOnQuickSelfies();
        C.renderAccountModalContent();
      }
    } catch (err) {
      alert('Error eliminando selfie: ' + err.message);
    }
  }

  Object.assign(C, {
    renderAuthModal,
    setTab,
    goToBackoffice,
    renderTabContent,
    renderFitProfileTab,
    onCmInputChange,
    saveFitProfileForm,
    renderSelfiesTab,
    handleUploadSelfie,
    openCameraForSelfie,
    deleteSelfie
  });
})();
