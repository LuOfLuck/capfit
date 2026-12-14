// ── CAPFIT Main UI & View Router ──

(() => {
  // Detección de dominio de administración (admin.capfit.store)
  function isAdminPortalDomain() {
    const host = (window.location.hostname || '').toLowerCase();
    const search = window.location.search || '';
    return (
      host === 'admin.capfit.store' ||
      host.startsWith('admin.') ||
      host === 'account.capfit.store' ||
      host.startsWith('account.') ||
      search.includes('admin=true') ||
      search.includes('subdomain=admin') ||
      search.includes('account=true') ||
      search.includes('subdomain=account')
    );
  }
  window.isAdminPortalDomain = isAdminPortalDomain;

  // Navegación unificada hacia el panel independiente admin.html
  window.goToAdminPage = function(opts = {}) {
    const host = (window.location.hostname || '').toLowerCase();
    const isCapfitDomain = host.endsWith('capfit.store');
    const isAdminDomain = host === 'admin.capfit.store' || host.startsWith('admin.') || host === 'account.capfit.store' || host.startsWith('account.');
    const base = window.__CAPFIT_BASE_PATH__ || '';

    const currentParams = new URLSearchParams(window.location.search);
    const params = new URLSearchParams();

    const explicitStore = opts.store || currentParams.get('store') || currentParams.get('tienda');
    const activeStore = explicitStore || (window.Store && typeof window.Store.getCurrentStoreId === 'function' ? window.Store.getCurrentStoreId() : '');
    if (activeStore && activeStore !== 'principal' && activeStore !== 'capfit' && activeStore !== 'admin_portal' && activeStore !== 'admin') {
      params.set('store', activeStore);
    }

    if (currentParams.get('mp_oauth')) {
      params.set('mp_oauth', currentParams.get('mp_oauth'));
      if (currentParams.get('mp_oauth_msg')) {
        params.set('mp_oauth_msg', currentParams.get('mp_oauth_msg'));
      }
    }

    if (opts.tab) params.set('tab', opts.tab);
    if (opts.section) params.set('section', opts.section);

    const query = params.toString();
    const hash = opts.hash ? (opts.hash.startsWith('#') ? opts.hash : `#${opts.hash}`) : '';

    if (isCapfitDomain && !isAdminDomain) {
      window.location.href = `https://admin.capfit.store/${query ? `?${query}` : ''}${hash}`;
      return;
    }

    window.location.href = `${base}/admin${query ? `?${query}` : ''}${hash}`;
  };

  // View Navigation Router
  window.navigateToView = function(viewName) {
    let cleanName = (viewName || '').trim().replace(/^#\/?|^[/\\]+/, '');
    if (!cleanName) cleanName = 'inicio';
    if (cleanName === 'account' || cleanName === 'portal-duenos') cleanName = 'admin';

    // Redirección al panel de administración independiente (admin.html)
    if (cleanName === 'admin') {
      window.goToAdminPage();
      return;
    }

    const views = document.querySelectorAll('.app-view');
    views.forEach(v => v.classList.remove('active-view'));

    if (cleanName === 'app') cleanName = 'probador';
    if (cleanName === 'shop' || cleanName === 'shpo') cleanName = 'inicio';
    if (cleanName === 'blog') cleanName = 'sobre-nosotros';
    if (cleanName === 'preguntas-frecuentes') cleanName = 'faq';
    if (cleanName === 'envios-y-entregas') cleanName = 'envios';
    if (cleanName === 'cambios-y-devoluciones') cleanName = 'cambios';
    if (cleanName === 'terminos-y-condiciones') cleanName = 'terminos';
    if (cleanName === 'politica-de-privacidad') cleanName = 'privacidad';
    if (cleanName === 'suscripciones' || cleanName === 'planes' || cleanName === 'pricing') cleanName = 'suscripcion';

    // El panel de suscripciones vive en admin.html y es exclusivo para administradores y dueños autenticados
    if (cleanName === 'suscripcion') {
      const isAuthAdmin = Boolean(sessionStorage.getItem('capfit_admin_auth_token') || sessionStorage.getItem('capfit_session'));
      if (isAuthAdmin) {
        window.goToAdminPage({ hash: '#suscripcion' });
        return;
      }
      cleanName = 'inicio';
    }

    let target = document.getElementById(`view-${cleanName}`);
    if (!target) {
      if (cleanName === '404' || cleanName.includes('404')) {
        target = document.getElementById('view-404');
      } else {
        target = document.getElementById('view-404') || document.getElementById('view-inicio');
        cleanName = target.id === 'view-404' ? '404' : 'inicio';
      }
    }

    if (target) {
      target.classList.add('active-view');
      window.scrollTo({ top: 0, behavior: 'smooth' });

      // Sincronizar hash para que recargas o eventos del navegador mantengan la vista correcta
      const expectedHash = cleanName === 'inicio' ? '' : `#${cleanName}`;
      if (window.location.hash !== expectedHash && (cleanName !== 'inicio' || window.location.hash)) {
        try {
          history.replaceState(null, '', expectedHash || (window.location.pathname + window.location.search));
        } catch (_) {}
      }
    }

    // Update active nav links
    document.querySelectorAll('.nav-links a').forEach(a => {
      a.classList.remove('active');
      const href = a.getAttribute('href') || '';
      if (href === `#${cleanName}` || href === `/${cleanName}`) {
        a.classList.add('active');
      }
    });

    // View specific initialization
    if (cleanName === 'carrito') {
      renderCartView();
    } else if (cleanName === 'probador') {
      updateTryOnViewUI();
    } else if (cleanName === 'sobre-nosotros') {
      if (window.SobreNosotros) window.SobreNosotros.render();
    }
  };

  // Enlace del footer o accesos administrativos
  window.handleAdminLink = function(e) {
    if (e && typeof e.preventDefault === 'function') {
      e.preventDefault();
    }
    window.goToAdminPage();
    return false;
  };

  // Navegación directa para seleccionar gorras en el catálogo
  window.irASeleccionarGorras = function(e) {
    if (e && typeof e.preventDefault === 'function') {
      e.preventDefault();
    }

    const viewInicio = document.getElementById('view-inicio');
    const estaEnInicio = viewInicio && viewInicio.classList.contains('active-view');

    // Si no estamos en la portada principal, activamos la vista de inicio
    if (!estaEnInicio && typeof window.navigateToView === 'function') {
      window.navigateToView('inicio');
    }

    // Restablecer filtros para mostrar todas las gorras disponibles
    if (window.Catalogo && typeof window.Catalogo.resetFilters === 'function') {
      window.Catalogo.resetFilters();
    }

    // Scroll suave hacia la sección de selección de gorras / catálogo
    const scrollAlCatalogo = () => {
      const catalogoEl = document.getElementById('catalogo-section');
      if (catalogoEl) {
        catalogoEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    };

    if (estaEnInicio) {
      scrollAlCatalogo();
    } else {
      setTimeout(scrollAlCatalogo, 100);
    }
  };

  // Render Cart View (Image 2 design)
  function renderCartView() {
    const items = Cart.getItems();
    const container = document.getElementById('cart-items-list');
    const summarySubtotal = document.getElementById('cart-summary-subtotal');
    const summaryTotal = document.getElementById('cart-summary-total');
    const summaryShipping = document.getElementById('cart-summary-shipping');
    const freeShippingBox = document.getElementById('cart-free-shipping-box');
    const cartItemCountEls = document.querySelectorAll('.cart-item-count');

    const totalCount = Cart.getItemCount();
    cartItemCountEls.forEach(el => el.textContent = totalCount);

    if (!container) return;

    if (items.length === 0) {
      container.innerHTML = `
        <div class="empty-cart-state" style="padding:48px 20px;text-align:center;background:var(--white);border-radius:var(--radius-lg);border:1px solid var(--gray-200)">
          <div style="margin-bottom:12px;color:var(--gray-400)">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" style="width:48px;height:48px">
              <path d="M6 2L3 6v14a2 2 0 002 2h14a2 2 0 002-2V6l-3-4z"></path>
              <line x1="3" y1="6" x2="21" y2="6"></line>
              <path d="M16 10a4 4 0 01-8 0"></path>
            </svg>
          </div>
          <h3 style="font-size:1.3rem;font-weight:800;margin-bottom:8px">Tu carrito está vacío</h3>
          <p style="color:var(--gray-500);font-size:.88rem;margin-bottom:20px">Explorá nuestro catálogo y elegí tus gorras o anteojos favoritos.</p>
          <button onclick="navigateToView('inicio')" class="btn-hero-primary" style="margin:0 auto">
            Ver catálogo de gorras →
          </button>
        </div>
      `;
      if (summarySubtotal) summarySubtotal.textContent = '$0';
      if (summaryTotal) summaryTotal.textContent = '$0';
      return;
    }

    container.innerHTML = items.map(item => `
      <div class="cart-item-card">
        <img src="${item.product.imgPreview}" alt="${item.product.nombre}" class="cart-item-img">

        <div class="cart-item-details">
          <h4 class="cart-item-title">${item.product.nombre}</h4>
          <div class="cart-item-meta">
            <span>Color: ${item.selectedColor?.name || 'Negro'}</span>
            <span style="width:10px;height:10px;border-radius:50%;background:${item.selectedColor?.hex || '#111'};display:inline-block"></span>
            <span>• Talle: Único (Ajustable)</span>
          </div>
          <button class="btn-tryon-cart-item" onclick="Catalogo.selectForTryOn('${item.product.id}')">
            Probar con IA
          </button>
        </div>

        <div class="cart-quantity-controls">
          <button class="btn-qty" onclick="Cart.updateQuantity('${item.product.id}', '${item.selectedColor?.hex}', ${item.quantity - 1})">-</button>
          <span class="qty-val">${item.quantity}</span>
          <button class="btn-qty" onclick="Cart.updateQuantity('${item.product.id}', '${item.selectedColor?.hex}', ${item.quantity + 1})">+</button>
        </div>

        <div class="cart-item-actions-col">
          <span class="cart-item-price">${Catalogo.formatPrecio(item.product.precio * item.quantity)}</span>
          <button class="btn-remove-item" onclick="Cart.removeFromCart('${item.product.id}', '${item.selectedColor?.hex}')">
            Eliminar
          </button>
        </div>
      </div>
    `).join('');

    // Update Summary
    const subtotal = Cart.getSubtotal();
    const remainingForFreeShipping = Cart.getFreeShippingRemaining();
    const shippingCost = Cart.getShippingCost();
    const isFreeShipping = shippingCost === 0;

    if (summarySubtotal) summarySubtotal.textContent = Catalogo.formatPrecio(subtotal);
    if (summaryShipping) summaryShipping.textContent = isFreeShipping ? 'Gratis' : Catalogo.formatPrecio(shippingCost);
    if (summaryTotal) summaryTotal.textContent = Catalogo.formatPrecio(Cart.getTotal());

    // Update Free Shipping Banner
    const freeShippingProgressFill = document.getElementById('free-shipping-progress-fill');
    const freeShippingMsg = document.getElementById('free-shipping-msg');

    if (freeShippingProgressFill) {
      freeShippingProgressFill.style.width = `${Cart.getFreeShippingProgress()}%`;
    }

    if (freeShippingMsg) {
      if (isFreeShipping) {
        freeShippingMsg.innerHTML = `<strong>¡Felicitaciones!</strong> Tenés envío gratis a todo el país.`;
      } else {
        freeShippingMsg.innerHTML = `<strong>¡Falta poco!</strong> Te faltan <strong>${Catalogo.formatPrecio(remainingForFreeShipping)}</strong> para tener envío gratis a todo el país.`;
      }
    }

    // Actualizar estado de los botones de pago según si la tienda tiene Mercado Pago conectado
    const currentStore = (window.Store && typeof window.Store.getCurrentStore === 'function') ? window.Store.getCurrentStore() : null;
    const isMpConnected = currentStore ? Boolean(currentStore.mpConnected) : true;
    const mpBtns = document.querySelectorAll('.btn-mercadopago, .btn-checkout-primary');
    let mpWarnBox = document.getElementById('cart-mp-disconnected-warning');

    if (!isMpConnected) {
      if (!mpWarnBox) {
        const summaryCard = document.querySelector('.order-summary-card');
        if (summaryCard) {
          mpWarnBox = document.createElement('div');
          mpWarnBox.id = 'cart-mp-disconnected-warning';
          mpWarnBox.style.cssText = 'background:#fffbeb;border:1px solid #fde68a;color:#92400e;padding:12px 14px;border-radius:10px;font-size:0.82rem;line-height:1.45;margin-bottom:12px;font-weight:600';
          const firstBtn = summaryCard.querySelector('.btn-checkout-primary');
          if (firstBtn) summaryCard.insertBefore(mpWarnBox, firstBtn);
        }
      }
      if (mpWarnBox) {
        mpWarnBox.style.display = 'block';
        mpWarnBox.textContent = `Aviso: Esta tienda (${currentStore.name || currentStore.subdomain}) aún no conectó su cuenta de Mercado Pago. El pago online está deshabilitado hasta que el vendedor vincule su cuenta.`;
      }
      mpBtns.forEach((btn) => {
        btn.disabled = true;
        btn.style.opacity = '0.55';
        btn.style.cursor = 'not-allowed';
      });
    } else {
      if (mpWarnBox) mpWarnBox.style.display = 'none';
      mpBtns.forEach((btn) => {
        btn.disabled = false;
        btn.style.opacity = '';
        btn.style.cursor = '';
      });
    }
  }

  // Update Try-On View UI (Image 3 design)
  window.updateTryOnSidebarUI = function(item) {
    const g = item || Store.getGorraActiva() || (Store.getGorras && Store.getGorras()[0]);
    if (!g) return;

    const img = document.getElementById('tryon-sidebar-img');
    const title = document.getElementById('tryon-sidebar-title');
    const price = document.getElementById('tryon-sidebar-price');
    const rating = document.getElementById('tryon-sidebar-rating');
    const badge = document.getElementById('tryon-sidebar-badge');
    const colors = document.getElementById('tryon-sidebar-colors');
    const details = document.getElementById('tryon-sidebar-details');

    if (img) img.src = g.imgPreview;
    if (title) title.textContent = g.nombre;
    if (price) price.textContent = Catalogo.formatPrecio(g.precio);
    if (rating) rating.innerHTML = `★ ${g.rating || 4.9} (${g.reviews || 128} reseñas)`;
    if (badge) {
      badge.textContent = g.badge || 'Más vendido';
      badge.style.display = 'inline-block';
    }

    if (colors && g.colores) {
      colors.innerHTML = g.colores.map((c, idx) => `
        <span class="color-dot ${idx === 0 ? 'selected' : ''}" style="background:${c.hex || c};width:18px;height:18px" title="${c.name || ''}"></span>
      `).join('');
    }

    if (details && g.detalles) {
      details.innerHTML = g.detalles.map(d => `
        <div class="attr-item">${d}</div>
      `).join('');
    }
  };

  function updateTryOnViewUI() {
    window.updateTryOnSidebarUI();
  }

  // Handle Hash & Path Changes for URL navigation
  function handleRoute() {
    const rawPath = window.location.pathname.replace(/^\/+|\/+$/g, '');
    const hash = window.location.hash.replace('#', '').trim();
    const params = new URLSearchParams(window.location.search);

    // Redirigir callbacks OAuth heredados (?mp_oauth=...) o acceso desde dominio admin hacia admin.html
    if (isAdminPortalDomain() || params.has('mp_oauth')) {
      const targetHash = (hash === 'suscripcion' || hash === 'suscripciones' || hash === 'planes' || hash === 'pricing') ? '#suscripcion' : '';
      window.goToAdminPage({ hash: targetHash });
      return;
    }

    document.body.classList.remove('is-admin-domain');
    let viewName = 'inicio';

    if (hash) {
      viewName = hash;
    } else if (rawPath) {
      if (rawPath === '404' || rawPath === '404.html') {
        viewName = '404';
      } else if ([
        'inicio', 'probador', 'carrito', 'admin', 'account', 'app', 'shop', 'shpo', 'blog',
        'faq', 'preguntas-frecuentes', 'envios', 'envios-y-entregas',
        'cambios', 'cambios-y-devoluciones', 'contacto',
        'sobre-nosotros', 'terminos', 'terminos-y-condiciones',
        'privacidad', 'politica-de-privacidad',
        'suscripcion', 'suscripciones', 'planes'
      ].includes(rawPath)) {
        let mapped = rawPath;
        if (mapped === 'account') mapped = 'admin';
        else if (mapped === 'app') mapped = 'probador';
        else if (mapped === 'shop' || mapped === 'shpo') mapped = 'inicio';
        else if (mapped === 'blog') mapped = 'sobre-nosotros';
        else if (mapped === 'preguntas-frecuentes') mapped = 'faq';
        else if (mapped === 'envios-y-entregas') mapped = 'envios';
        else if (mapped === 'cambios-y-devoluciones') mapped = 'cambios';
        else if (mapped === 'terminos-y-condiciones') mapped = 'terminos';
        else if (mapped === 'politica-de-privacidad') mapped = 'privacidad';
        else if (mapped === 'suscripciones' || mapped === 'planes') mapped = 'suscripcion';
        viewName = mapped;
      } else if (!rawPath.includes('.')) {
        viewName = '404';
      }
    }

    window.navigateToView(viewName);
  }

  // Initialize Scroll-triggered animations
  window.initScrollAnimations = function() {
    const obs = new IntersectionObserver(entries => {
      entries.forEach(e => {
        if (e.isIntersecting) {
          e.target.classList.add('visible');
        }
      });
    }, { threshold: 0.1 });

    document.querySelectorAll('.fade-in').forEach(el => obs.observe(el));
  };

  // Setup DOM listeners
  document.addEventListener('DOMContentLoaded', () => {
    // Nav search inputs
    const searchInputs = document.querySelectorAll('#nav-search-input, .search-field');
    searchInputs.forEach(input => {
      input.addEventListener('input', (e) => {
        Catalogo.setSearch(e.target.value);
        if (!document.getElementById('view-inicio').classList.contains('active-view')) {
          window.navigateToView('inicio');
        }
      });
    });

    // Hash & Path router listeners
    window.addEventListener('hashchange', handleRoute);
    window.addEventListener('popstate', handleRoute);
    handleRoute();

    // Init animations
    window.initScrollAnimations();

    // Listen to Cart updates & Store shipping config sync
    Cart.on('cart:updated', () => {
      renderCartView();
    });
    if (window.Store && typeof window.Store.on === 'function') {
      window.Store.on('store:synced', () => {
        renderCartView();
      });
    }
  });

  // Checkout modal / Mercado Pago integration
  window.proceedToCheckout = function(provider = 'mercadopago') {
    const count = Cart.getItemCount();
    if (count === 0) {
      if (window.showToast) window.showToast('Tu carrito está vacío');
      return;
    }

    if (window.MercadoPagoGateway) {
      window.MercadoPagoGateway.open();
    } else {
      const totalStr = Catalogo.formatPrecio(Cart.getTotal());
      alert(`Procesando pago con Mercado Pago por ${totalStr}...`);
    }
  };

})();
