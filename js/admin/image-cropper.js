// ── CAPFIT Admin Image Cropper & Square WebP Uploader ──

(() => {
  const A = window._CapfitAdmin;

  function cropAndConvertToSquareWebP(file, targetSize = 600) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('Error al leer el archivo de imagen'));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error('Formato de imagen inválido o corrupto'));
        img.onload = () => {
          const modal = document.createElement('div');
          modal.className = 'crop-modal-backdrop';
          modal.id = 'capfit-crop-modal';

          modal.innerHTML = `
            <div class="crop-modal-card">
              <div class="crop-modal-header">
                <h3>Recortar y Optimizar Prenda</h3>
                <button type="button" class="modal-close-btn" id="crop-btn-cancel-x">×</button>
              </div>
              <div class="crop-modal-body">
                <div class="crop-canvas-wrapper" id="crop-canvas-box">
                  <canvas id="crop-preview-canvas" width="320" height="320"></canvas>
                  <div class="crop-overlay-grid"></div>
                </div>

                <div class="crop-controls">
                  <div class="crop-zoom-row">
                    <span>🔍 Zoom:</span>
                    <input type="range" id="crop-zoom-range" class="crop-zoom-slider" min="1" max="3" step="0.05" value="1">
                    <span id="crop-zoom-val" style="min-width:32px;text-align:right">1.0x</span>
                  </div>
                  <div class="crop-info-pill">
                    <span>Arrostrá la imagen para encuadrar la prenda</span>
                    <span class="crop-badge-webp">Formato WebP (Cuadrado)</span>
                  </div>
                </div>
              </div>
              <div class="crop-modal-footer">
                <button type="button" class="admin-btn-outline" id="crop-btn-cancel">Cancelar</button>
                <button type="button" class="admin-btn-primary" id="crop-btn-confirm" style="display:inline-flex;align-items:center;gap:6px">
                  <span>Guardar como .webp</span>
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width:16px;height:16px"><polyline points="20 6 9 17 4 12"/></svg>
                </button>
              </div>
            </div>
          `;

          document.body.appendChild(modal);

          const canvas = modal.querySelector('#crop-preview-canvas');
          const ctx = canvas.getContext('2d');
          const zoomSlider = modal.querySelector('#crop-zoom-range');
          const zoomVal = modal.querySelector('#crop-zoom-val');
          const wrapper = modal.querySelector('#crop-canvas-box');

          const canvasSize = 320;
          canvas.width = canvasSize;
          canvas.height = canvasSize;

          let zoom = 1;
          let panX = 0;
          let panY = 0;
          let isDragging = false;
          let startDragX = 0;
          let startDragY = 0;

          const baseScale = Math.max(canvasSize / img.width, canvasSize / img.height);

          function redraw() {
            ctx.clearRect(0, 0, canvasSize, canvasSize);
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, canvasSize, canvasSize);

            const curScale = baseScale * zoom;
            const drawW = img.width * curScale;
            const drawH = img.height * curScale;

            const maxPanX = Math.max(0, (drawW - canvasSize) / 2);
            const maxPanY = Math.max(0, (drawH - canvasSize) / 2);
            panX = Math.min(maxPanX, Math.max(-maxPanX, panX));
            panY = Math.min(maxPanY, Math.max(-maxPanY, panY));

            const posX = (canvasSize - drawW) / 2 + panX;
            const posY = (canvasSize - drawH) / 2 + panY;

            ctx.drawImage(img, posX, posY, drawW, drawH);
          }

          redraw();

          zoomSlider.addEventListener('input', (e) => {
            zoom = parseFloat(e.target.value);
            zoomVal.textContent = zoom.toFixed(1) + 'x';
            redraw();
          });

          function onPointerDown(clientX, clientY) {
            isDragging = true;
            startDragX = clientX - panX;
            startDragY = clientY - panY;
          }

          function onPointerMove(clientX, clientY) {
            if (!isDragging) return;
            panX = clientX - startDragX;
            panY = clientY - startDragY;
            redraw();
          }

          function onPointerUp() {
            isDragging = false;
          }

          const handleMouseMove = (e) => onPointerMove(e.clientX, e.clientY);
          const handleTouchMove = (e) => {
            if (isDragging && e.touches.length === 1) {
              onPointerMove(e.touches[0].clientX, e.touches[0].clientY);
            }
          };

          wrapper.addEventListener('mousedown', (e) => onPointerDown(e.clientX, e.clientY));
          window.addEventListener('mousemove', handleMouseMove);
          window.addEventListener('mouseup', onPointerUp);

          wrapper.addEventListener('touchstart', (e) => {
            if (e.touches.length === 1) {
              onPointerDown(e.touches[0].clientX, e.touches[0].clientY);
            }
          }, { passive: true });
          window.addEventListener('touchmove', handleTouchMove, { passive: true });
          window.addEventListener('touchend', onPointerUp);

          function cleanup() {
            window.removeEventListener('mousemove', handleMouseMove);
            window.removeEventListener('mouseup', onPointerUp);
            window.removeEventListener('touchmove', handleTouchMove);
            window.removeEventListener('touchend', onPointerUp);
            modal.remove();
          }

          modal.querySelector('#crop-btn-cancel').onclick = () => {
            cleanup();
            reject(new Error('Recorte cancelado por el usuario'));
          };
          modal.querySelector('#crop-btn-cancel-x').onclick = () => {
            cleanup();
            reject(new Error('Recorte cancelado por el usuario'));
          };

          modal.querySelector('#crop-btn-confirm').onclick = () => {
            const exportCanvas = document.createElement('canvas');
            exportCanvas.width = targetSize;
            exportCanvas.height = targetSize;
            const expCtx = exportCanvas.getContext('2d');

            expCtx.fillStyle = '#ffffff';
            expCtx.fillRect(0, 0, targetSize, targetSize);

            const scaleRatio = targetSize / canvasSize;
            const finalScale = baseScale * zoom * scaleRatio;
            const drawW = img.width * finalScale;
            const drawH = img.height * finalScale;
            const posX = (targetSize - drawW) / 2 + (panX * scaleRatio);
            const posY = (targetSize - drawH) / 2 + (panY * scaleRatio);

            expCtx.drawImage(img, posX, posY, drawW, drawH);

            let webpDataUrl = exportCanvas.toDataURL('image/webp', 0.90);
            if (!webpDataUrl.startsWith('data:image/webp')) {
              webpDataUrl = exportCanvas.toDataURL('image/png');
            }

            const cleanName = (file.name || 'prenda').replace(/\.[^/.]+$/, '') + '.webp';
            cleanup();
            resolve({
              base64: webpDataUrl,
              filename: cleanName
            });
          };
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }

  async function uploadImageFile(file) {
    const processed = await cropAndConvertToSquareWebP(file, 600);
    const res = await fetch(`/api/admin/upload${A.getStoreQuery()}`, {
      method: 'POST',
      headers: A.getAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({
        filename: processed.filename,
        base64: processed.base64
      })
    });
    const data = await res.json();
    if (!res.ok || !data.ok) throw new Error(data.error || 'Fallo al subir imagen optimizada');
    return data.url;
  }

  Object.assign(A, {
    cropAndConvertToSquareWebP,
    uploadImageFile
  });
})();
