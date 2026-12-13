// ── CAPFIT Shared UI Feedback Helpers (Toast, Custom Modal & Alert Override) ──

(() => {
  if (window.__CAPFIT_UI_FEEDBACK_LOADED__) return;
  window.__CAPFIT_UI_FEEDBACK_LOADED__ = true;

  // Toast notification helper
  window.showToast = function(msg) {
    let toast = document.getElementById('toast-notification');
    if (!toast) {
      toast = document.createElement('div');
      toast.id = 'toast-notification';
      toast.className = 'toast-msg';
      document.body.appendChild(toast);
    }
    toast.textContent = msg;
    toast.classList.add('show');
    setTimeout(() => {
      toast.classList.remove('show');
    }, 2800);
  };

  // Custom Modal Helper
  window.showCustomModal = function(options = {}) {
    const {
      title = 'Atención',
      message = '',
      icon = 'warning',
      buttonText = 'Entendido',
      onClose = null
    } = typeof options === 'string' ? { message: options } : options;

    const existing = document.getElementById('custom-app-modal');
    if (existing) existing.remove();

    let iconSvg = '';
    let bgColor = '#fff7ed';
    let strokeColor = '#f59e0b';

    if (icon === 'camera' || icon === 'face') {
      bgColor = '#fef2f2';
      strokeColor = '#ef4444';
      iconSvg = `<svg viewBox="0 0 24 24" fill="none" stroke="${strokeColor}" stroke-width="2" style="width:28px;height:28px"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/></svg>`;
    } else if (icon === 'info') {
      bgColor = '#eff6ff';
      strokeColor = '#3b82f6';
      iconSvg = `<svg viewBox="0 0 24 24" fill="none" stroke="${strokeColor}" stroke-width="2" style="width:28px;height:28px"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>`;
    } else if (icon === 'success') {
      bgColor = '#ecfdf5';
      strokeColor = '#10b981';
      iconSvg = `<svg viewBox="0 0 24 24" fill="none" stroke="${strokeColor}" stroke-width="2" style="width:28px;height:28px"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>`;
    } else {
      bgColor = '#fff7ed';
      strokeColor = '#f59e0b';
      iconSvg = `<svg viewBox="0 0 24 24" fill="none" stroke="${strokeColor}" stroke-width="2" style="width:28px;height:28px"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>`;
    }

    const backdrop = document.createElement('div');
    backdrop.id = 'custom-app-modal';
    backdrop.className = 'mp-modal-backdrop';
    backdrop.style.zIndex = '10000';

    backdrop.innerHTML = `
      <div class="custom-modal-card" style="
        background:#ffffff;
        border-radius:24px;
        padding:26px 22px;
        width:100%;
        max-width:390px;
        text-align:center;
        box-shadow:0 25px 50px -12px rgba(15, 23, 42, 0.35);
        border:1px solid #f1f5f9;
        animation: mpSlideUp 0.25s cubic-bezier(0.16, 1, 0.3, 1) forwards;
      ">
        <div style="
          width:56px;
          height:56px;
          border-radius:50%;
          background:${bgColor};
          display:flex;
          align-items:center;
          justify-content:center;
          margin:0 auto 16px auto;
        ">
          ${iconSvg}
        </div>
        <h3 style="font-size:1.15rem;font-weight:800;color:#0f172a;margin-bottom:8px;line-height:1.3">${title}</h3>
        <p style="font-size:0.9rem;color:#475569;line-height:1.55;margin-bottom:22px;white-space:pre-line">${message}</p>
        <button id="btn-close-custom-modal" style="
          width:100%;
          padding:12px 16px;
          background:#0f172a;
          color:#ffffff;
          border:none;
          border-radius:14px;
          font-weight:700;
          font-size:0.92rem;
          cursor:pointer;
          box-shadow:0 4px 12px rgba(15,23,42,0.15);
          transition:transform 0.15s ease, background 0.15s ease;
        ">${buttonText}</button>
      </div>
    `;

    document.body.appendChild(backdrop);

    const closeBtn = backdrop.querySelector('#btn-close-custom-modal');
    const closeModal = () => {
      backdrop.remove();
      if (typeof onClose === 'function') onClose();
    };

    closeBtn.addEventListener('click', closeModal);
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) closeModal();
    });

    const handleEsc = (e) => {
      if (e.key === 'Escape') {
        closeModal();
        document.removeEventListener('keydown', handleEsc);
      }
    };
    document.addEventListener('keydown', handleEsc);
  };

  // Override window.alert with custom modal
  window.alert = function(msg) {
    let title = 'Atención';
    let icon = 'warning';
    let cleanMsg = String(msg || '');

    if (cleanMsg.includes('⚠️')) {
      cleanMsg = cleanMsg.replace(/⚠️/g, '').trim();
    }

    const lower = cleanMsg.toLowerCase();
    if (lower.includes('rostro')) {
      title = 'Detección de rostro';
      icon = 'face';
    } else if (lower.includes('cámara')) {
      title = 'Acceso a cámara';
      icon = 'camera';
    } else if (lower.includes('gorra') || lower.includes('catálogo')) {
      title = 'Probar Gorra';
      icon = 'info';
    }

    window.showCustomModal({
      title,
      message: cleanMsg,
      icon,
      buttonText: 'Entendido'
    });
  };
})();
