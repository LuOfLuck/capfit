// ── CAPFIT Admin Catalog Tab, Stock/Price Quick Edits & Product Modals ──

(() => {
  const A = window._CapfitAdmin;
  const { state } = A;

  async function updateProductStock(id, newStock) {
    const stockVal = Math.max(0, parseInt(newStock, 10) || 0);
    try {
      const res = await fetch(`/api/admin/products/${encodeURIComponent(id)}${A.getStoreQuery()}`, {
        method: 'PUT',
        headers: A.getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ stock: stockVal })
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || 'Error al actualizar stock');

      const p = state.products.find(item => item.id === id);
      if (p) p.stock = stockVal;

      if (window.showToast) window.showToast(`Stock de "${p ? p.nombre : id}" actualizado: ${stockVal} un.`);
      if (window.Catalogo) window.Catalogo.reload();
      if (A.renderMetrics) A.renderMetrics();
      renderProductsTable();
    } catch (e) {
      alert('No se pudo actualizar el stock: ' + e.message);
    }
  }

  async function updateProductPrice(id, newPrice, newPrevPrice = null) {
    const priceVal = Math.max(0, parseFloat(newPrice) || 0);
    try {
      const payload = { precio: priceVal };
      if (newPrevPrice !== null) {
        payload.precioAnterior = newPrevPrice ? Math.max(0, parseFloat(newPrevPrice)) : null;
      }

      const res = await fetch(`/api/admin/products/${encodeURIComponent(id)}${A.getStoreQuery()}`, {
        method: 'PUT',
        headers: A.getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || 'Error al actualizar precio');

      const p = state.products.find(item => item.id === id);
      if (p) {
        p.precio = priceVal;
        if (newPrevPrice !== null) p.precioAnterior = payload.precioAnterior;
      }

      if (window.showToast) window.showToast(`Precio actualizado: ${A.formatPrecio(priceVal)}`);
      if (window.Catalogo) window.Catalogo.reload();
      if (A.renderMetrics) A.renderMetrics();
      renderProductsTable();
    } catch (e) {
      alert('No se pudo actualizar el precio: ' + e.message);
    }
  }

  async function deleteProduct(id) {
    const prod = state.products.find(p => p.id === id);
    const prodName = prod ? prod.nombre : id;

    if (!confirm(`¿Estás seguro de que querés eliminar "${prodName}" del catálogo? Esta acción no se puede deshacer.`)) {
      return;
    }

    try {
      const res = await fetch(`/api/admin/products/${encodeURIComponent(id)}${A.getStoreQuery()}`, {
        method: 'DELETE',
        headers: A.getAuthHeaders()
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || 'Error al eliminar');

      state.products = state.products.filter(p => p.id !== id);
      if (window.showToast) window.showToast(`"${prodName}" fue eliminado del catálogo`);
      if (window.Catalogo) window.Catalogo.reload();
      if (A.renderMetrics) A.renderMetrics();
      renderProductsTable();
    } catch (e) {
      alert('Error eliminando producto: ' + e.message);
    }
  }

  function renderCatalogTab(container) {
    container.innerHTML = `
      <div class="admin-panel-card">
        <!-- Store Database Sync Banner -->
        <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;padding:10px 14px;margin-bottom:14px;display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px">
          <button class="admin-btn-sec-sm" onclick="AdminPanel.syncCatalogToFirestore()" title="Forzar sincronización de este catálogo en Firestore" style="display:inline-flex;align-items:center;gap:6px">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width:13px;height:13px"><polyline points="23 4 23 10 17 10"/><polyline points="1 20 1 14 7 14"/><path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"/></svg>
            Sincronizar con Firestore
          </button>
        </div>

        <div class="admin-card-header-actions">
          <div class="admin-search-filter-row">
            <div class="admin-search-input-wrap">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
              <input type="text" id="admin-prod-search" placeholder="Buscar por nombre, marca o colección..." value="${A.escapeHtml(state.productSearch)}" oninput="AdminPanel.filterProducts(this.value)">
            </div>
            <div class="admin-filter-select-wrap">
              <select id="admin-type-filter-select" onchange="AdminPanel.filterType(this.value)">
                <option value="todos" ${state.productTypeFilter === 'todos' ? 'selected' : ''}>Todos los tipos</option>
                <option value="gorra" ${state.productTypeFilter === 'gorra' ? 'selected' : ''}>🧢 Gorras</option>
                <option value="anteojos" ${state.productTypeFilter === 'anteojos' ? 'selected' : ''}>🕶️ Anteojos</option>
                <option value="gorro" ${state.productTypeFilter === 'gorro' ? 'selected' : ''}>🧶 Gorros / Beanies</option>
              </select>
            </div>
            <div class="admin-filter-select-wrap">
              <select id="admin-stock-filter-select" onchange="AdminPanel.filterStock(this.value)">
                <option value="todos" ${state.productStockFilter === 'todos' ? 'selected' : ''}>Todos los niveles de stock</option>
                <option value="bajo" ${state.productStockFilter === 'bajo' ? 'selected' : ''}>Stock crítico (≤ 5 unidades)</option>
                <option value="agotado" ${state.productStockFilter === 'agotado' ? 'selected' : ''}>Agotados (0 unidades)</option>
                <option value="disponible" ${state.productStockFilter === 'disponible' ? 'selected' : ''}>Con stock (> 5 unidades)</option>
              </select>
            </div>
          </div>
          <button class="admin-btn-primary" onclick="AdminPanel.openNewProductModal()">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width:16px;height:16px"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
            + Nuevo Producto
          </button>
        </div>

        <div id="admin-products-table-wrap" class="admin-table-container"></div>
      </div>
    `;

    renderProductsTable();
  }

  function renderProductsTable() {
    const tableWrap = document.getElementById('admin-products-table-wrap');
    if (!tableWrap) return;

    let list = [...state.products];

    if (state.productSearch.trim()) {
      const q = state.productSearch.toLowerCase().trim();
      list = list.filter(p =>
        p.nombre.toLowerCase().includes(q) ||
        (p.marca && p.marca.toLowerCase().includes(q)) ||
        (p.coleccion && p.coleccion.toLowerCase().includes(q)) ||
        (p.id && p.id.toLowerCase().includes(q))
      );
    }

    if (state.productTypeFilter !== 'todos') {
      list = list.filter(p => {
        const t = (p.tipo || p.categoria || 'gorra').toLowerCase();
        if (state.productTypeFilter === 'anteojos') {
          return t === 'anteojos' || t === 'anteojo';
        }
        return t === state.productTypeFilter;
      });
    }

    if (state.productStockFilter === 'bajo') {
      list = list.filter(p => (p.stock !== undefined && p.stock <= 5 && p.stock > 0));
    } else if (state.productStockFilter === 'agotado') {
      list = list.filter(p => (p.stock !== undefined && p.stock === 0));
    } else if (state.productStockFilter === 'disponible') {
      list = list.filter(p => (p.stock === undefined || p.stock > 5));
    }

    if (list.length === 0) {
      const isFiltered = Boolean(
        (state.productSearch && state.productSearch.trim() !== '') ||
        state.productTypeFilter !== 'todos' ||
        state.productStockFilter !== 'todos'
      );
      tableWrap.innerHTML = `
        <div class="admin-empty-state" style="padding:48px 20px;text-align:center">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" style="width:48px;height:48px;margin:0 auto 12px;color:#94a3b8"><polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 17 12 22 22 17"/><polyline points="2 12 12 17 22 12"/></svg>
          <h4 style="font-size:1.1rem;font-weight:700;color:#1e293b;margin-bottom:6px">${isFiltered ? 'No se encontraron productos' : 'Tu catálogo está listo y vacío'}</h4>
          <p style="font-size:0.88rem;color:#64748b;max-width:440px;margin:0 auto 18px">${isFiltered ? 'Probá cambiando los términos de búsqueda o los filtros de tipo y stock.' : 'Aún no tenés prendas registradas en tu tienda. Comenzá publicando tu primer producto.'}</p>
          ${!isFiltered ? `
            <button type="button" class="admin-btn-primary" onclick="AdminPanel.openNewProductModal()" style="display:inline-flex;align-items:center;gap:8px;margin:0 auto">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width:18px;height:18px"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
              Crear Mi Primer Producto
            </button>
          ` : ''}
        </div>
      `;
      return;
    }

    tableWrap.innerHTML = `
      <table class="admin-data-table">
        <thead>
          <tr>
            <th style="width:70px">Foto</th>
            <th>Producto & Colección</th>
            <th style="width:160px">Precio Actual</th>
            <th style="width:140px">Precio Anterior</th>
            <th style="width:180px">Control de Stock</th>
            <th style="width:110px">Badge</th>
            <th style="width:140px;text-align:right">Acciones</th>
          </tr>
        </thead>
        <tbody>
          ${list.map(p => {
            const stockVal = p.stock !== undefined ? p.stock : 10;
            let stockBadgeClass = 'stock-ok';
            let stockLabel = `${stockVal} un.`;
            if (stockVal === 0) {
              stockBadgeClass = 'stock-out';
              stockLabel = 'Agotado';
            } else if (stockVal <= 5) {
              stockBadgeClass = 'stock-low';
              stockLabel = `Crítico (${stockVal})`;
            }

            const isAnteojos = p.tipo === 'anteojos' || p.tipo === 'anteojo';
            const isGorro = p.tipo === 'gorro';
            const typeLabel = isAnteojos ? '🕶️ Anteojos' : (isGorro ? '🧶 Gorro' : '🧢 Gorra');

            return `
              <tr id="admin-row-${p.id}">
                <td>
                  <div class="admin-thumb-box" onclick="AdminPanel.triggerPhotoUpload('${p.id}')" title="Clic para cambiar foto">
                    <img src="${p.imgPreview || (isAnteojos ? 'assets/anteojos/ant_arg.png' : 'assets/gorras/Gorra_negra_frente.webp')}" alt="${A.escapeHtml(p.nombre)}">
                    <span class="thumb-edit-overlay">
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/></svg>
                    </span>
                  </div>
                </td>
                <td>
                  <div class="admin-product-cell-info">
                    <strong class="prod-cell-name">${A.escapeHtml(p.nombre)}</strong>
                    <div class="prod-cell-sub">
                      <span style="font-weight:600;color:var(--gray-800)">${typeLabel}</span> • <span>${A.escapeHtml(p.marca || 'CAPFIT')}</span> • <span>${A.escapeHtml(p.coleccion || 'Urbana')}</span> • <small class="text-mono">${A.escapeHtml(p.id)}</small>
                    </div>
                  </div>
                </td>
                <td>
                  <div class="admin-inline-edit-price">
                    <span class="currency-prefix">$</span>
                    <input type="number" step="100" min="0" value="${p.precio || 0}"
                      id="price-input-${p.id}"
                      onchange="AdminPanel.handleInlinePriceChange('${p.id}', this.value)"
                      class="admin-table-input price-input">
                  </div>
                </td>
                <td>
                  <div class="admin-inline-edit-price">
                    <span class="currency-prefix">$</span>
                    <input type="number" step="100" min="0" value="${p.precioAnterior || ''}" placeholder="Sin oferta"
                      id="prev-price-input-${p.id}"
                      onchange="AdminPanel.handleInlinePrevPriceChange('${p.id}', this.value)"
                      class="admin-table-input prev-price-input">
                  </div>
                </td>
                <td>
                  <div class="admin-stock-control-cell">
                    <button class="btn-stock-adj minus" onclick="AdminPanel.adjustStock('${p.id}', -1)" title="Restar 1">-</button>
                    <input type="number" min="0" value="${stockVal}"
                      id="stock-input-${p.id}"
                      onchange="AdminPanel.updateProductStock('${p.id}', this.value)"
                      class="admin-table-input stock-input">
                    <button class="btn-stock-adj plus" onclick="AdminPanel.adjustStock('${p.id}', 1)" title="Sumar 1">+</button>
                    <span class="admin-stock-pill ${stockBadgeClass}">${stockLabel}</span>
                  </div>
                </td>
                <td>
                  ${p.badge ? `<span class="badge-pill badge-${p.badge.toLowerCase().replace(/\s+/g, '-')}">${A.escapeHtml(p.badge)}</span>` : '<span style="color:#94a3b8;font-size:0.75rem">—</span>'}
                </td>
                <td style="text-align:right">
                  <div class="admin-row-actions">
                    <button class="admin-action-icon-btn" onclick="AdminPanel.openEditProductModal('${p.id}')" title="Editar detalles completos">
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
                    </button>
                    <button class="admin-action-icon-btn" onclick="AdminPanel.triggerPhotoUpload('${p.id}')" title="Subir nueva foto">
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>
                    </button>
                    <button class="admin-action-icon-btn danger" onclick="AdminPanel.deleteProduct('${p.id}')" title="Eliminar producto">
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><line x1="10" y1="11" x2="10" y2="17"/><line x1="14" y1="11" x2="14" y2="17"/></svg>
                    </button>
                  </div>
                </td>
              </tr>
            `;
          }).join('')}
        </tbody>
      </table>
    `;
  }

  function renderNewProductTab(container) {
    container.innerHTML = `
      <div class="admin-panel-card" style="max-width:860px;margin:0 auto">
        <div class="admin-form-header">
          <h3>Cargar Nueva Gorra al Catálogo</h3>
          <p>Completá los datos y subí la foto. La gorra estará disponible de inmediato en la tienda y en el probador con IA.</p>
        </div>

        <form class="admin-product-form" onsubmit="event.preventDefault(); AdminPanel.submitNewProduct();">
          <div class="admin-form-grid">
            <div class="admin-field-group">
              <label for="new-prod-name">Nombre del Producto *</label>
              <input type="text" id="new-prod-name" placeholder="Ej: Urbana Trucker Negra" required>
            </div>

            <div class="admin-field-group">
              <label for="new-prod-brand">Marca</label>
              <input type="text" id="new-prod-brand" placeholder="Ej: CAPFIT" value="CAPFIT">
            </div>

            <div class="admin-field-group">
              <label for="new-prod-collec">Colección</label>
              <input type="text" id="new-prod-collec" placeholder="Ej: Urbana, Sport, Edición Limitada" value="Urbana">
            </div>

            <div class="admin-field-group">
              <label for="new-prod-type">Tipo de Accesorio</label>
              <select id="new-prod-type">
                <option value="gorra" selected>Gorra</option>
                <option value="anteojos">Anteojos</option>
                <option value="gorro">Gorro / Beanie</option>
              </select>
            </div>

            <div class="admin-field-group">
              <label for="new-prod-price">Precio de Venta ($) *</label>
              <input type="number" id="new-prod-price" placeholder="24900" min="0" step="100" required>
            </div>

            <div class="admin-field-group">
              <label for="new-prod-prev-price">Precio Anterior ($ tachado para oferta)</label>
              <input type="number" id="new-prod-prev-price" placeholder="Opcional, ej: 29900" min="0" step="100">
            </div>

            <div class="admin-field-group">
              <label for="new-prod-stock">Stock Inicial (unidades) *</label>
              <input type="number" id="new-prod-stock" placeholder="10" min="0" value="12" required>
            </div>

            <div class="admin-field-group">
              <label for="new-prod-badge">Distintivo / Badge</label>
              <select id="new-prod-badge">
                <option value="">Sin distintivo</option>
                <option value="Nuevo">Nuevo</option>
                <option value="Más vendido">Más vendido</option>
                <option value="Oferta">Oferta</option>
                <option value="Edición Limitada">Edición Limitada</option>
              </select>
            </div>
          </div>

          <!-- Image Upload Zone -->
          <div class="admin-image-upload-section">
            <label class="section-label">Foto del Producto (Vista Previa & Probador IA)</label>
            <div class="upload-dropzone" id="new-prod-dropzone" onclick="document.getElementById('new-prod-file-input').click()">
              <input type="file" id="new-prod-file-input" accept="image/jpeg,image/png,image/webp" style="display:none" onchange="AdminPanel.handleNewProductImageSelect(this)">
              <div class="dropzone-content" id="new-prod-dropzone-content">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" class="upload-icon"><rect x="3" y="3" width="18" height="18" rx="2" ry="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/></svg>
                <strong>Hacé clic o arrastrá la foto de la gorra acá</strong>
                <p>Formatos admitidos: WebP, PNG o JPG (Fondo blanco o neutro recomendado)</p>
              </div>
              <img id="new-prod-preview-img" class="dropzone-preview-img" style="display:none" alt="Previsualización">
            </div>
            <input type="hidden" id="new-prod-img-url" value="assets/gorras/Gorra_negra_frente.webp">
          </div>

          <!-- Color Variants Manager -->
          <div class="admin-colors-builder">
            <label class="section-label">Colores Disponibles</label>
            <div class="colors-chips-list" id="new-prod-colors-list">
              <span class="color-chip" data-name="Negro" data-hex="#111111">
                <span class="chip-dot" style="background:#111111"></span>
                Negro
                <button type="button" onclick="this.parentElement.remove()">×</button>
              </span>
            </div>
            <div class="add-color-row">
              <input type="color" id="color-picker-input" value="#2563eb">
              <input type="text" id="color-name-input" placeholder="Nombre (ej: Azul Francia)">
              <button type="button" class="admin-btn-sec-sm" onclick="AdminPanel.addColorVariant()">
                + Agregar Color
              </button>
            </div>
          </div>

          <!-- Details tags -->
          <div class="admin-field-group full-width">
            <label for="new-prod-details">Detalles / Características (separados por comas)</label>
            <input type="text" id="new-prod-details" value="Algodón premium, Ajuste regulable, Unisex, Logo bordado">
          </div>

          <div class="admin-form-actions">
            <button type="button" class="admin-btn-outline" onclick="AdminPanel.switchTab('catalogo')">
              Cancelar
            </button>
            <button type="submit" class="admin-btn-primary" id="btn-save-new-product">
              Guardar y Publicar en Tienda
            </button>
          </div>
        </form>
      </div>
    `;

    setupDropzoneListeners('new-prod-dropzone', 'new-prod-file-input', (url) => {
      document.getElementById('new-prod-img-url').value = url;
      const previewImg = document.getElementById('new-prod-preview-img');
      const content = document.getElementById('new-prod-dropzone-content');
      if (previewImg && content) {
        previewImg.src = url;
        previewImg.style.display = 'block';
        content.style.display = 'none';
      }
    });
  }

  function openEditProductModal(id) {
    const p = state.products.find(item => item.id === id);
    if (!p) return;
    state.editingProduct = p;

    const existing = document.getElementById('admin-edit-modal');
    if (existing) existing.remove();

    const modal = document.createElement('div');
    modal.id = 'admin-edit-modal';
    modal.className = 'admin-modal-backdrop';
    modal.innerHTML = `
      <div class="admin-modal-card">
        <div class="admin-modal-header">
          <h3>Editar Producto: ${A.escapeHtml(p.nombre)}</h3>
          <button class="modal-close-btn" onclick="document.getElementById('admin-edit-modal').remove()">×</button>
        </div>

        <form class="admin-modal-body" onsubmit="event.preventDefault(); AdminPanel.submitEditProduct('${p.id}');">
          <div class="admin-form-grid">
            <div class="admin-field-group">
              <label>Nombre *</label>
              <input type="text" id="edit-prod-name" value="${A.escapeHtml(p.nombre)}" required>
            </div>
            <div class="admin-field-group">
              <label>Marca</label>
              <input type="text" id="edit-prod-brand" value="${A.escapeHtml(p.marca || 'CAPFIT')}">
            </div>
            <div class="admin-field-group">
              <label>Colección</label>
              <input type="text" id="edit-prod-collec" value="${A.escapeHtml(p.coleccion || 'Urbana')}">
            </div>
            <div class="admin-field-group">
              <label>Tipo</label>
              <select id="edit-prod-type">
                <option value="gorra" ${p.tipo === 'gorra' ? 'selected' : ''}>Gorra</option>
                <option value="anteojos" ${p.tipo === 'anteojos' ? 'selected' : ''}>Anteojos</option>
                <option value="gorro" ${p.tipo === 'gorro' ? 'selected' : ''}>Gorro</option>
              </select>
            </div>
            <div class="admin-field-group">
              <label>Precio Actual ($) *</label>
              <input type="number" id="edit-prod-price" value="${p.precio}" min="0" step="100" required>
            </div>
            <div class="admin-field-group">
              <label>Precio Anterior ($)</label>
              <input type="number" id="edit-prod-prev-price" value="${p.precioAnterior || ''}" placeholder="Sin oferta">
            </div>
            <div class="admin-field-group">
              <label>Stock (unidades) *</label>
              <input type="number" id="edit-prod-stock" value="${p.stock !== undefined ? p.stock : 10}" min="0" required>
            </div>
            <div class="admin-field-group">
              <label>Distintivo / Badge</label>
              <select id="edit-prod-badge">
                <option value="" ${!p.badge ? 'selected' : ''}>Sin distintivo</option>
                <option value="Nuevo" ${p.badge === 'Nuevo' ? 'selected' : ''}>Nuevo</option>
                <option value="Más vendido" ${p.badge === 'Más vendido' ? 'selected' : ''}>Más vendido</option>
                <option value="Oferta" ${p.badge === 'Oferta' ? 'selected' : ''}>Oferta</option>
                <option value="Edición Limitada" ${p.badge === 'Edición Limitada' ? 'selected' : ''}>Edición Limitada</option>
              </select>
            </div>
          </div>

          <div class="admin-field-group full-width" style="margin-top:14px">
            <label>Imagen Preview (Ruta o URL)</label>
            <div style="display:flex;gap:10px;align-items:center">
              <input type="text" id="edit-prod-img" value="${A.escapeHtml(p.imgPreview || '')}" style="flex:1">
              <button type="button" class="admin-btn-sec-sm" onclick="AdminPanel.triggerModalPhotoUpload()">
                Subir Archivo
              </button>
            </div>
            <input type="file" id="modal-file-upload-input" accept="image/jpeg,image/png,image/webp" style="display:none" onchange="AdminPanel.handleModalImageSelect(this)">
          </div>

          <div class="admin-field-group full-width" style="margin-top:14px">
            <label>Detalles / Atributos (separados por comas)</label>
            <input type="text" id="edit-prod-details" value="${A.escapeHtml((p.detalles || []).join(', '))}">
          </div>

          <div class="admin-modal-footer">
            <button type="button" class="admin-btn-outline" onclick="document.getElementById('admin-edit-modal').remove()">Cancelar</button>
            <button type="submit" class="admin-btn-primary">Guardar Cambios</button>
          </div>
        </form>
      </div>
    `;

    document.body.appendChild(modal);
  }

  async function submitEditProduct(id) {
    const name = document.getElementById('edit-prod-name')?.value?.trim();
    const brand = document.getElementById('edit-prod-brand')?.value?.trim();
    const collec = document.getElementById('edit-prod-collec')?.value?.trim();
    const type = document.getElementById('edit-prod-type')?.value;
    const price = parseFloat(document.getElementById('edit-prod-price')?.value) || 0;
    const prevPriceVal = document.getElementById('edit-prod-prev-price')?.value;
    const prevPrice = prevPriceVal ? parseFloat(prevPriceVal) : null;
    const stock = parseInt(document.getElementById('edit-prod-stock')?.value, 10) || 0;
    const badge = document.getElementById('edit-prod-badge')?.value || null;
    const imgPreview = document.getElementById('edit-prod-img')?.value?.trim();
    const detailsRaw = document.getElementById('edit-prod-details')?.value || '';
    const detalles = detailsRaw.split(',').map(s => s.trim()).filter(Boolean);

    try {
      const res = await fetch(`/api/admin/products/${encodeURIComponent(id)}${A.getStoreQuery()}`, {
        method: 'PUT',
        headers: A.getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          nombre: name,
          marca: brand,
          coleccion: collec,
          tipo: type,
          precio: price,
          precioAnterior: prevPrice,
          stock: stock,
          badge: badge,
          imgPreview: imgPreview,
          imgFrontal: imgPreview,
          detalles: detalles
        })
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || 'Error al guardar cambios');

      const modal = document.getElementById('admin-edit-modal');
      if (modal) modal.remove();

      if (window.showToast) window.showToast(`Producto "${name}" actualizado con éxito`);
      await A.refreshData();
      if (window.Catalogo) window.Catalogo.reload();
    } catch (e) {
      alert('Error guardando cambios: ' + e.message);
    }
  }

  function triggerPhotoUpload(productId) {
    let input = document.getElementById('hidden-admin-photo-input');
    if (!input) {
      input = document.createElement('input');
      input.type = 'file';
      input.id = 'hidden-admin-photo-input';
      input.accept = 'image/jpeg,image/png,image/webp';
      input.style.display = 'none';
      document.body.appendChild(input);
    }

    input.onchange = async () => {
      if (!input.files || !input.files[0]) return;
      const file = input.files[0];
      if (window.showToast) window.showToast('Subiendo foto del producto...');
      try {
        const uploadedUrl = await A.uploadImageFile(file);
        const res = await fetch(`/api/admin/products/${encodeURIComponent(productId)}${A.getStoreQuery()}`, {
          method: 'PUT',
          headers: A.getAuthHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify({
            imgPreview: uploadedUrl,
            imgFrontal: uploadedUrl
          })
        });
        const data = await res.json();
        if (!res.ok || !data.ok) throw new Error(data.error || 'Error al asociar imagen');

        const p = state.products.find(item => item.id === productId);
        if (p) {
          p.imgPreview = uploadedUrl;
          p.imgFrontal = uploadedUrl;
        }

        if (window.showToast) window.showToast('¡Foto actualizada correctamente!');
        if (window.Catalogo) window.Catalogo.reload();
        renderProductsTable();
      } catch (e) {
        if (!e.message.includes('cancelado')) {
          alert('Error al subir la imagen: ' + e.message);
        }
      } finally {
        input.value = '';
      }
    };

    input.click();
  }

  function triggerModalPhotoUpload() {
    const input = document.getElementById('modal-file-upload-input');
    if (input) input.click();
  }

  async function handleModalImageSelect(input) {
    if (!input.files || !input.files[0]) return;
    const file = input.files[0];
    try {
      const url = await A.uploadImageFile(file);
      const targetInput = document.getElementById('edit-prod-img');
      if (targetInput) targetInput.value = url;
      if (window.showToast) window.showToast('Imagen recortada y subida en .webp');
    } catch (e) {
      if (!e.message.includes('cancelado')) {
        alert('Error subiendo imagen: ' + e.message);
      }
    } finally {
      input.value = '';
    }
  }

  async function handleNewProductImageSelect(input) {
    if (!input.files || !input.files[0]) return;
    const file = input.files[0];
    try {
      const url = await A.uploadImageFile(file);
      document.getElementById('new-prod-img-url').value = url;
      const previewImg = document.getElementById('new-prod-preview-img');
      const content = document.getElementById('new-prod-dropzone-content');
      if (previewImg && content) {
        previewImg.src = url;
        previewImg.style.display = 'block';
        content.style.display = 'none';
      }
      if (window.showToast) window.showToast('Imagen cuadrada .webp lista para publicar');
    } catch (e) {
      if (!e.message.includes('cancelado')) {
        alert('Error subiendo imagen: ' + e.message);
      }
    } finally {
      input.value = '';
    }
  }

  function setupDropzoneListeners(dropzoneId, inputId, onUploaded) {
    const dropzone = document.getElementById(dropzoneId);
    if (!dropzone) return;

    ['dragenter', 'dragover'].forEach(eventName => {
      dropzone.addEventListener(eventName, (e) => {
        e.preventDefault();
        e.stopPropagation();
        dropzone.classList.add('dragover');
      });
    });

    ['dragleave', 'drop'].forEach(eventName => {
      dropzone.addEventListener(eventName, (e) => {
        e.preventDefault();
        e.stopPropagation();
        dropzone.classList.remove('dragover');
      });
    });

    dropzone.addEventListener('drop', async (e) => {
      const dt = e.dataTransfer;
      const files = dt.files;
      if (files && files.length > 0) {
        try {
          const url = await A.uploadImageFile(files[0]);
          onUploaded(url);
          if (window.showToast) window.showToast('Foto cuadrada .webp cargada con éxito');
        } catch (err) {
          if (!err.message.includes('cancelado')) {
            alert('Error al subir: ' + err.message);
          }
        }
      }
    });
  }

  function addColorVariant() {
    const picker = document.getElementById('color-picker-input');
    const nameInput = document.getElementById('color-name-input');
    const list = document.getElementById('new-prod-colors-list');

    const hex = picker.value;
    const name = (nameInput.value || '').trim() || 'Color';

    const chip = document.createElement('span');
    chip.className = 'color-chip';
    chip.setAttribute('data-name', name);
    chip.setAttribute('data-hex', hex);
    chip.innerHTML = `
      <span class="chip-dot" style="background:${hex}"></span>
      ${A.escapeHtml(name)}
      <button type="button" onclick="this.parentElement.remove()">×</button>
    `;

    list.appendChild(chip);
    nameInput.value = '';
  }

  async function submitNewProduct() {
    const name = document.getElementById('new-prod-name')?.value?.trim();
    const brand = document.getElementById('new-prod-brand')?.value?.trim() || 'CAPFIT';
    const collec = document.getElementById('new-prod-collec')?.value?.trim() || 'Urbana';
    const type = document.getElementById('new-prod-type')?.value || 'gorra';
    const price = parseFloat(document.getElementById('new-prod-price')?.value) || 0;
    const prevPriceVal = document.getElementById('new-prod-prev-price')?.value;
    const prevPrice = prevPriceVal ? parseFloat(prevPriceVal) : null;
    const stock = parseInt(document.getElementById('new-prod-stock')?.value, 10) || 10;
    const badge = document.getElementById('new-prod-badge')?.value || null;
    const imgUrl = document.getElementById('new-prod-img-url')?.value || 'assets/gorras/Gorra_negra_frente.webp';
    const detailsRaw = document.getElementById('new-prod-details')?.value || '';
    const detalles = detailsRaw.split(',').map(s => s.trim()).filter(Boolean);

    const colorChips = document.querySelectorAll('#new-prod-colors-list .color-chip');
    const colores = Array.from(colorChips).map(c => ({
      name: c.getAttribute('data-name') || 'Color',
      hex: c.getAttribute('data-hex') || '#111111'
    }));

    if (!name || price <= 0) {
      alert('Por favor completá el nombre y un precio válido.');
      return;
    }

    const isAnteojos = type === 'anteojos' || type === 'anteojo';
    let finalImg = imgUrl;
    if ((!finalImg || finalImg.includes('Gorra_negra')) && isAnteojos) {
      finalImg = 'assets/anteojos/ant_arg.png';
    }
    const defaultDetails = isAnteojos
      ? ['Protección UV400', 'Marco resistente y liviano', 'Cristales polarizados', 'Incluye estuche']
      : ['Algodón premium', 'Ajuste regulable', 'Unisex'];

    const payload = {
      nombre: name,
      marca: brand,
      coleccion: collec,
      tipo: type,
      categoria: type,
      precio: price,
      precioAnterior: prevPrice,
      stock: stock,
      badge: badge,
      imgPreview: finalImg,
      imgFrontal: finalImg,
      colores: colores.length > 0 ? colores : [{ name: 'Negro', hex: '#111111' }],
      detalles: detalles.length > 0 ? detalles : defaultDetails
    };

    try {
      const res = await fetch(`/api/admin/products${A.getStoreQuery()}`, {
        method: 'POST',
        headers: A.getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || 'Error al guardar producto');

      if (window.showToast) window.showToast(`¡"${name}" guardado en la base de datos de la tienda!`);
      await A.refreshData();
      if (window.Catalogo) window.Catalogo.reload();
      if (A.switchTab) A.switchTab('catalogo');
    } catch (e) {
      alert('No se pudo guardar el producto: ' + e.message);
    }
  }

  function adjustStock(id, delta) {
    const input = document.getElementById(`stock-input-${id}`);
    if (!input) return;
    const current = parseInt(input.value, 10) || 0;
    const next = Math.max(0, current + delta);
    input.value = next;
    updateProductStock(id, next);
  }

  function handleInlinePriceChange(id, val) {
    updateProductPrice(id, val);
  }

  function handleInlinePrevPriceChange(id, val) {
    const currentProd = state.products.find(p => p.id === id);
    if (!currentProd) return;
    updateProductPrice(id, currentProd.precio, val || null);
  }

  function filterProducts(searchStr) {
    state.productSearch = searchStr;
    renderProductsTable();
  }

  function filterStock(stockType) {
    state.productStockFilter = stockType;
    renderProductsTable();
  }

  function filterType(type) {
    state.productTypeFilter = type;
    renderProductsTable();
  }

  async function syncCatalogToFirestore() {
    try {
      if (window.showToast) window.showToast('Sincronizando con base de datos en la nube...');
      const res = await fetch(`/api/admin/products/sync${A.getStoreQuery()}`, {
        method: 'POST',
        headers: A.getAuthHeaders()
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || 'Error en sincronización');
      if (window.showToast) window.showToast(`¡${data.count || state.products.length} productos guardados en Firestore para ${state.currentStoreName}!`);
      await A.refreshData();
    } catch (e) {
      alert('Error sincronizando con Firestore: ' + e.message);
    }
  }

  function openNewProductModal() {
    if (A.switchTab) A.switchTab('nuevo');
  }

  Object.assign(A, {
    updateProductStock,
    updateProductPrice,
    deleteProduct,
    renderCatalogTab,
    renderProductsTable,
    renderNewProductTab,
    openEditProductModal,
    submitEditProduct,
    triggerPhotoUpload,
    triggerModalPhotoUpload,
    handleModalImageSelect,
    handleNewProductImageSelect,
    setupDropzoneListeners,
    addColorVariant,
    submitNewProduct,
    adjustStock,
    handleInlinePriceChange,
    handleInlinePrevPriceChange,
    filterProducts,
    filterStock,
    filterType,
    syncCatalogToFirestore,
    openNewProductModal
  });
})();
