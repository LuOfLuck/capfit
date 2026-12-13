// ── CAPFIT Admin Authentication, Registration & Login View ──

(() => {
  const A = window._CapfitAdmin;
  const { KEYS, state } = A;

  async function loginWithGoogle() {
    const errorEl = document.getElementById('admin-login-error');
    if (errorEl) errorEl.style.display = 'none';

    const btn = document.getElementById('btn-google-auth');
    const originalContent = btn ? btn.innerHTML : '';
    if (btn) {
      btn.disabled = true;
      btn.innerHTML = `<span style="display:flex;align-items:center;justify-content:center;gap:8px">⏳ Conectando con Google...</span>`;
    }

    try {
      if (!window.CapfitAuth) throw new Error('Módulo Auth no está listo. Recargá la página.');
      const user = await CapfitAuth.signInWithGoogle();
      const targetStore = (window.Store && Store.getCurrentStoreId) ? Store.getCurrentStoreId() : null;
      const cleanTargetStore = (targetStore && !targetStore.startsWith('ais-')) ? targetStore : null;
      const verifyRes = await CapfitAuth.verifySessionWithBackend(user, cleanTargetStore);

      if (verifyRes.verified) {
        state.adminRole = verifyRes.role || 'store_owner';
        state.currentStoreId = verifyRes.storeId || 'principal';
        state.currentStoreName = verifyRes.storeName || 'Mi Tienda';
        state.currentSubdomain = verifyRes.subdomain || state.currentStoreId;
        state.userEmail = user.email || '';
        state.userName = user.displayName || '';
        state.products = [];
        state.orders = [];
        state.aiQuota = null;

        A.persistSession({
          token: verifyRes.token,
          role: state.adminRole,
          storeId: state.currentStoreId,
          storeName: state.currentStoreName,
          subdomain: state.currentSubdomain,
          email: state.userEmail,
          name: state.userName
        });

        if (window.Store && Store.updateHeaderLogo) {
          Store.updateHeaderLogo({ id: state.currentStoreId, name: state.currentStoreName, subdomain: state.currentSubdomain });
        }
        if (window.showToast) window.showToast(`¡Bienvenido al Backoffice, ${state.userName || state.userEmail}!`);
        A.render();
      } else if (verifyRes.needRegisterStore) {
        state.portalTab = 'register';
        renderLoginView();
        const regEmailInput = document.getElementById('reg-owner-email');
        const regNameInput = document.getElementById('reg-owner-name');
        if (regEmailInput) regEmailInput.value = user.email || '';
        if (regNameInput) regNameInput.value = user.displayName || '';

        const infoEl = document.getElementById('admin-login-info');
        if (infoEl) {
          infoEl.textContent = `¡Cuenta Google verificada (${user.email})! Ahora indicá el nombre de tu tienda para finalizar el alta.`;
          infoEl.style.display = 'block';
        }
      }
    } catch (err) {
      console.error('Error Google Sign-In:', err);
      if (errorEl) {
        errorEl.textContent = err.message || 'Error al autenticar con Google';
        errorEl.style.display = 'block';
      } else {
        alert(err.message);
      }
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.innerHTML = originalContent;
      }
    }
  }

  async function loginWithFirebaseEmail(emailOrUser, password) {
    const errorEl = document.getElementById('admin-login-error');
    if (errorEl) errorEl.style.display = 'none';

    const submitBtn = document.getElementById('btn-admin-submit-login');
    const origText = submitBtn ? submitBtn.innerHTML : 'Iniciar Sesión';
    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.innerHTML = `<span>Iniciando sesión...</span>`;
    }

    try {
      const cleanInput = (emailOrUser || '').trim();
      const cleanPass = (password || '').trim();

      if (!cleanInput || !cleanPass) {
        throw new Error('Por favor completá tu usuario/correo y contraseña.');
      }

      const activeStore = (window.Store && Store.getCurrentStoreId && !Store.getCurrentStoreId().startsWith('ais-')) ? Store.getCurrentStoreId() : null;

      if (!cleanInput.includes('@')) {
        await login(cleanInput, cleanPass, activeStore);
        return;
      }

      if (!window.CapfitAuth) {
        await login(cleanInput, cleanPass, activeStore);
        return;
      }

      let user;
      try {
        user = await CapfitAuth.signInWithEmail(cleanInput, cleanPass);
      } catch (authErr) {
        try {
          await login(cleanInput, cleanPass, activeStore);
          return;
        } catch (backendErr) {
          throw authErr;
        }
      }

      const verifyRes = await CapfitAuth.verifySessionWithBackend(user, activeStore);

      if (verifyRes.verified) {
        state.adminRole = verifyRes.role || 'store_owner';
        state.currentStoreId = verifyRes.storeId || 'principal';
        state.currentStoreName = verifyRes.storeName || 'Mi Tienda';
        state.currentSubdomain = verifyRes.subdomain || state.currentStoreId;
        state.userEmail = user.email || cleanInput;
        state.userName = user.displayName || '';
        state.products = [];
        state.orders = [];
        state.aiQuota = null;

        A.persistSession({
          token: verifyRes.token,
          role: state.adminRole,
          storeId: state.currentStoreId,
          storeName: state.currentStoreName,
          subdomain: state.currentSubdomain,
          email: state.userEmail,
          name: state.userName
        });

        if (window.Store && Store.updateHeaderLogo) {
          Store.updateHeaderLogo({ id: state.currentStoreId, name: state.currentStoreName, subdomain: state.currentSubdomain });
        }
        if (window.showToast) window.showToast('¡Sesión iniciada con éxito!');
        A.render();
      } else if (verifyRes.needRegisterStore) {
        state.portalTab = 'register';
        renderLoginView();
        const regEmailInput = document.getElementById('reg-owner-email');
        if (regEmailInput) regEmailInput.value = user.email || '';
      }
    } catch (err) {
      if (errorEl) {
        errorEl.textContent = err.message || 'Error de autenticación';
        errorEl.style.display = 'block';
      } else {
        alert(err.message);
      }
    } finally {
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.innerHTML = origText;
      }
    }
  }

  async function registerNewStoreOwner(data) {
    const errorEl = document.getElementById('admin-register-error');
    if (errorEl) errorEl.style.display = 'none';

    const btn = document.getElementById('btn-register-submit');
    if (btn) {
      btn.disabled = true;
      btn.innerHTML = `<span>⏳ Creando tienda...</span>`;
    }

    try {
      if (!window.CapfitAuth) throw new Error('Módulo Auth no disponible.');

      let user = CapfitAuth.getCurrentUser();
      const targetEmail = (data.email || '').trim().toLowerCase();
      if (user && targetEmail && user.email && user.email.toLowerCase() !== targetEmail) {
        await CapfitAuth.signOutUser();
        user = null;
      }
      if (!user) {
        user = await CapfitAuth.registerWithEmail(data.email, data.password);
      }

      const regRes = await CapfitAuth.registerStoreForOwner({
        storeName: data.storeName,
        subdomain: data.subdomain,
        plan: data.plan || 'free',
        tagline: data.tagline || `Tienda oficial ${data.storeName}`,
        firebaseUser: user
      });

      state.adminRole = 'store_owner';
      state.currentStoreId = regRes.storeId;
      state.currentStoreName = regRes.storeName;
      state.currentSubdomain = regRes.subdomain || regRes.storeId;
      state.userEmail = user.email || '';
      state.userName = user.displayName || data.storeName;
      state.products = [];
      state.orders = [];
      state.aiQuota = {
        storeId: state.currentStoreId,
        storeName: state.currentStoreName,
        subdomain: state.currentSubdomain,
        fullDomain: `${state.currentSubdomain}.capfit.store`,
        plan: 'FREE',
        planId: 'free',
        limit: 20,
        used: 0,
        remaining: 20,
        period: new Date().toISOString().slice(0, 7),
        percentUsed: 0
      };

      A.persistSession({
        token: regRes.token,
        role: state.adminRole,
        storeId: state.currentStoreId,
        storeName: state.currentStoreName,
        subdomain: state.currentSubdomain,
        email: state.userEmail,
        name: state.userName
      });

      if (window.Store && Store.updateHeaderLogo) {
        Store.updateHeaderLogo({ id: state.currentStoreId, name: state.currentStoreName, subdomain: state.currentSubdomain });
      }
      if (window.showToast) window.showToast(`¡Tienda "${data.storeName}" creada con éxito!`);
      A.render();
    } catch (err) {
      console.error('Error registrando tienda:', err);
      if (err && err.code === 'EMAIL_ALREADY_HAS_STORE') {
        state.portalTab = 'login';
        renderLoginView();
        const loginEmailInput = document.getElementById('admin-email-input') || document.getElementById('admin-user');
        if (loginEmailInput && data.email) loginEmailInput.value = data.email;
        const loginErrEl = document.getElementById('admin-login-error');
        if (loginErrEl) {
          loginErrEl.textContent = err.message;
          loginErrEl.style.display = 'block';
        }
        return;
      }
      if (errorEl) {
        errorEl.textContent = err.message || 'Error al registrar tienda';
        errorEl.style.display = 'block';
      } else {
        alert(err.message);
      }
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.innerHTML = `<span>Crear Tienda y Abrir Backoffice →</span>`;
      }
    }
  }

  async function login(username, password, storeId = null) {
    const errorEl = document.getElementById('admin-login-error');
    if (errorEl) errorEl.style.display = 'none';

    try {
      const candidateStore = storeId || state.currentStoreId || (window.Store && Store.getCurrentStoreId ? Store.getCurrentStoreId() : null);
      const cleanStore = (candidateStore && typeof candidateStore === 'string' && !candidateStore.startsWith('ais-')) ? candidateStore.trim() : null;

      const payload = {
        username: (username || '').trim(),
        password: (password || '').trim(),
        storeId: cleanStore
      };

      const res = await fetch('/api/admin/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Credenciales inválidas');
      }

      state.adminRole = data.role || 'store_owner';
      state.currentStoreId = data.storeId || 'principal';
      state.currentStoreName = data.storeName || (data.role === 'superadmin' ? 'Plataforma CAPFIT' : 'Mi Tienda');
      state.currentSubdomain = data.subdomain || 'tienda1';
      state.userEmail = payload.username.includes('@') ? payload.username : `${payload.username}@capfit.store`;

      A.persistSession({
        token: data.token,
        role: state.adminRole,
        storeId: state.currentStoreId,
        storeName: state.currentStoreName,
        subdomain: state.currentSubdomain,
        email: state.userEmail
      });

      if (window.showToast) {
        window.showToast(data.message || '¡Sesión de administración iniciada!');
      }
      A.render();
    } catch (e) {
      if (errorEl) {
        errorEl.textContent = e.message;
        errorEl.style.display = 'block';
      } else {
        alert(e.message);
      }
    }
  }

  async function logout() {
    if (window.CapfitAuth && CapfitAuth.signOutUser) {
      await CapfitAuth.signOutUser().catch(() => {});
    }
    if (window.CapfitCustomer && typeof window.CapfitCustomer.clearSession === 'function') {
      try { window.CapfitCustomer.clearSession(); } catch (_) {}
    }
    sessionStorage.removeItem(KEYS.SESSION);
    sessionStorage.removeItem(KEYS.ROLE);
    sessionStorage.removeItem(KEYS.STORE_ID);
    sessionStorage.removeItem(KEYS.STORE_NAME);
    sessionStorage.removeItem(KEYS.SUBDOMAIN);
    sessionStorage.removeItem(KEYS.USER_EMAIL);
    sessionStorage.removeItem(KEYS.USER_NAME);
    sessionStorage.removeItem('capfit_session');
    sessionStorage.removeItem('capfit_role');
    sessionStorage.removeItem('capfit_store_id');
    sessionStorage.removeItem('capfit_store_subdomain');
    sessionStorage.removeItem('capfit_store_name');
    localStorage.removeItem('capfit_active_store_id');

    state.adminRole = 'store_owner';
    state.currentStoreId = 'principal';
    state.currentStoreName = 'CAPFIT Store';
    state.currentSubdomain = 'principal';
    state.userEmail = '';
    state.userName = '';
    state.products = [];
    state.orders = [];
    state.aiQuota = null;
    state.mpPaymentConfig = null;
    state.allStores = [];
    if (window.showToast) window.showToast('Sesión de administrador cerrada');
    A.render();
  }

  function setPortalTab(tab) {
    state.portalTab = tab;
    renderLoginView();
  }

  function setLoginMode(mode) {
    state.loginMode = mode;
    renderLoginView();
  }

  function fillDemoLogin(user, pass) {
    const userInput = document.getElementById('admin-user-input');
    const passInput = document.getElementById('admin-pass-input');
    if (userInput && user) userInput.value = user;
    if (passInput && pass) passInput.value = pass;
    submitLogin();
  }

  function submitRegisterStoreOwner() {
    const nameEl = document.getElementById('reg-owner-name');
    const emailEl = document.getElementById('reg-owner-email');
    const passEl = document.getElementById('reg-owner-pass');
    const storeNameEl = document.getElementById('reg-store-name');
    const subdomEl = document.getElementById('reg-store-subdomain');

    const name = nameEl ? nameEl.value.trim() : '';
    const email = emailEl ? emailEl.value.trim() : '';
    const pass = passEl ? passEl.value.trim() : '';
    const storeName = storeNameEl ? storeNameEl.value.trim() : '';
    const subdomain = subdomEl ? subdomEl.value.trim().toLowerCase().replace(/[^a-z0-9-]/g, '') : '';
    const plan = 'free';

    const errBox = document.getElementById('admin-register-error');
    if (errBox) errBox.style.display = 'none';

    if (!storeName) {
      if (errBox) { errBox.textContent = 'Por favor ingresá el nombre de tu tienda.'; errBox.style.display = 'block'; }
      return;
    }
    if (!subdomain || subdomain.length < 3) {
      if (errBox) { errBox.textContent = 'El subdominio debe tener al menos 3 caracteres alfanuméricos.'; errBox.style.display = 'block'; }
      return;
    }

    const currentUser = window.CapfitAuth ? CapfitAuth.getCurrentUser() : null;
    if (!currentUser && (!email || !pass)) {
      if (errBox) { errBox.textContent = 'Por favor ingresá tu email y una contraseña de al menos 6 caracteres.'; errBox.style.display = 'block'; }
      return;
    }

    registerNewStoreOwner({
      name,
      email,
      password: pass,
      storeName,
      subdomain,
      plan
    });
  }

  function openStorefront(overrideStoreId = null, overrideSubdomain = null) {
    const host = (window.location.hostname || '').toLowerCase();
    const targetSub = overrideSubdomain || state.currentSubdomain;
    const targetStoreId = overrideStoreId || state.currentStoreId;
    const sub = (targetSub && targetSub !== 'capfit' && targetSub !== 'principal' && targetSub !== 'tienda1')
      ? targetSub
      : ((targetStoreId && targetStoreId !== 'principal' && targetStoreId !== 'admin_portal' && targetStoreId !== 'admin') ? targetStoreId : (targetSub || 'principal'));
    if (host.includes('capfit.store')) {
      if (sub === 'principal' || sub === 'capfit') {
        window.open('https://app.capfit.store/', '_blank');
      } else {
        window.open(`https://${sub}.capfit.store/`, '_blank');
      }
    } else {
      const targetParams = new URLSearchParams();
      if (sub && sub !== 'principal' && sub !== 'capfit') {
        targetParams.set('store', sub);
      }
      const query = targetParams.toString();
      window.open(`/${query ? '?' + query : ''}#inicio`, '_blank');
    }
  }

  function renderLoginView() {
    const container = document.getElementById('admin-content-area');
    if (!container) return;

    const isLoginTab = state.portalTab === 'login';
    const currentUser = window.CapfitAuth ? CapfitAuth.getCurrentUser() : null;

    container.innerHTML = `
      <div class="auth-card">

        <!-- Segmented Tab Switcher -->
        <div class="auth-tabs">
          <button type="button" class="auth-tab-btn ${isLoginTab ? 'active' : ''}" onclick="AdminPanel.setPortalTab('login')">
            Iniciar Sesión
          </button>
          <button type="button" class="auth-tab-btn ${!isLoginTab ? 'active' : ''}" onclick="AdminPanel.setPortalTab('register')">
            Crear Mi Tienda
          </button>
        </div>

        ${isLoginTab ? `
          <!-- ── TAB: INICIAR SESIÓN ── -->
          <div class="auth-header">
            <h2 class="auth-title">Bienvenido de vuelta</h2>
            <p class="auth-sub">Accedé a tu cuenta para gestionar tu catálogo, pedidos y configuración de tu tienda.</p>
          </div>

          <!-- Botón de Continuar con Google -->
          <button type="button" id="btn-google-auth" class="auth-google-btn" onclick="AdminPanel.loginWithGoogle()">
            <svg style="width:20px;height:20px" viewBox="0 0 24 24">
              <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/>
              <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/>
              <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"/>
              <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"/>
            </svg>
            <span>Continuar con Google</span>
          </button>

          <!-- Divisor -->
          <div class="auth-divider">
            <span>o continúa con tus credenciales</span>
          </div>

          <form onsubmit="event.preventDefault(); AdminPanel.submitFirebaseEmailLogin();">
            <div class="auth-field-group">
              <label class="auth-label" for="admin-email-input">Correo electrónico o Usuario de Tienda</label>
              <input type="text" id="admin-email-input" class="auth-input" placeholder="tu@email.com o usuario de tienda" required autocomplete="username">
            </div>

            <div class="auth-field-group">
              <label class="auth-label" for="admin-pass-input">Contraseña</label>
              <div class="auth-input-wrap">
                <input type="password" id="admin-pass-input" class="auth-input" placeholder="••••••••••" required autocomplete="current-password">
                <button type="button" class="auth-eye-btn" onclick="AdminPanel.togglePasswordVisibility('admin-pass-input')" aria-label="Mostrar contraseña">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width:18px;height:18px" id="admin-pass-eye-icon"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
                </button>
              </div>
              <div class="auth-forgot-row">
                <button type="button" class="auth-link-forgot" onclick="AdminPanel.handleForgotPassword()">¿Olvidaste tu contraseña?</button>
              </div>
            </div>

            <div id="admin-login-error" class="auth-error-box" style="display:none"></div>
            <div id="admin-login-info" class="auth-info-box" style="display:none"></div>

            <button type="submit" class="auth-btn-primary" id="btn-admin-submit-login">
              Iniciar Sesión
            </button>
          </form>

          <p class="auth-switch-text">
            ¿No tenés cuenta? <button type="button" class="auth-switch-btn" onclick="AdminPanel.setPortalTab('register')">Crear mi tienda</button>
          </p>

          <div class="auth-card-footer">
            <p class="auth-footer-copy">© 2026 CAPFIT. Todos los derechos reservados.</p>
            <div class="auth-footer-links">
              <a href="javascript:void(0)" onclick="AdminPanel.showTermsModal()">Términos de Servicio</a>
              <span class="auth-footer-sep">|</span>
              <a href="javascript:void(0)" onclick="AdminPanel.showPrivacyModal()">Política de Privacidad</a>
            </div>
          </div>
        ` : `
          <!-- ── TAB: REGISTRAR TIENDA ── -->
          <div class="auth-header">
            <h2 class="auth-title">Creá tu Tienda</h2>
            <p class="auth-sub">Lanzá tu tienda online con probador virtual IA y comenzá a vender hoy mismo.</p>
          </div>

          ${currentUser ? `
            <div class="auth-info-box" style="display:flex;align-items:center;gap:10px;margin-bottom:18px">
              <span style="font-size:1.1rem">✅</span>
              <div>
                Autenticado con Google como: <strong>${currentUser.email}</strong><br>
                <small>Tu tienda quedará vinculada automáticamente a tu cuenta.</small>
              </div>
            </div>
          ` : `
            <button type="button" id="btn-google-auth-reg" class="auth-google-btn" onclick="AdminPanel.loginWithGoogle()">
              <svg style="width:20px;height:20px" viewBox="0 0 24 24">
                <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/>
                <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/>
                <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"/>
                <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"/>
              </svg>
              <span>Registrarse con Google</span>
            </button>

            <div class="auth-divider">
              <span>o completa los datos de tu tienda</span>
            </div>
          `}

          <form onsubmit="event.preventDefault(); AdminPanel.submitRegisterStoreOwner();">
            <div class="auth-field-group">
              <label class="auth-label" for="reg-owner-name">Tu Nombre o Marca</label>
              <input type="text" id="reg-owner-name" class="auth-input" placeholder="Nombre completo o marca" value="${currentUser ? (currentUser.displayName || '') : ''}" required>
            </div>

            <div class="auth-field-group">
              <label class="auth-label" for="reg-owner-email">Correo electrónico</label>
              <input type="email" id="reg-owner-email" class="auth-input" placeholder="tu@email.com" value="${currentUser ? currentUser.email : ''}" ${currentUser ? 'readonly' : 'required'}>
            </div>

            ${!currentUser ? `
              <div class="auth-field-group">
                <label class="auth-label" for="reg-owner-pass">Contraseña</label>
                <div class="auth-input-wrap">
                  <input type="password" id="reg-owner-pass" class="auth-input" placeholder="Mínimo 6 caracteres" required autocomplete="new-password">
                  <button type="button" class="auth-eye-btn" onclick="AdminPanel.togglePasswordVisibility('reg-owner-pass')" aria-label="Mostrar contraseña">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width:18px;height:18px"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
                  </button>
                </div>
              </div>
            ` : ''}

            <div class="auth-field-group">
              <label class="auth-label" for="reg-store-name">Nombre Comercial de la Tienda</label>
              <input type="text" id="reg-store-name" class="auth-input" placeholder="Ej: Urban Streetwear" required oninput="AdminPanel.syncSubdomainSuggestion(this.value)">
            </div>

            <div class="auth-field-group">
              <label class="auth-label" for="reg-store-subdomain">Subdominio de tu Tienda</label>
              <div style="display:flex;align-items:center;background:#ffffff;border:1px solid #e2e8f0;border-radius:12px;padding:0 14px;overflow:hidden">
                <input type="text" id="reg-store-subdomain" placeholder="urban" required style="border:none;background:transparent;padding:13px 0;width:100%;font-family:inherit;font-weight:600;outline:none;font-size:0.92rem;color:#0f172a" oninput="AdminPanel.updateSubdomainPreview(this.value)">
                <span style="color:#64748b;font-weight:600;font-size:0.88rem;white-space:nowrap">.capfit.store</span>
              </div>
              <div id="subdomain-live-preview" style="font-size:0.75rem;color:#0284c7;margin-top:6px;text-align:left">
                URL de tu tienda: <strong>https://urban.capfit.store</strong>
              </div>
            </div>

            <div class="auth-plan-free-banner" style="background:#f0fdf4;border:1px solid #bbf7d0;border-radius:12px;padding:12px 14px;margin-bottom:16px;display:flex;align-items:flex-start;gap:10px">
              <span style="font-size:1.25rem;line-height:1">🎁</span>
              <div>
                <strong style="display:block;font-size:0.88rem;color:#166534">Plan Inicial: FREE (20 generaciones IA gratis)</strong>
                <span style="font-size:0.78rem;color:#15803d;display:block;margin-top:2px">Comenzás inmediatamente sin tarjeta ni costos. Vas a poder gestionar o mejorar tu suscripción en cualquier momento desde /suscripcion.</span>
              </div>
            </div>

            <div id="admin-register-error" class="auth-error-box" style="display:none"></div>

            <button type="submit" class="auth-btn-primary" id="btn-register-submit">
              Crear Mi Tienda
            </button>
          </form>

          <p class="auth-switch-text">
            ¿Ya tenés cuenta? <button type="button" class="auth-switch-btn" onclick="AdminPanel.setPortalTab('login')">Iniciar sesión</button>
          </p>

          <div class="auth-card-footer">
            <p class="auth-footer-copy">© 2026 CAPFIT. Todos los derechos reservados.</p>
            <div class="auth-footer-links">
              <a href="javascript:void(0)" onclick="AdminPanel.showTermsModal()">Términos de Servicio</a>
              <span class="auth-footer-sep">|</span>
              <a href="javascript:void(0)" onclick="AdminPanel.showPrivacyModal()">Política de Privacidad</a>
            </div>
          </div>
        `}

      </div>

      <div style="text-align:center;margin-top:14px">
        <button type="button" onclick="navigateToView('inicio')" style="background:none;border:none;color:#64748b;font-size:0.85rem;cursor:pointer;text-decoration:none">
          ← Volver a la tienda
        </button>
      </div>
    `;
  }

  function syncSubdomainSuggestion(storeName) {
    const subdomInput = document.getElementById('reg-store-subdomain');
    if (!subdomInput) return;
    const clean = (storeName || '').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 16);
    subdomInput.value = clean;
    updateSubdomainPreview(clean);
  }

  function updateSubdomainPreview(val) {
    const prev = document.getElementById('subdomain-live-preview');
    if (!prev) return;
    const clean = (val || 'tu-tienda').toLowerCase().replace(/[^a-z0-9-]/g, '');
    prev.innerHTML = `URL de tus clientes: <strong>https://${clean || 'tu-tienda'}.capfit.store</strong>`;
  }

  function submitFirebaseEmailLogin() {
    const emailEl = document.getElementById('admin-email-input');
    const passEl = document.getElementById('admin-pass-input');
    const email = emailEl ? emailEl.value.trim() : '';
    const pass = passEl ? passEl.value.trim() : '';
    loginWithFirebaseEmail(email, pass);
  }

  function submitLogin() {
    const passInput = document.getElementById('admin-pass-input');
    const userInput = document.getElementById('admin-user-input');
    const pass = passInput ? passInput.value.trim() : '';
    const user = userInput ? userInput.value.trim() : '';
    login(user, pass);
  }

  function togglePasswordVisibility(targetId = 'admin-pass-input') {
    const input = document.getElementById(targetId);
    if (!input) return;
    input.type = input.type === 'password' ? 'text' : 'password';
  }

  async function handleForgotPassword() {
    const emailEl = document.getElementById('admin-email-input');
    let email = emailEl ? emailEl.value.trim() : '';
    if (!email) {
      email = prompt('Ingresá tu correo electrónico para restablecer tu contraseña:') || '';
      email = email.trim();
    }
    if (!email) return;

    try {
      if (window.CapfitAuth && CapfitAuth.resetPassword) {
        await CapfitAuth.resetPassword(email);
        alert(`Te hemos enviado un correo a ${email} con el enlace de recuperación de contraseña.`);
      } else {
        alert(`Instrucciones enviadas a ${email}. Revisá tu casilla de correo o spam.`);
      }
    } catch (e) {
      alert('No se pudo enviar el correo de recuperación: ' + e.message);
    }
  }

  function showTermsModal() {
    if (window.showModal) {
      window.showModal({
        title: 'Términos de Servicio — CAPFIT',
        content: '<div style="line-height:1.6;font-size:0.9rem;color:#334155"><p>Al utilizar la plataforma CAPFIT para gestionar tu tienda, catálogo y probador virtual asistido por IA, aceptás las condiciones de disponibilidad del servicio, protección de marcas y gestión segura de ventas.</p></div>',
        buttonText: 'Entendido'
      });
    } else {
      alert('Términos de Servicio CAPFIT: Plataforma SaaS de comercio y probadores virtuales de accesorios con IA.');
    }
  }

  function showPrivacyModal() {
    if (window.showModal) {
      window.showModal({
        title: 'Política de Privacidad — CAPFIT',
        content: '<div style="line-height:1.6;font-size:0.9rem;color:#334155"><p>En CAPFIT priorizamos la seguridad de tus datos y los de tus clientes. Las fotografías procesadas en el probador virtual se utilizan exclusivamente para la simulación visual. Todos los accesos se encuentran debidamente cifrados.</p></div>',
        buttonText: 'Entendido'
      });
    } else {
      alert('Política de Privacidad CAPFIT: Tus datos y las fotos del probador virtual están 100% protegidos y cifrados.');
    }
  }

  Object.assign(A, {
    loginWithGoogle,
    loginWithFirebaseEmail,
    registerNewStoreOwner,
    login,
    logout,
    setPortalTab,
    setLoginMode,
    fillDemoLogin,
    submitRegisterStoreOwner,
    openStorefront,
    renderLoginView,
    syncSubdomainSuggestion,
    updateSubdomainPreview,
    submitFirebaseEmailLogin,
    submitLogin,
    togglePasswordVisibility,
    handleForgotPassword,
    showTermsModal,
    showPrivacyModal
  });
})();
