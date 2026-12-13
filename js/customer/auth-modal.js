/**
 * CAPFIT ID — Account Modal Shell & Unauthenticated Login / Registration Flow
 */

(() => {
  'use strict';

  const C = window._CapfitCustomer;
  const { state } = C;

  function openAccountModal(initialTab = null) {
    if (initialTab) state.activeTab = initialTab;

    let modal = document.getElementById('capfit-account-modal');
    if (!modal) {
      createAccountModalDom();
      modal = document.getElementById('capfit-account-modal');
    }

    renderAccountModalContent();
    modal.classList.add('active');
    document.body.style.overflow = 'hidden';
  }

  function closeAccountModal() {
    const modal = document.getElementById('capfit-account-modal');
    if (modal) {
      modal.classList.remove('active');
      document.body.style.overflow = '';
    }
  }

  function refreshAccountModalIfOpen() {
    const modal = document.getElementById('capfit-account-modal');
    if (modal && modal.classList.contains('active')) {
      renderAccountModalContent();
    }
  }

  function createAccountModalDom() {
    const backdrop = document.createElement('div');
    backdrop.id = 'capfit-account-modal';
    backdrop.className = 'capfit-modal-backdrop';
    backdrop.innerHTML = `
      <div class="capfit-modal-card" role="dialog" aria-modal="true">
        <button class="capfit-modal-close" onclick="window.CapfitCustomer.closeAccountModal()" aria-label="Cerrar modal">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
        </button>
        <div id="capfit-modal-inner" class="capfit-modal-inner"></div>
      </div>
    `;

    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) closeAccountModal();
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && backdrop.classList.contains('active')) {
        closeAccountModal();
      }
    });

    document.body.appendChild(backdrop);
  }

  function renderAccountModalContent() {
    const container = document.getElementById('capfit-modal-inner');
    if (!container) return;

    if (!state.currentUser) {
      renderUnauthModal(container);
    } else if (C.renderAuthModal) {
      C.renderAuthModal(container);
    }
  }

  function renderUnauthModal(container) {
    container.innerHTML = `
      <div class="capfit-auth-box">
        <div class="capfit-id-badge">
          <span class="capfit-id-logo">CAP<span>FIT</span> ID</span>
          <span class="capfit-id-tag">Pase Global</span>
        </div>

        <h2 class="capfit-modal-title">Tu identidad única para todas las tiendas</h2>
        <p class="capfit-modal-sub">
          Guardá tu talle de gorra, tus selfies del probador con IA y tus direcciones para comprar y probar en 1 solo clic.
        </p>

        <div class="capfit-auth-tabs">
          <button id="auth-tab-login" class="capfit-auth-tab active" onclick="window.CapfitCustomer.switchAuthMode('login')">Iniciar Sesión</button>
          <button id="auth-tab-register" class="capfit-auth-tab" onclick="window.CapfitCustomer.switchAuthMode('register')">Crear Cuenta</button>
        </div>

        <div class="capfit-auth-actions">
          <button class="btn-google-auth" onclick="window.CapfitCustomer.handleGoogleAuth()">
            <svg viewBox="0 0 24 24" class="google-icon" style="width:18px;height:18px">
              <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/>
              <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/>
              <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"/>
              <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"/>
            </svg>
            <span>Continuar con Google</span>
          </button>

          <div class="capfit-divider">
            <span>o con tu correo electrónico</span>
          </div>

          <form id="capfit-email-form" onsubmit="window.CapfitCustomer.handleEmailAuth(event)">
            <div class="capfit-form-field">
              <label for="auth-email">Correo Electrónico</label>
              <input type="email" id="auth-email" placeholder="tu@email.com" required autocomplete="email">
            </div>

            <div class="capfit-form-field">
              <label for="auth-password">Contraseña</label>
              <input type="password" id="auth-password" placeholder="••••••••" required autocomplete="current-password">
            </div>

            <div id="auth-extra-fields" style="display:none;">
              <div class="capfit-form-field">
                <label for="auth-name">Nombre y Apellido</label>
                <input type="text" id="auth-name" placeholder="Ej: Lucas Gómez" autocomplete="name">
              </div>
            </div>

            <div id="auth-error-box" class="capfit-error-alert" style="display:none;"></div>

            <button type="submit" id="btn-submit-auth" class="btn-capfit-primary">
              Iniciar Sesión
            </button>
          </form>

          <div class="capfit-auth-footer">
            <span class="auth-helper-text">
              ¿Sos dueño de una tienda? Iniciá sesión con tu email de administrador para acceder a tu panel automáticamente.
            </span>
          </div>
        </div>
      </div>
    `;
  }

  function switchAuthMode(mode) {
    state.authMode = mode;
    const loginTab = document.getElementById('auth-tab-login');
    const registerTab = document.getElementById('auth-tab-register');
    const extraFields = document.getElementById('auth-extra-fields');
    const submitBtn = document.getElementById('btn-submit-auth');
    const errorBox = document.getElementById('auth-error-box');

    if (errorBox) errorBox.style.display = 'none';

    if (mode === 'register') {
      if (loginTab) loginTab.classList.remove('active');
      if (registerTab) registerTab.classList.add('active');
      if (extraFields) extraFields.style.display = 'block';
      if (submitBtn) submitBtn.textContent = 'Crear mi CapFit ID';
    } else {
      if (loginTab) loginTab.classList.add('active');
      if (registerTab) registerTab.classList.remove('active');
      if (extraFields) extraFields.style.display = 'none';
      if (submitBtn) submitBtn.textContent = 'Iniciar Sesión';
    }
  }

  async function handleGoogleAuth() {
    const errorBox = document.getElementById('auth-error-box');
    if (errorBox) errorBox.style.display = 'none';

    try {
      if (!window.CapfitAuth || typeof window.CapfitAuth.signInWithGoogle !== 'function') {
        throw new Error('Servicio de autenticación no inicializado.');
      }
      const user = await window.CapfitAuth.signInWithGoogle();
      await C.syncCustomerSession(user);
      if (window.showToast) window.showToast(`¡Bienvenido, ${user.displayName || 'Comprador'}!`);
      closeAccountModal();
    } catch (err) {
      if (errorBox) {
        errorBox.textContent = err.message || 'Error al iniciar sesión con Google';
        errorBox.style.display = 'block';
      }
    }
  }

  async function handleEmailAuth(e) {
    e.preventDefault();
    const emailEl = document.getElementById('auth-email');
    const passEl = document.getElementById('auth-password');
    const nameEl = document.getElementById('auth-name');
    const errorBox = document.getElementById('auth-error-box');
    const submitBtn = document.getElementById('btn-submit-auth');

    const email = emailEl ? emailEl.value.trim() : '';
    const pass = passEl ? passEl.value : '';
    const name = nameEl ? nameEl.value.trim() : '';

    if (!email || !pass) return;

    if (errorBox) errorBox.style.display = 'none';
    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.textContent = 'Procesando...';
    }

    try {
      if (!window.CapfitAuth) throw new Error('Servicio de autenticación no inicializado.');

      let user;
      if (state.authMode === 'register') {
        user = await window.CapfitAuth.registerWithEmail(email, pass);
        if (name && user && typeof window.CapfitAuth.updateUserProfile === 'function') {
          try {
            await window.CapfitAuth.updateUserProfile(user, { displayName: name });
          } catch (_) {}
        }
      } else {
        user = await window.CapfitAuth.signInWithEmail(email, pass);
      }

      await C.syncCustomerSession(user);
      if (window.showToast) window.showToast(`¡Hola, ${user.displayName || email}!`);
      closeAccountModal();
    } catch (err) {
      if (errorBox) {
        errorBox.textContent = err.message || 'Error en la autenticación';
        errorBox.style.display = 'block';
      }
    } finally {
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.textContent = state.authMode === 'register' ? 'Crear mi CapFit ID' : 'Iniciar Sesión';
      }
    }
  }

  Object.assign(C, {
    openAccountModal,
    closeAccountModal,
    refreshAccountModalIfOpen,
    createAccountModalDom,
    renderAccountModalContent,
    renderUnauthModal,
    switchAuthMode,
    handleGoogleAuth,
    handleEmailAuth
  });
})();
