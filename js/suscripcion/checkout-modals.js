/**
 * CAPFIT — Suscripciones: Modales de Confirmación, Checkout Oficial Mercado Pago y Cancelación
 * (SUB-02, SUB-04, SUB-07, SUB-09: sin simulador falso de tarjeta, con verificación server-side real y HTML escapado)
 */

(() => {
  'use strict';

  const S = window._CapfitSuscripcion;
  const { estado } = S;
  const esc = S.escapeHtml || (v => String(v || ''));

  async function verificarSuscripcionEnServidor(storeId, preapprovalId = null) {
    try {
      const res = await fetch('/api/subscriptions/verify', {
        method: 'POST',
        headers: S.getSubscriptionAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ storeId, preapprovalId })
      });
      if (res.ok) {
        return await res.json();
      }
    } catch (err) {
      console.warn('[Suscripcion] Aviso verificando suscripción:', err.message);
    }
    return null;
  }

  function openMercadoPagoSubscriptionPopup({ plan, initPoint, preapprovalId = null, storeId }) {
    if (!initPoint) {
      if (window.showToast) {
        window.showToast('No se recibió una URL oficial de Mercado Pago para completar la suscripción.');
      }
      return;
    }

    const existing = document.getElementById('mp-sub-checkout-modal');
    if (existing) existing.remove();

    const modal = document.createElement('div');
    modal.id = 'mp-sub-checkout-modal';
    modal.className = 'mp-modal-backdrop';
    modal.style.zIndex = '100000';

    const safePlanName = esc(plan.name);
    const safePrice = esc(plan.price_formatted_ars);
    const safeInitPoint = esc(initPoint);

    modal.innerHTML = `
      <div class="mp-modal-card" style="max-width:680px;width:100%;max-height:94vh;height:820px;display:flex;flex-direction:column;border-radius:24px;overflow:hidden;box-shadow:0 25px 60px -15px rgba(0,0,0,0.5);background:#ffffff;">
        <div class="mp-header-top" style="flex-shrink:0;background:#ffffff;border-bottom:1px solid #e2e8f0;padding:12px 20px;display:flex;align-items:center;justify-content:space-between;">
          <div style="display:flex;align-items:center;gap:10px;">
            <div style="width:34px;height:34px;border-radius:8px;background:#009ee3;display:flex;align-items:center;justify-content:center;color:#ffffff;">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" style="width:18px;height:18px;"><rect x="1" y="4" width="22" height="16" rx="2" ry="2"/><line x1="1" y1="10" x2="23" y2="10"/></svg>
            </div>
            <div>
              <strong style="display:block;font-size:0.95rem;color:#0f172a;line-height:1.2;">Mercado Pago — Suscripción ${safePlanName}</strong>
              <span style="font-size:0.75rem;color:#64748b;">${safePrice} / mes • Débito automático recurrente</span>
            </div>
          </div>
          <div style="display:flex;align-items:center;gap:8px;">
            <button type="button" id="mp-sub-exit-btn" class="admin-btn-outline" style="padding:6px 14px;font-size:0.8rem;border-radius:8px;color:#dc2626;border-color:#fecaca;background:#fff5f5;display:inline-flex;align-items:center;gap:4px;cursor:pointer;">
              <span>✕ Salir</span>
            </button>
            <button type="button" id="mp-sub-close-btn" class="mp-close-btn" title="Cerrar y cancelar (✕)" style="font-size:1.4rem;width:34px;height:34px;cursor:pointer;">&times;</button>
          </div>
        </div>

        <div style="background:#f8fafc;padding:8px 20px;font-size:0.78rem;color:#475569;border-bottom:1px solid #e2e8f0;display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;">
          <span style="display:inline-flex;align-items:center;gap:6px;">
            <svg viewBox="0 0 24 24" fill="none" stroke="#10b981" stroke-width="2" style="width:14px;height:14px;"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>
            Conexión oficial protegida por Mercado Pago. Tu plan actual no cambia hasta confirmar el pago.
          </span>
          <button type="button" id="mp-sub-open-popup-window" style="background:none;border:none;color:#009ee3;font-size:0.78rem;font-weight:600;cursor:pointer;text-decoration:underline;">
            Abrir en ventana emergente ↗
          </button>
        </div>

        <div style="flex:1;position:relative;background:#ffffff;min-height:460px;overflow:hidden;">
          <div id="mp-sub-loading" style="position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;background:#ffffff;z-index:1;gap:12px;color:#64748b;">
            <div class="spinner" style="width:32px;height:32px;border:3px solid #e2e8f0;border-top-color:#009ee3;border-radius:50%;animation:spin 0.8s linear infinite;"></div>
            <span style="font-size:0.85rem;">Cargando pasarela oficial de Mercado Pago...</span>
          </div>
          <iframe id="mp-sub-iframe" src="${safeInitPoint}" style="width:100%;height:100%;border:none;" allow="payment; clipboard-read; clipboard-write"></iframe>
        </div>

        <div style="padding:12px 20px;background:#f8fafc;border-top:1px solid #e2e8f0;display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;">
          <button type="button" id="mp-sub-cancel-footer" class="admin-btn-outline" style="padding:8px 16px;font-size:0.85rem;color:#64748b;cursor:pointer;">
            ✕ Cancelar y Volver a Mi Tienda
          </button>
          <button type="button" id="mp-sub-verify-footer" class="admin-btn-primary" style="padding:8px 18px;font-size:0.85rem;background:#059669;border-color:#059669;display:inline-flex;align-items:center;gap:6px;cursor:pointer;">
            <span>✓ Ya completé la suscripción (Actualizar)</span>
          </button>
        </div>
      </div>
    `;

    document.body.appendChild(modal);

    const closeSubModal = () => {
      document.removeEventListener('keydown', onKeyDown);
      modal.remove();
      if (window.showToast) {
        window.showToast('Operación cancelada. Tu plan actual no fue modificado.');
      }
    };

    const onKeyDown = (e) => {
      if (e.key === 'Escape') closeSubModal();
    };
    document.addEventListener('keydown', onKeyDown);

    const closeBtn = modal.querySelector('#mp-sub-close-btn');
    if (closeBtn) closeBtn.onclick = closeSubModal;
    const exitBtn = modal.querySelector('#mp-sub-exit-btn');
    if (exitBtn) exitBtn.onclick = closeSubModal;
    const cancelFooter = modal.querySelector('#mp-sub-cancel-footer');
    if (cancelFooter) cancelFooter.onclick = closeSubModal;
    modal.onclick = (e) => {
      if (e.target === modal) closeSubModal();
    };

    const iframe = modal.querySelector('#mp-sub-iframe');
    const loading = modal.querySelector('#mp-sub-loading');
    if (iframe && loading) {
      iframe.onload = () => { loading.style.display = 'none'; };
      setTimeout(() => { if (loading) loading.style.display = 'none'; }, 3500);
    }

    const openPopupBtn = modal.querySelector('#mp-sub-open-popup-window');
    if (openPopupBtn) {
      openPopupBtn.onclick = () => {
        window.open(initPoint, 'mp_sub_checkout', 'width=780,height=800,menubar=no,toolbar=no,status=no');
      };
    }

    const verifyBtn = modal.querySelector('#mp-sub-verify-footer');
    if (verifyBtn) {
      verifyBtn.onclick = async () => {
        verifyBtn.disabled = true;
        verifyBtn.innerHTML = '<span>⏳ Verificando estado con Mercado Pago...</span>';

        await verificarSuscripcionEnServidor(storeId, preapprovalId);
        await S.cargarEstadoSuscripcion();
        document.removeEventListener('keydown', onKeyDown);
        modal.remove();
        S.render();

        if (estado.planActualId === plan.id && estado.estadoSuscripcion === 'active') {
          if (window.showCustomModal) {
            window.showCustomModal({
              title: '¡Suscripción Activada!',
              message: `Tu tienda ahora cuenta con el Plan ${plan.name} (${plan.generations_per_month.toLocaleString('es-AR')} fotos IA/mes).`,
              icon: 'success',
              buttonText: '¡Excelente!'
            });
          }
        } else if (window.showToast) {
          window.showToast('Estado actualizado. Si acabás de pagar, Mercado Pago confirmará el débito en unos instantes.');
        }
      };
    }
  }

  function handleSelectPlan(planId) {
    const planes = S.obtenerPlanesCalculados();
    const plan = planes.find(p => p.id === planId);
    if (!plan) return;

    // Si elige pasar a FREE desde un plan pago, delegar al flujo de cancelación segura (SUB-02)
    if (plan.id === 'free' && estado.planActualId !== 'free') {
      handleCancelSubscription();
      return;
    }

    const existing = document.getElementById('sub-confirm-modal');
    if (existing) existing.remove();

    const modal = document.createElement('div');
    modal.id = 'sub-confirm-modal';
    modal.className = 'mp-modal-backdrop';
    modal.style.zIndex = '10000';

    const safePlanName = esc(plan.name);
    const safePrice = esc(plan.price_formatted_ars);
    const isFree = plan.price_monthly_ars === 0;

    modal.innerHTML = `
      <div class="custom-modal-card" style="
        background:#ffffff;
        border-radius:24px;
        padding:28px 24px;
        width:100%;
        max-width:440px;
        box-shadow:0 25px 50px -12px rgba(15, 23, 42, 0.35);
        border:1px solid #f1f5f9;
        text-align:left;
        animation: mpSlideUp 0.25s cubic-bezier(0.16, 1, 0.3, 1) forwards;
      ">
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:16px;padding-bottom:12px;border-bottom:1px solid #e2e8f0">
          <div style="display:flex;align-items:center;gap:10px">
            <div style="width:38px;height:38px;border-radius:10px;background:#ecfdf5;display:flex;align-items:center;justify-content:center;color:#059669">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width:20px;height:20px"><rect x="1" y="4" width="22" height="16" rx="2" ry="2"/><line x1="1" y1="10" x2="23" y2="10"/></svg>
            </div>
            <div>
              <strong style="display:block;font-size:1.05rem;color:#0f172a">Suscripción ${safePlanName}</strong>
              <span style="font-size:0.78rem;color:#64748b">${isFree ? 'Plan gratuito sin tarjeta' : 'Débito automático con Mercado Pago'}</span>
            </div>
          </div>
          <button type="button" id="sub-modal-close-x" class="mp-close-btn" title="Cerrar y cancelar (✕)" style="font-size:1.4rem;cursor:pointer;">&times;</button>
        </div>

        <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:14px;padding:16px;margin-bottom:18px">
          <div style="display:flex;justify-content:space-between;align-items:baseline;margin-bottom:8px">
            <span style="font-size:0.85rem;color:#64748b">Monto mensual:</span>
            <strong style="font-size:1.35rem;color:#0f172a">${safePrice} ${!isFree ? '<small style="font-size:0.8rem;font-weight:400;color:#64748b">/ mes</small>' : ''}</strong>
          </div>
          <div style="display:flex;justify-content:space-between;align-items:center;font-size:0.82rem;color:#64748b">
            <span>Cupo de IA incluido:</span>
            <strong style="color:#059669">${plan.generations_per_month.toLocaleString('es-AR')} fotos / mes</strong>
          </div>
        </div>

        <div style="display:flex;flex-direction:column;gap:8px;font-size:0.82rem;color:#475569;margin-bottom:20px">
          <div style="display:flex;align-items:flex-start;gap:8px">
            <span style="color:#10b981;font-weight:bold">✓</span>
            <span>Débito automático mensual verificado por Mercado Pago.</span>
          </div>
          <div style="display:flex;align-items:flex-start;gap:8px">
            <span style="color:#10b981;font-weight:bold">✓</span>
            <span>Si ya tenés un plan pago, tu suscripción anterior se cancela automáticamente al confirmarse la nueva.</span>
          </div>
          <div style="display:flex;align-items:flex-start;gap:8px">
            <span style="color:#10b981;font-weight:bold">✓</span>
            <span>Cancelás en 1 clic en cualquier momento conservando tu cupo hasta el fin del período abonado.</span>
          </div>
        </div>

        <div style="display:flex;gap:10px">
          <button type="button" id="sub-modal-btn-cancel" class="admin-btn-outline" style="flex:1;padding:12px;font-size:0.88rem;cursor:pointer;">
            ✕ Cancelar
          </button>
          <button type="button" id="sub-modal-btn-confirm" class="admin-btn-primary" style="flex:2;padding:12px;font-size:0.88rem;background:#009ee3;border-color:#009ee3;display:inline-flex;align-items:center;justify-content:center;gap:6px;cursor:pointer;">
            <span>${isFree ? 'Activar Plan FREE' : 'Suscribirme con Mercado Pago'}</span>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width:16px;height:16px"><line x1="5" y1="12" x2="19" y2="12"/><polyline points="12 5 19 12 12 19"/></svg>
          </button>
        </div>
      </div>
    `;

    document.body.appendChild(modal);

    const closeModal = () => modal.remove();
    modal.querySelector('#sub-modal-close-x').onclick = closeModal;
    modal.querySelector('#sub-modal-btn-cancel').onclick = closeModal;
    modal.onclick = (e) => { if (e.target === modal) closeModal(); };

    modal.querySelector('#sub-modal-btn-confirm').onclick = async () => {
      const confirmBtn = modal.querySelector('#sub-modal-btn-confirm');
      confirmBtn.disabled = true;
      confirmBtn.innerHTML = '<span>⏳ Conectando con Mercado Pago...</span>';

      try {
        const storeId = S.getActiveStoreId();
        const res = await fetch('/api/subscriptions/create-preapproval', {
          method: 'POST',
          headers: S.getSubscriptionAuthHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify({
            planId: plan.id,
            storeId
          })
        });

        const data = await res.json();
        closeModal();

        if (!res.ok || !data.ok) {
          alert(data.error || 'No se pudo iniciar la suscripción. Verificá tu sesión de administrador.');
          return;
        }

        if (data.type === 'free_instant_activation' || data.scheduledDowngrade !== undefined) {
          if (window.showCustomModal) {
            window.showCustomModal({
              title: 'Plan Actualizado',
              message: data.message || 'Tu plan se actualizó correctamente.',
              icon: 'success',
              buttonText: 'Entendido'
            });
          }
          await S.cargarEstadoSuscripcion();
          S.render();
          return;
        }

        const checkoutUrl = data.init_point || data.sandbox_init_point;
        if (!checkoutUrl) {
          alert('Mercado Pago no devolvió un enlace de suscripción válido.');
          return;
        }

        openMercadoPagoSubscriptionPopup({
          plan,
          initPoint: checkoutUrl,
          preapprovalId: data.preapproval_id || null,
          storeId
        });
      } catch (err) {
        closeModal();
        alert('Error al iniciar suscripción: ' + err.message);
      }
    };
  }

  async function handleCancelSubscription() {
    if (!confirm('¿Estás seguro de que deseás cancelar el débito automático de Mercado Pago?\n\nSe cancelará la renovación de inmediato, conservarás tu plan actual hasta finalizar el período ya abonado y luego pasarás automáticamente al plan FREE (20 fotos IA/mes).')) {
      return;
    }

    try {
      const storeId = S.getActiveStoreId();
      const res = await fetch('/api/subscriptions/cancel', {
        method: 'POST',
        headers: S.getSubscriptionAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ storeId })
      });
      const data = await res.json();
      if (res.ok && data.ok) {
        if (window.showCustomModal) {
          window.showCustomModal({
            title: data.scheduledDowngrade ? 'Cancelación Programada' : 'Suscripción Cancelada',
            message: data.message || 'Tu débito automático de Mercado Pago fue cancelado con éxito.',
            icon: 'info',
            buttonText: 'Entendido'
          });
        }
        await S.cargarEstadoSuscripcion();
        S.render();
      } else {
        alert(data.error || 'No se pudo cancelar la suscripción.');
      }
    } catch (err) {
      alert('Error de conexión: ' + err.message);
    }
  }

  Object.assign(S, {
    verificarSuscripcionEnServidor,
    openMercadoPagoSubscriptionPopup,
    handleSelectPlan,
    handleCancelSubscription
  });
})();
