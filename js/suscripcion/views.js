/**
 * CAPFIT — Suscripciones: Renderizado Seguro de Tarjetas de Planes, Banner de Cuota y FAQ
 * (SUB-04, SUB-05, SUB-07, SUB-09: HTML escapado contra XSS, retorno real con /api/subscriptions/verify,
 * banners de cancelación programada / período de gracia / suspensión)
 */

(() => {
  'use strict';

  const S = window._CapfitSuscripcion;
  const { estado } = S;
  const esc = S.escapeHtml || (v => String(v || ''));

  function formatShortDate(isoStr) {
    if (!isoStr) return '';
    const d = new Date(isoStr);
    if (isNaN(d.getTime())) return '';
    return d.toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric' });
  }

  function renderizarTarjetaPlan(plan) {
    const validacion = S.validarNivelUsuario(plan.id);
    const isCurrent = validacion.isCurrent;
    const isPopular = Boolean(plan.popular);
    const safeId = esc(plan.id);
    const safeName = esc(plan.name);
    const safeBadge = esc(plan.badge);
    const safeBadgeColor = esc(plan.badgeColor || '#64748b');
    const safeTagline = esc(plan.tagline);
    const safePrice = esc(plan.price_formatted_ars);
    const features = Array.isArray(plan.features) ? plan.features : [];

    return `
      <div class="sub-plan-card ${isCurrent ? 'current-plan-card' : ''} ${isPopular ? 'popular-plan-card' : ''}" data-plan-id="${safeId}">
        ${isPopular ? `<div class="sub-popular-ribbon">${safeBadge}</div>` : ''}

        <div class="sub-card-header">
          <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px">
            <span class="sub-tier-tag" style="background:${safeBadgeColor}18;color:${safeBadgeColor};border:1px solid ${safeBadgeColor}38">
              ${safeBadge}
            </span>
            ${isCurrent ? `
              <span class="sub-active-badge">
                <span class="sub-dot-pulse"></span> Tu Plan Actual
              </span>
            ` : ''}
          </div>

          <h3 class="sub-plan-title">${safeName}</h3>
          <p class="sub-plan-desc">${safeTagline}</p>
        </div>

        <div class="sub-price-block">
          <div class="sub-price-main">
            <span class="sub-price-val">${safePrice}</span>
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
            <strong>${Number(plan.generations_per_month || 0).toLocaleString('es-AR')} fotos IA / mes</strong>
            <span>${plan.modelTier === 'hd' ? 'Probador virtual calidad HD' : 'Probador virtual estándar'}</span>
          </div>
        </div>

        <ul class="sub-features-list">
          ${features.map(f => `
            <li>
              <svg viewBox="0 0 24 24" fill="none" stroke="#10b981" stroke-width="2.5" style="width:16px;height:16px;flex-shrink:0"><polyline points="20 6 9 17 4 12"/></svg>
              <span>${esc(f)}</span>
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
              onclick="SuscripcionManager.handleSelectPlan('${safeId}')"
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
    const rawStoreName = (curState.storeData && curState.storeData.storeName) ||
      (window.AdminPanel && typeof window.AdminPanel.getCurrentStoreName === 'function' && window.AdminPanel.getCurrentStoreName()) ||
      curState.storeId || 'Mi Tienda';
    const safeStoreName = esc(rawStoreName);
    const safePlanName = esc(currentPlan.name);
    const safePrice = esc(currentPlan.price_formatted_ars);

    const subStatus = curState.estadoSuscripcion || 'active';
    const access = curState.subscriptionAccess || {};
    const isCancelling = subStatus === 'cancelling';
    const isGrace = subStatus === 'grace_period' || access.status === 'grace_period';
    const isSuspended = subStatus === 'suspended' || access.status === 'suspended';

    let statusNoticeHtml = '';
    if (isSuspended) {
      statusNoticeHtml = `
        <div style="width:100%;margin-top:12px;padding:12px 14px;border-radius:10px;background:rgba(239,68,68,0.18);border:1px solid rgba(239,68,68,0.45);color:#fecaca;font-size:0.84rem;">
          <strong>Suscripción suspendida:</strong> finalizó el período de gracia de 7 días. Elegí un plan para reactivar las ventas y el probador IA de tu tienda.
        </div>
      `;
    } else if (isGrace) {
      const daysLeft = access.graceDaysRemaining || 7;
      const graceDate = formatShortDate(curState.gracePeriodEndsAt || access.graceEndsAt);
      statusNoticeHtml = `
        <div style="width:100%;margin-top:12px;padding:12px 14px;border-radius:10px;background:rgba(245,158,11,0.18);border:1px solid rgba(245,158,11,0.45);color:#fde68a;font-size:0.84rem;">
          <strong>Período de gracia activo (${daysLeft} día${daysLeft === 1 ? '' : 's'} restantes${graceDate ? ` · hasta ${esc(graceDate)}` : ''}):</strong> hubo un problema con el último cobro recurrente. Las ventas siguen activas, pero el probador IA está pausado hasta regularizar tu plan.
        </div>
      `;
    } else if (isCancelling) {
      const endDate = formatShortDate(curState.subscriptionExpiresAt);
      statusNoticeHtml = `
        <div style="width:100%;margin-top:12px;padding:12px 14px;border-radius:10px;background:rgba(59,130,246,0.18);border:1px solid rgba(96,165,250,0.45);color:#bfdbfe;font-size:0.84rem;">
          <strong>Cancelación programada:</strong> tu débito automático ya fue cancelado en Mercado Pago. Conservás tu plan <strong>${safePlanName}</strong>${endDate ? ` hasta el <strong>${esc(endDate)}</strong>` : ' hasta el fin del período abonado'} y luego pasarás automáticamente a <strong>FREE</strong>.
        </div>
      `;
    }

    return `
      <div class="sub-usage-hero-card">
        <div class="sub-usage-left">
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:8px">
            <div class="sub-usage-badge" style="margin-bottom:0">
              <span class="sub-dot-pulse"></span>
              <span>Plan Activo: <strong>${safePlanName}</strong></span>
            </div>
            <div style="background:rgba(255,255,255,0.14);border:1px solid rgba(255,255,255,0.25);color:#ffffff;padding:4px 12px;border-radius:999px;font-size:0.78rem;font-weight:700">
              🏪 Tienda: ${safeStoreName}
            </div>
          </div>
          <h2 class="sub-usage-title">Estado de tu Suscripción — ${safeStoreName}</h2>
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
            <span class="sub-stat-num">${safePrice}</span>
            <span class="sub-stat-lbl">Costo mensual actual</span>
          </div>
          <div class="sub-stat-unit">
            <span class="sub-stat-num">${currentPlan.id === 'free' ? 'Plan Gratuito' : (isCancelling ? 'Sin renovación' : 'Débito MP')}</span>
            <span class="sub-stat-lbl">Cobro automático mensual</span>
          </div>
        </div>

        ${statusNoticeHtml}

        ${currentPlan.id !== 'free' && !isCancelling ? `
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
            <p>Sí, sin contratos ni penalizaciones. Al cancelar, detenemos el débito automático de inmediato en Mercado Pago y conservás tu plan hasta finalizar el período ya abonado, pasando luego a FREE.</p>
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

    // SUB-04: Detectar retorno real desde Mercado Pago (?sub_return=1&plan=...&preapproval_id=...#suscripcion)
    const urlParams = new URLSearchParams(window.location.search || '');
    const isSubReturn = urlParams.get('sub_return') === '1' || urlParams.get('status') === 'approved';
    const returnedPreapprovalId = urlParams.get('preapproval_id') || null;
    const returnedPlanId = urlParams.get('plan') || null;

    container.innerHTML = `
      <div style="display:flex;flex-direction:column;align-items:center;justify-content:center;padding:60px 20px;color:#64748b;min-height:300px">
        <div class="spinner" style="width:34px;height:34px;border:3px solid #e2e8f0;border-top-color:#0f172a;border-radius:50%;animation:spin 0.8s linear infinite;margin-bottom:14px"></div>
        <span style="font-size:0.92rem;font-weight:500">${isSubReturn ? 'Verificando confirmación con Mercado Pago...' : 'Cargando planes y suscripciones...'}</span>
      </div>
    `;

    let verifiedActivation = false;
    if (isSubReturn) {
      if (typeof S.verificarSuscripcionEnServidor === 'function') {
        const verifyRes = await S.verificarSuscripcionEnServidor(S.getActiveStoreId(), returnedPreapprovalId);
        if (verifyRes && verifyRes.activated) {
          verifiedActivation = true;
        }
      }
      try {
        urlParams.delete('sub_return');
        urlParams.delete('status');
        urlParams.delete('plan');
        urlParams.delete('preapproval_id');
        const cleanQs = urlParams.toString();
        window.history.replaceState({}, document.title, window.location.pathname + (cleanQs ? `?${cleanQs}` : '') + '#suscripcion');
      } catch (_) {}
    }

    await S.cargarEstadoSuscripcion();
    const planes = S.obtenerPlanesCalculados();

    if (isSubReturn && (verifiedActivation || (returnedPlanId && estado.planActualId === returnedPlanId.toLowerCase() && estado.estadoSuscripcion === 'active'))) {
      setTimeout(() => {
        if (window.showCustomModal) {
          window.showCustomModal({
            title: '¡Suscripción Confirmada!',
            message: 'Tu suscripción con débito automático de Mercado Pago fue verificada y activada con éxito.\n\nEl cupo mensual de fotos con IA ya está disponible en tu tienda.',
            icon: 'success',
            buttonText: '¡Comenzar a Usar!'
          });
        }
      }, 250);
    }

    container.innerHTML = `
      <div class="suscripcion-wrapper">
        ${renderizarBannerEstado(estado)}

        <div class="sub-section-title-wrap">
          <h2 class="sub-section-title">Elegí el Plan que mejor se adapte a tu Tienda</h2>
          <p class="sub-section-sub">
            Todos los planes incluyen probador virtual interactivo con IA, soporte y actualizaciones continuas.
          </p>
        </div>

        <div class="sub-plans-grid" id="suscripcion-grid-container">
          ${planes.map(p => renderizarTarjetaPlan(p, estado)).join('')}
        </div>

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
