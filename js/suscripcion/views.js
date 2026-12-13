/**
 * CAPFIT — Suscripciones: Renderizado de Tarjetas de Planes, Banner de Cuota y FAQ
 */

(() => {
  'use strict';

  const S = window._CapfitSuscripcion;
  const { estado } = S;

  function renderizarTarjetaPlan(plan) {
    const validacion = S.validarNivelUsuario(plan.id);
    const isCurrent = validacion.isCurrent;
    const isPopular = plan.popular;

    return `
      <div class="sub-plan-card ${isCurrent ? 'current-plan-card' : ''} ${isPopular ? 'popular-plan-card' : ''}" data-plan-id="${plan.id}">
        ${isPopular ? `<div class="sub-popular-ribbon">${plan.badge}</div>` : ''}

        <div class="sub-card-header">
          <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px">
            <span class="sub-tier-tag" style="background:${plan.badgeColor}18;color:${plan.badgeColor};border:1px solid ${plan.badgeColor}38">
              ${plan.badge}
            </span>
            ${isCurrent ? `
              <span class="sub-active-badge">
                <span class="sub-dot-pulse"></span> Tu Plan Actual
              </span>
            ` : ''}
          </div>

          <h3 class="sub-plan-title">${plan.name}</h3>
          <p class="sub-plan-desc">${plan.tagline}</p>
        </div>

        <div class="sub-price-block">
          <div class="sub-price-main">
            <span class="sub-price-val">${plan.price_formatted_ars}</span>
            ${plan.price_monthly_ars > 0 ? `<span class="sub-price-period">/ mes</span>` : ''}
          </div>
          ${plan.price_monthly_ars === 0 ? `
            <div class="sub-usd-equiv">
              <strong>Sin costo mensual</strong> — Para siempre
            </div>
          ` : ''}
        </div>

        <div class="sub-quota-highlight">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width:18px;height:18px;color:#10b981;flex-shrink:0"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>
          <div>
            <strong>${plan.generations_per_month.toLocaleString('es-AR')} fotos IA / mes</strong>
            <span>Probador virtual de alta fidelidad</span>
          </div>
        </div>

        <ul class="sub-features-list">
          ${plan.features.map(f => `
            <li>
              <svg viewBox="0 0 24 24" fill="none" stroke="#10b981" stroke-width="2.5" style="width:16px;height:16px;flex-shrink:0"><polyline points="20 6 9 17 4 12"/></svg>
              <span>${f}</span>
            </li>
          `).join('')}
        </ul>

        <div class="sub-card-action">
          ${isCurrent ? `
            <button type="button" class="sub-btn-current" disabled aria-label="Plan actualmente activo">
              ✓ Plan Actualmente Activo
            </button>
          ` : `
            <button
              type="button"
              class="sub-btn-subscribe ${isPopular ? 'btn-popular' : ''}"
              onclick="SuscripcionManager.handleSelectPlan('${plan.id}')"
            >
              <span>${validacion.isUpgrade ? 'Mejorar a este Plan' : 'Elegir Plan'}</span>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width:16px;height:16px"><line x1="5" y1="12" x2="19" y2="12"/><polyline points="12 5 19 12 12 19"/></svg>
            </button>
          `}
        </div>
      </div>
    `;
  }

  function renderizarBannerEstado(stateSnap) {
    const curState = stateSnap || estado;
    const planes = S.obtenerPlanesCalculados();
    const currentPlan = planes.find(p => p.id === curState.planActualId) || planes[0];
    const cuota = S.obtenerEstadoCuota();
    const activeStoreName = (curState.storeData && curState.storeData.storeName) ||
      (window.AdminPanel && typeof window.AdminPanel.getCurrentStoreName === 'function' && window.AdminPanel.getCurrentStoreName()) ||
      curState.storeId || 'Mi Tienda';

    return `
      <div class="sub-usage-hero-card">
        <div class="sub-usage-left">
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:8px">
            <div class="sub-usage-badge" style="margin-bottom:0">
              <span class="sub-dot-pulse"></span>
              <span>Plan Activo: <strong>${currentPlan.name}</strong></span>
            </div>
            <div style="background:rgba(255,255,255,0.14);border:1px solid rgba(255,255,255,0.25);color:#ffffff;padding:4px 12px;border-radius:999px;font-size:0.78rem;font-weight:700">
              🏪 Tienda: ${activeStoreName}
            </div>
          </div>
          <h2 class="sub-usage-title">Estado de tu Suscripción — ${activeStoreName}</h2>
          <p class="sub-usage-desc">
            Gestioná el consumo de generaciones de IA de tu tienda y escalá a un plan superior con débito automático de Mercado Pago cuando lo necesites.
          </p>

          <div class="sub-progress-wrap">
            <div class="sub-progress-bar-track">
              <div class="sub-progress-bar-fill ${cuota.status}" style="width: ${cuota.percentage}%"></div>
            </div>
            <div class="sub-progress-labels">
              <span>Consumiste <strong>${cuota.used}</strong> de tus <strong>${cuota.limit}</strong> fotos mensuales (${cuota.percentage}%)</span>
              <span><strong>${cuota.remaining}</strong> disponibles este mes</span>
            </div>
          </div>
        </div>

        <div class="sub-usage-stats-box">
          <div class="sub-stat-unit">
            <span class="sub-stat-num">${cuota.remaining}</span>
            <span class="sub-stat-lbl">Generaciones disponibles</span>
          </div>
          <div class="sub-stat-unit">
            <span class="sub-stat-num">${currentPlan.price_formatted_ars}</span>
            <span class="sub-stat-lbl">Costo mensual actual</span>
          </div>
          <div class="sub-stat-unit">
            <span class="sub-stat-num">${currentPlan.id === 'free' ? 'Plan Gratuito' : 'Débito MP'}</span>
            <span class="sub-stat-lbl">Cobro automático mensual</span>
          </div>
        </div>

        ${currentPlan.id !== 'free' ? `
          <div style="width:100%;margin-top:14px;padding-top:14px;border-top:1px solid rgba(255,255,255,0.12);display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px">
            <div style="display:flex;align-items:center;gap:8px;font-size:0.8rem;color:#cbd5e1">
              <svg viewBox="0 0 24 24" fill="none" stroke="#10b981" stroke-width="2" style="width:16px;height:16px"><rect x="1" y="4" width="22" height="16" rx="2" ry="2"/><line x1="1" y1="10" x2="23" y2="10"/></svg>
              <span>Suscripción activa con débito automático de Mercado Pago</span>
            </div>
            <button
              type="button"
              onclick="SuscripcionManager.handleCancelSubscription()"
              style="background:none;border:1px solid rgba(239,68,68,0.5);color:#fca5a5;padding:6px 14px;border-radius:8px;font-size:0.78rem;font-weight:600;cursor:pointer;transition:all 0.15s"
              onmouseover="this.style.background='rgba(239,68,68,0.2)';this.style.color='#ffffff';"
              onmouseout="this.style.background='none';this.style.color='#fca5a5';"
            >
              Cancelar suscripción mensual
            </button>
          </div>
        ` : ''}
      </div>
    `;
  }

  function renderizarPlanes(containerElement) {
    const container = typeof containerElement === 'string' ? document.querySelector(containerElement) : containerElement;
    if (!container) return;

    const planes = S.obtenerPlanesCalculados();
    container.innerHTML = planes.map(p => renderizarTarjetaPlan(p, estado)).join('');
  }

  function renderizarFaq() {
    return `
      <div class="sub-faq-section">
        <div class="sub-faq-header">
          <span class="badge-pill badge-calidad">Dudas frecuentes</span>
          <h3 style="font-size:1.4rem;font-weight:800;color:#0f172a;margin:8px 0 6px">Preguntas sobre el Débito de Mercado Pago</h3>
          <p style="font-size:0.9rem;color:#64748b">Conocé cómo funciona el servicio de suscripciones recurrentes y cómo cancelar en cualquier momento.</p>
        </div>

        <div class="sub-faq-grid">
          <div class="sub-faq-card">
            <h4>¿Cómo se realiza el cobro mensual?</h4>
            <p>Se realiza mediante el sistema nativo de <strong>Débito Automático (Preapproval) de Mercado Pago</strong>. Ingresás tu tarjeta una sola vez y se te debita de manera automática cada 30 días con certificación oficial y cifrado bancario.</p>
          </div>

          <div class="sub-faq-card">
            <h4>¿Puedo cambiar de plan o cancelar cuando quiera?</h4>
            <p>Sí, no hay ningún contrato de permanencia ni penalización. Podés mejorar tu plan cuando quieras o cancelarlo directamente desde este panel o desde tu propia aplicación de Mercado Pago.</p>
          </div>

          <div class="sub-faq-card">
            <h4>¿Qué sucede si consumo todas las fotos antes de fin de mes?</h4>
            <p>El probador virtual se pausa hasta el siguiente ciclo de facturación, o podés subir a un plan superior (ej. de Starter a Growth) en cualquier momento para habilitar inmediatamente el nuevo cupo.</p>
          </div>
        </div>
      </div>
    `;
  }

  function abrirEnNuevaPestana() {
    const url = window.location.origin + window.location.pathname + '#suscripcion';
    window.open(url, '_blank', 'noopener,noreferrer');
  }

  async function renderInto(container) {
    if (!container) return;

    // Detectar retorno desde checkout de Mercado Pago (?status=approved o simulated)
    const rawSearch = window.location.search || (window.location.hash.includes('?') ? '?' + window.location.hash.split('?')[1] : '');
    const urlParams = new URLSearchParams(rawSearch);
    const mpStatus = urlParams.get('status');
    const returnedPlanId = urlParams.get('plan');
    const isSimulated = urlParams.get('simulated') === 'true';

    if (mpStatus === 'approved') {
      if (isSimulated && returnedPlanId) {
        try {
          await fetch('/api/subscriptions/simulate-approval', {
            method: 'POST',
            headers: S.getSubscriptionAuthHeaders({ 'Content-Type': 'application/json' }),
            body: JSON.stringify({ storeId: S.getActiveStoreId(), planId: returnedPlanId })
          });
        } catch (_) {}
      }

      setTimeout(() => {
        if (window.showCustomModal) {
          window.showCustomModal({
            title: '¡Suscripción Confirmada!',
            message: 'Tu suscripción con débito automático de Mercado Pago ha sido confirmada y activada con éxito.\n\nEl cupo mensual de fotos con IA ya está disponible en tu tienda.',
            icon: 'success',
            buttonText: '¡Comenzar a Usar!'
          });
        }
      }, 400);

      try {
        window.history.replaceState({}, document.title, window.location.pathname + '#suscripcion');
      } catch (_) {}
    }

    container.innerHTML = `
      <div style="display:flex;flex-direction:column;align-items:center;justify-content:center;padding:60px 20px;color:#64748b;min-height:300px">
        <div class="spinner" style="width:34px;height:34px;border:3px solid #e2e8f0;border-top-color:#0f172a;border-radius:50%;animation:spin 0.8s linear infinite;margin-bottom:14px"></div>
        <span style="font-size:0.92rem;font-weight:500">Cargando planes y suscripciones...</span>
      </div>
    `;

    await S.cargarEstadoSuscripcion();
    const planes = S.obtenerPlanesCalculados();

    container.innerHTML = `
      <div class="suscripcion-wrapper">
        <!-- Usage & Status Hero Banner -->
        ${renderizarBannerEstado(estado)}

        <!-- Plans Grid -->
        <div class="sub-section-title-wrap">
          <h2 class="sub-section-title">Elegí el Plan que mejor se adapte a tu Tienda</h2>
          <p class="sub-section-sub">
            Todos los planes incluyen probador virtual interactivo con IA, soporte y actualizaciones continuas.
          </p>
        </div>

        <div class="sub-plans-grid" id="suscripcion-grid-container">
          ${planes.map(p => renderizarTarjetaPlan(p, estado)).join('')}
        </div>

        <!-- FAQ Section -->
        ${renderizarFaq()}
      </div>
    `;
  }

  function render() {
    const container = document.getElementById('suscripcion-content-area');
    if (container) {
      renderInto(container);
    }
  }

  Object.assign(S, {
    renderizarTarjetaPlan,
    renderizarBannerEstado,
    renderizarPlanes,
    renderizarFaq,
    abrirEnNuevaPestana,
    renderInto,
    render
  });
})();
