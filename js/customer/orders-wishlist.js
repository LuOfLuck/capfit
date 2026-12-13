/**
 * CAPFIT ID — Addresses, Orders History & Wishlist Tabs
 */

(() => {
  'use strict';

  const C = window._CapfitCustomer;
  const { state } = C;

  // ── Pestaña 3: Mis Direcciones de Entrega ──
  function renderAddressesTab({ addresses }) {
    return `
      <div class="addresses-section">
        <div class="addresses-header">
          <p>Direcciones guardadas para autocompletar el checkout de Mercado Pago en cualquier tienda CapFit.</p>
          <button class="btn-add-address" onclick="window.CapfitCustomer.toggleNewAddressForm()">
            + Agregar Dirección
          </button>
        </div>

        <div id="new-address-form-wrap" style="display:none;" class="new-address-card">
          <h4 style="font-size:0.95rem;font-weight:700;margin-bottom:12px;">Nueva Dirección</h4>
          <form onsubmit="window.CapfitCustomer.handleSaveAddress(event)">
            <div class="capfit-form-row">
              <div class="capfit-form-field half">
                <label>Alias (Ej: Casa, Oficina)</label>
                <input type="text" id="addr-alias" placeholder="Casa" required>
              </div>
              <div class="capfit-form-field half">
                <label>Nombre del Destinatario</label>
                <input type="text" id="addr-name" placeholder="Quién recibe el paquete" required>
              </div>
            </div>

            <div class="capfit-form-row">
              <div class="capfit-form-field two-thirds">
                <label>Calle</label>
                <input type="text" id="addr-street" placeholder="Av. Corrientes" required>
              </div>
              <div class="capfit-form-field one-third">
                <label>Número</label>
                <input type="text" id="addr-number" placeholder="1234" required>
              </div>
            </div>

            <div class="capfit-form-row">
              <div class="capfit-form-field one-third">
                <label>Piso / Depto</label>
                <input type="text" id="addr-floor" placeholder="4B (opcional)">
              </div>
              <div class="capfit-form-field one-third">
                <label>Ciudad</label>
                <input type="text" id="addr-city" placeholder="CABA" required>
              </div>
              <div class="capfit-form-field one-third">
                <label>Cód. Postal</label>
                <input type="text" id="addr-postal" placeholder="1043" required>
              </div>
            </div>

            <div class="capfit-form-field">
              <label>Provincia</label>
              <input type="text" id="addr-province" placeholder="Buenos Aires" required>
            </div>

            <div style="display:flex;gap:10px;margin-top:14px;">
              <button type="submit" class="btn-capfit-primary">Guardar Dirección</button>
              <button type="button" class="btn-capfit-secondary" onclick="window.CapfitCustomer.toggleNewAddressForm()">Cancelar</button>
            </div>
          </form>
        </div>

        ${addresses.length === 0 ? `
          <div class="empty-state-card">
            <div class="empty-icon">📍</div>
            <h4>No tenés direcciones registradas</h4>
            <p>Agregá tu dirección para despachos rápidos sin tener que volver a escribirla.</p>
          </div>
        ` : `
          <div class="addresses-list">
            ${addresses.map(a => `
              <div class="address-item-card ${a.isDefault ? 'default' : ''}">
                <div class="address-item-content">
                  <div class="address-item-title">
                    <strong>${C.escapeHtml(a.alias || 'Dirección')}</strong>
                    ${a.isDefault ? `<span class="badge-addr-default">Predeterminada</span>` : ''}
                  </div>
                  <div class="address-item-text">
                    ${C.escapeHtml(a.recipientName ? `${a.recipientName} • ` : '')}${C.escapeHtml(a.street)} ${C.escapeHtml(a.number)}${a.floorApt ? ` (${C.escapeHtml(a.floorApt)})` : ''}
                  </div>
                  <div class="address-item-sub">
                    ${C.escapeHtml(a.city)}, ${C.escapeHtml(a.province || '')} (CP ${C.escapeHtml(a.postalCode)})
                  </div>
                </div>
                <div class="address-item-actions">
                  <button class="btn-icon-del" onclick="window.CapfitCustomer.deleteAddress('${a.id}')" title="Eliminar dirección">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
                  </button>
                </div>
              </div>
            `).join('')}
          </div>
        `}
      </div>
    `;
  }

  function toggleNewAddressForm() {
    const wrap = document.getElementById('new-address-form-wrap');
    if (wrap) {
      wrap.style.display = wrap.style.display === 'none' ? 'block' : 'none';
    }
  }

  async function handleSaveAddress(e) {
    e.preventDefault();
    const alias = document.getElementById('addr-alias')?.value;
    const recipientName = document.getElementById('addr-name')?.value;
    const street = document.getElementById('addr-street')?.value;
    const number = document.getElementById('addr-number')?.value;
    const floorApt = document.getElementById('addr-floor')?.value;
    const city = document.getElementById('addr-city')?.value;
    const postalCode = document.getElementById('addr-postal')?.value;
    const province = document.getElementById('addr-province')?.value;

    try {
      const res = await fetch('/api/customer/addresses', {
        method: 'POST',
        headers: await C.getCustomerAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          uid: state.currentUser.uid,
          address: {
            alias,
            recipientName,
            street,
            number,
            floorApt,
            city,
            postalCode,
            province,
            isDefault: true
          }
        })
      });

      const data = await res.json();
      if (data.ok) {
        state.userProfile.addresses = data.addresses;
        if (window.showToast) window.showToast('¡Dirección guardada!');
        C.renderAccountModalContent();
      }
    } catch (err) {
      alert('Error guardando dirección: ' + err.message);
    }
  }

  async function deleteAddress(addressId) {
    if (!confirm('¿Eliminar esta dirección?')) return;
    try {
      const res = await fetch('/api/customer/addresses', {
        method: 'DELETE',
        headers: await C.getCustomerAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ uid: state.currentUser.uid, addressId })
      });
      const data = await res.json();
      if (data.ok) {
        state.userProfile.addresses = data.addresses;
        C.renderAccountModalContent();
      }
    } catch (err) {
      alert('Error eliminando dirección: ' + err.message);
    }
  }

  // ── Pestaña 4: Mis Pedidos & Envíos ──
  function renderOrdersTab() {
    setTimeout(loadUserOrdersList, 10);
    return `
      <div class="orders-section">
        <div id="orders-list-container">
          <div style="text-align:center;padding:24px;color:#64748b;">
            Cargando tus compras...
          </div>
        </div>
      </div>
    `;
  }

  async function loadUserOrdersList() {
    const container = document.getElementById('orders-list-container');
    if (!container || !state.currentUser) return;

    try {
      const res = await fetch(`/api/customer/orders?uid=${encodeURIComponent(state.currentUser.uid)}&email=${encodeURIComponent(state.currentUser.email)}`, {
        headers: await C.getCustomerAuthHeaders()
      });
      const data = await res.json();
      const orders = (data && Array.isArray(data.orders)) ? data.orders : [];

      if (orders.length === 0) {
        container.innerHTML = `
          <div class="empty-state-card">
            <div class="empty-icon">📦</div>
            <h4>Todavía no realizaste ningún pedido</h4>
            <p>Elegí una gorra del catálogo, probala en el probador IA y completá tu compra con Mercado Pago.</p>
            <button class="btn-capfit-primary" style="margin-top:14px;max-width:200px;margin-left:auto;margin-right:auto;" onclick="window.CapfitCustomer.closeAccountModal(); window.navigateToView('inicio');">
              Ver Catálogo
            </button>
          </div>
        `;
        return;
      }

      container.innerHTML = `
        <div class="orders-cards-list">
          ${orders.map(o => {
            const tracking = o.shippingTracking || {};
            const trackingCode = o.trackingCode || tracking.trackingCode || '';
            const statusColor = (o.shippingStatus === 'Entregado' || o.paymentStatus === 'Aprobado') ? '#10b981' : '#f59e0b';

            return `
              <div class="order-history-card">
                <div class="order-card-header">
                  <div>
                    <span class="order-card-id">${C.escapeHtml(o.id)}</span>
                    <span class="order-card-date">${C.formatDate(o.date || o.createdAt)}</span>
                  </div>
                  <div class="order-card-status" style="color:${statusColor};background:${statusColor}15;">
                    ${C.escapeHtml(o.shippingStatus || o.paymentStatus || 'Procesando')}
                  </div>
                </div>

                <div class="order-card-items">
                  ${(Array.isArray(o.items) ? o.items : []).map(it => `
                    <div class="order-card-item-row">
                      <span class="order-item-qty">${it.quantity}x</span>
                      <span class="order-item-name">${C.escapeHtml(it.nombre || it.name || 'Gorra')}</span>
                      <span class="order-item-price">${C.formatPrice(it.precio || it.price)}</span>
                    </div>
                  `).join('')}
                </div>

                <div class="order-card-footer">
                  <div>
                    ${trackingCode ? `
                      <span class="tracking-pill">
                        🚚 Andreani: <strong>${C.escapeHtml(trackingCode)}</strong>
                      </span>
                    ` : '<span style="font-size:0.8rem;color:#64748b;">En preparación para despacho</span>'}
                  </div>
                  <div class="order-total-val">
                    Total: <strong>${C.formatPrice(o.total || o.totalAmount)}</strong>
                  </div>
                </div>
              </div>
            `;
          }).join('')}
        </div>
      `;
    } catch (err) {
      container.innerHTML = `<p style="color:#ef4444;text-align:center;">Error al cargar pedidos: ${C.escapeHtml(err.message)}</p>`;
    }
  }

  // ── Pestaña 5: Lista de Deseos (Wishlist) ──
  function renderWishlistTab({ wishlistIds }) {
    const products = (window.Store && typeof window.Store.getProducts === 'function')
      ? window.Store.getProducts()
      : (window.catalogoProductos || []);

    const wishlistedProducts = products.filter(p => wishlistIds.includes(String(p.id)));

    return `
      <div class="wishlist-section">
        ${wishlistedProducts.length === 0 ? `
          <div class="empty-state-card">
            <div class="empty-icon">❤️</div>
            <h4>Tu lista de deseos está vacía</h4>
            <p>Hacé clic en el corazón de cualquier gorra del catálogo para guardarla acá.</p>
          </div>
        ` : `
          <div class="wishlist-grid">
            ${wishlistedProducts.map(p => `
              <div class="wishlist-item-card">
                <img src="${C.escapeHtml(p.imgPreview || p.imagen)}" alt="${C.escapeHtml(p.nombre)}">
                <div class="wishlist-item-details">
                  <h4>${C.escapeHtml(p.nombre)}</h4>
                  <span class="wishlist-price">${C.formatPrice(p.precio)}</span>
                  <div class="wishlist-btns">
                    <button class="btn-wishlist-try" onclick="window.CapfitCustomer.tryProductNow('${p.id}')">
                      Probar IA
                    </button>
                    <button class="btn-wishlist-cart" onclick="window.CapfitCustomer.addProductToCart('${p.id}')">
                      Al Carrito
                    </button>
                  </div>
                </div>
              </div>
            `).join('')}
          </div>
        `}
      </div>
    `;
  }

  function tryProductNow(prodId) {
    C.closeAccountModal();
    if (window.Store && Store.setGorraActivaById) {
      Store.setGorraActivaById(prodId);
    }
    if (window.navigateToView) window.navigateToView('probador');
  }

  function addProductToCart(prodId) {
    const products = (window.Store && typeof window.Store.getProducts === 'function')
      ? window.Store.getProducts()
      : (window.catalogoProductos || []);
    const p = products.find(item => String(item.id) === String(prodId));
    if (p && window.Cart) {
      window.Cart.addToCart(p, 1);
    }
  }

  async function toggleWishlist(productId) {
    if (!state.currentUser) {
      C.openAccountModal();
      return false;
    }
    try {
      const storeId = C.getCurrentStoreId();
      const res = await fetch('/api/customer/wishlist', {
        method: 'POST',
        headers: await C.getCustomerAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          uid: state.currentUser.uid,
          storeId,
          productId: String(productId)
        })
      });
      const data = await res.json();
      if (data.ok) {
        if (!state.storeCustomer) state.storeCustomer = {};
        state.storeCustomer.wishlistProductIds = data.wishlistProductIds;
        if (window.showToast) {
          window.showToast(data.isWishlisted ? '❤️ Guardado en tus favoritos' : 'Eliminado de tus favoritos');
        }
        updateWishlistHeartUI();
        C.refreshAccountModalIfOpen();
        return data.isWishlisted;
      }
    } catch (err) {
      console.warn('Error alternando wishlist:', err);
    }
    return false;
  }

  function isWishlisted(productId) {
    if (!state.storeCustomer || !Array.isArray(state.storeCustomer.wishlistProductIds)) return false;
    return state.storeCustomer.wishlistProductIds.includes(String(productId));
  }

  function updateWishlistHeartUI() {
    document.querySelectorAll('[data-wishlist-btn]').forEach(btn => {
      const prodId = btn.getAttribute('data-wishlist-btn');
      const active = isWishlisted(prodId);
      btn.classList.toggle('is-wishlisted', active);
    });
  }

  Object.assign(C, {
    renderAddressesTab,
    toggleNewAddressForm,
    handleSaveAddress,
    deleteAddress,
    renderOrdersTab,
    loadUserOrdersList,
    renderWishlistTab,
    tryProductNow,
    addProductToCart,
    toggleWishlist,
    isWishlisted,
    updateWishlistHeartUI
  });
})();
