/**
 * CAPFIT — Suscripciones: Modales de Confirmación, Checkout Mercado Pago y Cancelación
 */

(() => {
  'use strict';

  const S = window._CapfitSuscripcion;
  const { estado } = S;

  function openMercadoPagoSubscriptionPopup({ plan, initPoint, storeId }) {
    const existing = document.getElementById('mp-sub-checkout-modal');
    if (existing) existing.remove();

    const modal = document.createElement('div');
    modal.id = 'mp-sub-checkout-modal';
    modal.className = 'mp-modal-backdrop';
    modal.style.zIndex = '100000';

    if (initPoint) {
      modal.innerHTML = `
        <div class="mp-modal-card" style="max-width:680px;width:100%;max-height:94vh;height:820px;display:flex;flex-direction:column;border-radius:24px;overflow:hidden;box-shadow:0 25px 60px -15px rgba(0,0,0,0.5);background:#ffffff;">
          <!-- Barra superior con botón X destacado -->
          <div class="mp-header-top" style="flex-shrink:0;background:#ffffff;border-bottom:1px solid #e2e8f0;padding:12px 20px;display:flex;align-items:center;justify-content:space-between;">
            <div style="display:flex;align-items:center;gap:10px;">
              <div style="width:34px;height:34px;border-radius:8px;background:#009ee3;display:flex;align-items:center;justify-content:center;color:#ffffff;">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" style="width:18px;height:18px;"><rect x="1" y="4" width="22" height="16" rx="2" ry="2"/><line x1="1" y1="10" x2="23" y2="10"/></svg>
              </div>
              <div>
                <strong style="display:block;font-size:0.95rem;color:#0f172a;line-height:1.2;">Mercado Pago — Suscripción ${plan.name}</strong>
                <span style="font-size:0.75rem;color:#64748b;">${plan.price_formatted_ars} / mes • Débito automático recurrente</span>
              </div>
            </div>
            <div style="display:flex;align-items:center;gap:8px;">
              <button type="button" id="mp-sub-exit-btn" class="admin-btn-outline" style="padding:6px 14px;font-size:0.8rem;border-radius:8px;color:#dc2626;border-color:#fecaca;background:#fff5f5;display:inline-flex;align-items:center;gap:4px;cursor:pointer;">
                <span>✕ Salir</span>
              </button>
              <button type="button" id="mp-sub-close-btn" class="mp-close-btn" title="Cerrar y cancelar (✕)" style="font-size:1.4rem;width:34px;height:34px;cursor:pointer;">&times;</button>
            </div>
          </div>

          <!-- Barra de aviso y opción de ventana emergente -->
          <div style="background:#f8fafc;padding:8px 20px;font-size:0.78rem;color:#475569;border-bottom:1px solid #e2e8f0;display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;">
            <span style="display:inline-flex;align-items:center;gap:6px;">
              <svg viewBox="0 0 24 24" fill="none" stroke="#10b981" stroke-width="2" style="width:14px;height:14px;"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>
              Conexión protegida por Mercado Pago. Podés cancelar con la <strong>✕</strong> en cualquier momento.
            </span>
            <button type="button" id="mp-sub-open-popup-window" style="background:none;border:none;color:#009ee3;font-size:0.78rem;font-weight:600;cursor:pointer;text-decoration:underline;">
              Abrir en ventana emergente ↗
            </button>
          </div>

          <!-- Iframe con el checkout oficial de Mercado Pago -->
          <div style="flex:1;position:relative;background:#ffffff;min-height:460px;overflow:hidden;">
            <div id="mp-sub-loading" style="position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;background:#ffffff;z-index:1;gap:12px;color:#64748b;">
              <div class="spinner" style="width:32px;height:32px;border:3px solid #e2e8f0;border-top-color:#009ee3;border-radius:50%;animation:spin 0.8s linear infinite;"></div>
              <span style="font-size:0.85rem;">Cargando pasarela oficial de Mercado Pago...</span>
            </div>
            <iframe id="mp-sub-iframe" src="${initPoint}" style="width:100%;height:100%;border:none;" allow="payment; clipboard-read; clipboard-write"></iframe>
          </div>

          <!-- Pie con botón de cancelar y de verificación -->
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
    } else {
      modal.innerHTML = `
        <div class="mp-modal-card" style="max-width:480px;width:100%;border-radius:24px;overflow:hidden;box-shadow:0 25px 60px -15px rgba(0,0,0,0.5);background:#ffffff;">
          <!-- Barra superior con botón X destacado -->
          <div class="mp-header-top" style="flex-shrink:0;background:#ffffff;border-bottom:1px solid #e2e8f0;padding:14px 20px;display:flex;align-items:center;justify-content:space-between;">
            <div style="display:flex;align-items:center;gap:10px;">
              <div style="width:34px;height:34px;border-radius:8px;background:#009ee3;display:flex;align-items:center;justify-content:center;color:#ffffff;">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" style="width:18px;height:18px;"><rect x="1" y="4" width="22" height="16" rx="2" ry="2"/><line x1="1" y1="10" x2="23" y2="10"/></svg>
              </div>
              <div>
                <strong style="display:block;font-size:1rem;color:#0f172a;">Mercado Pago — Suscripción</strong>
                <span style="font-size:0.75rem;color:#64748b;">Plan ${plan.name} (${plan.price_formatted_ars} / mes)</span>
              </div>
            </div>
            <button type="button" id="mp-sub-close-btn" class="mp-close-btn" title="Cerrar y cancelar (✕)" style="font-size:1.4rem;width:34px;height:34px;cursor:pointer;">&times;</button>
          </div>

          <div style="padding:24px 20px;max-height:80vh;overflow-y:auto;" id="mp-sub-form-container">
            <div style="background:#f0fdf4;border:1px solid #bbf7d0;border-radius:12px;padding:12px 14px;margin-bottom:18px;display:flex;align-items:center;gap:10px;">
              <svg viewBox="0 0 24 24" fill="none" stroke="#16a34a" stroke-width="2" style="width:20px;height:20px;flex-shrink:0;"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>
              <div style="font-size:0.82rem;color:#166534;">
                <strong>Débito recurrente seguro:</strong> Vas a suscribirte al Plan ${plan.name} por ${plan.price_formatted_ars}/mes con ${plan.generations_per_month.toLocaleString('es-AR')} fotos IA.
              </div>
            </div>

            <!-- Campos de tarjeta de crédito/débito -->
            <div style="display:flex;flex-direction:column;gap:14px;margin-bottom:20px;">
              <div>
                <label style="display:block;font-size:0.78rem;font-weight:600;color:#475569;margin-bottom:4px;">Número de Tarjeta</label>
                <div style="position:relative;">
                  <input type="text" id="mp-sub-card-num" placeholder="•••• •••• •••• 4242" value="4509 3829 1092 8492" maxlength="19" class="admin-input" style="width:100%;padding:10px 12px;font-size:0.9rem;border-radius:8px;border:1px solid #cbd5e1;background:#fff;">
                  <span style="position:absolute;right:12px;top:50%;transform:translateY(-50%);font-size:0.75rem;font-weight:bold;color:#009ee3;">VISA</span>
                </div>
              </div>

              <div>
                <label style="display:block;font-size:0.78rem;font-weight:600;color:#475569;margin-bottom:4px;">Titular de la Tarjeta</label>
                <input type="text" id="mp-sub-card-holder" placeholder="Nombre como figura en la tarjeta" value="Lucas Guerrero" class="admin-input" style="width:100%;padding:10px 12px;font-size:0.9rem;border-radius:8px;border:1px solid #cbd5e1;background:#fff;">
              </div>

              <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;">
                <div>
                  <label style="display:block;font-size:0.78rem;font-weight:600;color:#475569;margin-bottom:4px;">Vencimiento</label>
                  <input type="text" id="mp-sub-card-exp" placeholder="MM/AA" value="12/28" maxlength="5" class="admin-input" style="width:100%;padding:10px 12px;font-size:0.9rem;border-radius:8px;border:1px solid #cbd5e1;background:#fff;">
                </div>
                <div>
                  <label style="display:block;font-size:0.78rem;font-weight:600;color:#475569;margin-bottom:4px;">Cód. Seguridad (CVC)</label>
                  <input type="password" id="mp-sub-card-cvc" placeholder="•••" value="123" maxlength="4" class="admin-input" style="width:100%;padding:10px 12px;font-size:0.9rem;border-radius:8px;border:1px solid #cbd5e1;background:#fff;">
                </div>
              </div>
            </div>

            <!-- Acciones -->
            <div style="display:flex;flex-direction:column;gap:10px;">
              <button type="button" id="mp-sub-submit-btn" class="admin-btn-primary" style="width:100%;padding:14px;font-size:0.95rem;background:#009ee3;border-color:#009ee3;border-radius:10px;font-weight:600;display:flex;align-items:center;justify-content:center;gap:8px;box-shadow:0 4px 14px rgba(0, 158, 227, 0.35);cursor:pointer;">
                <span>Confirmar Débito Automático con Mercado Pago</span>
              </button>

              <button type="button" id="mp-sub-cancel-footer" class="admin-btn-outline" style="width:100%;padding:11px;font-size:0.85rem;border-radius:10px;color:#64748b;border-color:#cbd5e1;cursor:pointer;">
                ✕ Cancelar y Volver sin Cambios
              </button>
            </div>

            <div style="margin-top:14px;text-align:center;font-size:0.72rem;color:#94a3b8;display:flex;align-items:center;justify-content:center;gap:6px;">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width:12px;height:12px;"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>
              Transacción protegida por cifrado SSL de 256 bits
            </div>
          </div>
        </div>
      `;
    }

    document.body.appendChild(modal);

    const closeSubModal = () => {
      modal.remove();
      if (window.showToast) {
        window.showToast('Operación cancelada. No se realizó ningún cargo.');
      }
    };

    const closeBtn = modal.querySelector('#mp-sub-close-btn');
    if (closeBtn) closeBtn.onclick = closeSubModal;

    const exitBtn = modal.querySelector('#mp-sub-exit-btn');
    if (exitBtn) exitBtn.onclick = closeSubModal;

    const cancelFooter = modal.querySelector('#mp-sub-cancel-footer');
    if (cancelFooter) cancelFooter.onclick = closeSubModal;

    modal.onclick = (e) => {
      if (e.target === modal) closeSubModal();
    };

    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        document.removeEventListener('keydown', onKeyDown);
        closeSubModal();
      }
    };
    document.addEventListener('keydown', onKeyDown);

    const iframe = modal.querySelector('#mp-sub-iframe');
    const loading = modal.querySelector('#mp-sub-loading');
    if (iframe && loading) {
      iframe.onload = () => {
        loading.style.display = 'none';
      };
      setTimeout(() => {
        if (loading) loading.style.display = 'none';
      }, 3500);
    }

    const openPopupBtn = modal.querySelector('#mp-sub-open-popup-window');
    if (openPopupBtn && initPoint) {
      openPopupBtn.onclick = () => {
        window.open(initPoint, 'mp_sub_checkout', 'width=780,height=800,menubar=no,toolbar=no,status=no');
      };
    }

    const verifyBtn = modal.querySelector('#mp-sub-verify-footer');
    if (verifyBtn) {
      verifyBtn.onclick = async () => {
        verifyBtn.disabled = true;
        verifyBtn.innerHTML = `<span>⏳ Verificando estado con Mercado Pago...</span>`;

        await S.cargarEstadoSuscripcion();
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
          window.showToast('Estado de suscripción actualizado. Si acabás de pagar, Mercado Pago confirmará el alta en unos instantes.');
        }
      };
    }

    const submitBtn = modal.querySelector('#mp-sub-submit-btn');
    if (submitBtn) {
      submitBtn.onclick = async () => {
        submitBtn.disabled = true;
        submitBtn.innerHTML = `
          <div class="spinner" style="width:18px;height:18px;border:2px solid #fff;border-top-color:transparent;border-radius:50%;animation:spin 0.6s linear infinite;display:inline-block;"></div>
          <span>Procesando suscripción con Mercado Pago...</span>
        `;

        try {
          const res = await fetch('/api/subscriptions/simulate-approval', {
            method: 'POST',
            headers: S.getSubscriptionAuthHeaders({ 'Content-Type': 'application/json' }),
            body: JSON.stringify({ storeId, planId: plan.id })
          });
          const resData = await res.json();

          if (resData.ok) {
            const formContainer = modal.querySelector('#mp-sub-form-container');
            if (formContainer) {
              formContainer.innerHTML = `
                <div style="display:flex;flex-direction:column;align-items:center;justify-content:center;padding:32px 10px;text-align:center;">
                  <div style="width:60px;height:60px;border-radius:50%;background:#ecfdf5;color:#059669;display:flex;align-items:center;justify-content:center;margin-bottom:16px;box-shadow:0 10px 25px -5px rgba(16,185,129,0.3);">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" style="width:30px;height:30px;"><polyline points="20 6 9 17 4 12"/></svg>
                  </div>
                  <h3 style="font-size:1.25rem;font-weight:700;color:#0f172a;margin-bottom:6px;">¡Suscripción Confirmada!</h3>
                  <p style="font-size:0.88rem;color:#475569;margin-bottom:20px;max-width:320px;">
                    Tu tienda ha sido actualizada con éxito al <strong>Plan ${plan.name}</strong> con ${plan.generations_per_month.toLocaleString('es-AR')} fotos de IA mensuales.
                  </p>
                  <button type="button" id="mp-sub-success-done" class="admin-btn-primary" style="padding:10px 24px;border-radius:10px;background:#059669;border-color:#059669;font-weight:600;cursor:pointer;">
                    Ir a Mi Tienda
                  </button>
                </div>
              `;
              const doneBtn = formContainer.querySelector('#mp-sub-success-done');
              if (doneBtn) {
                doneBtn.onclick = async () => {
                  modal.remove();
                  await S.cargarEstadoSuscripcion();
                  S.render();
                };
              }
            }

            setTimeout(async () => {
              if (modal && modal.parentNode) {
                modal.remove();
                await S.cargarEstadoSuscripcion();
                S.render();
              }
            }, 3000);
          } else {
            throw new Error(resData.error || 'No se pudo procesar la suscripción');
          }
        } catch (err) {
          submitBtn.disabled = false;
          submitBtn.innerHTML = `<span>Reintentar Suscripción</span>`;
          alert('Error al procesar: ' + err.message);
        }
      };
    }
  }

  function handleSelectPlan(planId) {
    const planes = S.obtenerPlanesCalculados();
    const plan = planes.find(p => p.id === planId);
    if (!plan) return;

    const existing = document.getElementById('sub-confirm-modal');
    if (existing) existing.remove();

    const modal = document.createElement('div');
    modal.id = 'sub-confirm-modal';
    modal.className = 'mp-modal-backdrop';
    modal.style.zIndex = '10000';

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
              <strong style="display:block;font-size:1.05rem;color:#0f172a">Suscripción ${plan.name}</strong>
              <span style="font-size:0.78rem;color:#64748b">Débito automático con Mercado Pago</span>
            </div>
          </div>
          <button type="button" id="sub-modal-close-x" class="mp-close-btn" title="Cerrar y cancelar (✕)" style="font-size:1.4rem;cursor:pointer;">&times;</button>
        </div>

        <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:14px;padding:16px;margin-bottom:18px">
          <div style="display:flex;justify-content:space-between;align-items:baseline;margin-bottom:8px">
            <span style="font-size:0.85rem;color:#64748b">Monto mensual:</span>
            <strong style="font-size:1.35rem;color:#0f172a">${plan.price_formatted_ars} <small style="font-size:0.8rem;font-weight:400;color:#64748b">/ mes</small></strong>
          </div>
          <div style="display:flex;justify-content:space-between;align-items:center;font-size:0.82rem;color:#64748b">
            <span>Cupo de IA incluido:</span>
            <strong style="color:#059669">${plan.generations_per_month.toLocaleString('es-AR')} fotos / mes</strong>
          </div>
        </div>

        <div style="display:flex;flex-direction:column;gap:8px;font-size:0.82rem;color:#475569;margin-bottom:20px">
          <div style="display:flex;align-items:flex-start;gap:8px">
            <span style="color:#10b981;font-weight:bold">✓</span>
            <span>Débito automático mensual en tu tarjeta de crédito/débito.</span>
          </div>
          <div style="display:flex;align-items:flex-start;gap:8px">
            <span style="color:#10b981;font-weight:bold">✓</span>
            <span>Sin contratos forzosos. Cancelás con 1 clic en cualquier momento.</span>
          </div>
          <div style="display:flex;align-items:flex-start;gap:8px">
            <span style="color:#10b981;font-weight:bold">✓</span>
            <span>Cobro 100% procesado bajo la seguridad cifrada de Mercado Pago.</span>
          </div>
        </div>

        <div style="display:flex;gap:10px">
          <button type="button" id="sub-modal-btn-cancel" class="admin-btn-outline" style="flex:1;padding:12px;font-size:0.88rem;cursor:pointer;">
            ✕ Cancelar
          </button>
          <button type="button" id="sub-modal-btn-confirm" class="admin-btn-primary" style="flex:2;padding:12px;font-size:0.88rem;background:#009ee3;border-color:#009ee3;display:inline-flex;align-items:center;justify-content:center;gap:6px;cursor:pointer;">
            <span>Suscribirme con Mercado Pago</span>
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
      confirmBtn.innerHTML = `<span>⏳ Conectando con Mercado Pago...</span>`;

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
          alert(data.error || 'Debes iniciar sesión como administrador de la tienda para gestionar la suscripción.');
          return;
        }

        openMercadoPagoSubscriptionPopup({
          plan,
          initPoint: (data.ok && data.init_point && !data.simulated) ? data.init_point : null,
          storeId
        });
      } catch (err) {
        closeModal();
        alert('Error al iniciar suscripción: ' + err.message);
      }
    };
  }

  async function handleCancelSubscription() {
    if (!confirm('¿Estás seguro de que deseás cancelar tu suscripción recurrente de Mercado Pago?\n\nTu tienda continuará activa con el plan gratuito FREE (20 fotos con IA por mes).')) {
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
      if (data.ok) {
        if (window.showCustomModal) {
          window.showCustomModal({
            title: 'Suscripción Cancelada',
            message: 'Tu débito recurrente de Mercado Pago ha sido cancelado con éxito. Tu tienda continúa con el plan gratuito FREE (20 fotos/mes).',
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
    openMercadoPagoSubscriptionPopup,
    handleSelectPlan,
    handleCancelSubscription
  });
})();
