// ── CAPFIT Admin Orders & Shipments Tab ──

(() => {
  const A = window._CapfitAdmin;
  const { state } = A;

  async function updateOrderStatus(orderId, updates) {
    try {
      const res = await fetch(`/api/orders/${encodeURIComponent(orderId)}${A.getStoreQuery()}`, {
        method: 'PUT',
        headers: A.getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(updates)
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || 'Error actualizando pedido');

      const o = state.orders.find(item => item.id === orderId);
      if (o) {
        Object.assign(o, updates);
      }

      if (window.showToast) window.showToast(`Pedido ${orderId} actualizado con éxito`);
      if (A.renderMetrics) A.renderMetrics();
      renderOrdersList();
    } catch (e) {
      alert('Error actualizando pedido: ' + e.message);
    }
  }

  function renderOrdersTab(container) {
    container.innerHTML = `
      <div class="admin-panel-card">
        <div class="admin-card-header-actions">
          <div class="admin-search-filter-row">
            <div class="admin-search-input-wrap">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
              <input type="text" id="admin-order-search" placeholder="Buscar por cliente, N° de orden o email..." value="${A.escapeHtml(state.orderSearch)}" oninput="AdminPanel.filterOrders(this.value)">
            </div>
            <div class="admin-filter-select-wrap">
              <select id="admin-order-payment-filter" onchange="AdminPanel.filterOrderPayment(this.value)">
                <option value="todos" ${state.orderPaymentFilter === 'todos' ? 'selected' : ''}>Pago: Todos</option>
                <option value="Aprobado" ${state.orderPaymentFilter === 'Aprobado' ? 'selected' : ''}>Aprobados</option>
                <option value="Pendiente" ${state.orderPaymentFilter === 'Pendiente' ? 'selected' : ''}>Pendientes</option>
                <option value="Rechazado" ${state.orderPaymentFilter === 'Rechazado' ? 'selected' : ''}>Rechazados</option>
              </select>
            </div>
            <div class="admin-filter-select-wrap">
              <select id="admin-order-shipping-filter" onchange="AdminPanel.filterOrderShipping(this.value)">
                <option value="todos" ${state.orderShippingFilter === 'todos' ? 'selected' : ''}>Despacho: Todos</option>
                <option value="Por preparar" ${state.orderShippingFilter === 'Por preparar' ? 'selected' : ''}>Por preparar</option>
                <option value="En camino" ${state.orderShippingFilter === 'En camino' ? 'selected' : ''}>En camino</option>
                <option value="Entregado" ${state.orderShippingFilter === 'Entregado' ? 'selected' : ''}>Entregados</option>
                <option value="Cancelado" ${state.orderShippingFilter === 'Cancelado' ? 'selected' : ''}>Cancelados</option>
              </select>
            </div>
          </div>
        </div>

        <div id="admin-orders-list-wrap" class="admin-orders-list-container"></div>
      </div>
    `;

    renderOrdersList();
  }

  function renderOrdersList() {
    const listWrap = document.getElementById('admin-orders-list-wrap');
    if (!listWrap) return;

    let list = [...state.orders];

    if (state.orderSearch.trim()) {
      const q = state.orderSearch.toLowerCase().trim();
      list = list.filter(o =>
        (o.id && o.id.toLowerCase().includes(q)) ||
        (o.customer?.name && o.customer.name.toLowerCase().includes(q)) ||
        (o.customer?.email && o.customer.email.toLowerCase().includes(q)) ||
        (o.customer?.city && o.customer.city.toLowerCase().includes(q))
      );
    }

    if (state.orderPaymentFilter !== 'todos') {
      list = list.filter(o => o.paymentStatus === state.orderPaymentFilter);
    }

    if (state.orderShippingFilter !== 'todos') {
      list = list.filter(o => o.shippingStatus === state.orderShippingFilter);
    }

    if (list.length === 0) {
      listWrap.innerHTML = `
        <div class="admin-empty-state">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="1" y="3" width="15" height="13"/><polygon points="16 8 20 8 23 11 23 16 16 16 16 8"/><circle cx="5.5" cy="18.5" r="2.5"/><circle cx="18.5" cy="18.5" r="2.5"/></svg>
          <h4>No se encontraron pedidos</h4>
          <p>Los pedidos realizados a través del checkout aparecerán automáticamente aquí.</p>
        </div>
      `;
      return;
    }

    listWrap.innerHTML = list.map(order => {
      const isPaid = order.paymentStatus === 'Aprobado';
      const isPending = order.paymentStatus === 'Pendiente';
      const paymentBadgeClass = isPaid ? 'badge-pay-approved' : (isPending ? 'badge-pay-pending' : 'badge-pay-rejected');

      const isShipped = order.shippingStatus === 'En camino';
      const isDelivered = order.shippingStatus === 'Entregado';
      const isToPrepare = order.shippingStatus === 'Por preparar';
      const shippingBadgeClass = isDelivered ? 'badge-ship-delivered' : (isShipped ? 'badge-ship-transit' : (isToPrepare ? 'badge-ship-prep' : 'badge-ship-cancel'));

      const items = order.items || [];

      return `
        <div class="admin-order-card" id="admin-order-card-${order.id}">
          <div class="admin-order-head">
            <div class="order-head-left">
              <span class="order-id-pill">${A.escapeHtml(order.id)}</span>
              <span class="order-date">${A.formatDate(order.date)}</span>
              <span class="badge-payment-status ${paymentBadgeClass}">${A.escapeHtml(order.paymentStatus || 'Aprobado')}</span>
              <span class="badge-shipping-status ${shippingBadgeClass}">${A.escapeHtml(order.shippingStatus || 'Por preparar')}</span>
            </div>
            <div class="order-head-right">
              <span class="order-total-amount">${A.formatPrecio(order.total)}</span>
            </div>
          </div>

          <div class="admin-order-body">
            <!-- Customer info -->
            <div class="admin-order-col customer-col">
              <div class="order-section-title">Datos del Comprador</div>
              <div class="customer-data">
                <strong>${A.escapeHtml(order.customer?.name || 'Cliente')}</strong>
                <p>📧 ${A.escapeHtml(order.customer?.email || 'Sin email')}</p>
                <p>📞 ${A.escapeHtml(order.customer?.phone || 'Sin teléfono')}</p>
                <p>📍 ${A.escapeHtml(order.customer?.address || 'Retiro en sucursal')}${order.customer?.city ? `, ${A.escapeHtml(order.customer.city)}` : ''}</p>
              </div>
            </div>

            <!-- Items list -->
            <div class="admin-order-col items-col">
              <div class="order-section-title">Productos Comprados (${items.reduce((s, i) => s + (i.quantity || 1), 0)})</div>
              <div class="order-items-grid">
                ${items.map(it => `
                  <div class="order-item-chip">
                    <img src="${it.imgPreview || 'assets/gorras/Gorra_negra_frente.webp'}" alt="${A.escapeHtml(it.nombre)}">
                    <div class="order-item-desc">
                      <strong>${A.escapeHtml(it.nombre)}</strong>
                      <span>${it.color ? `Color: ${A.escapeHtml(it.color)}` : ''} • Cant: ${it.quantity} • ${A.formatPrecio(it.precio)}</span>
                    </div>
                  </div>
                `).join('')}
              </div>
              <div class="order-method-tag">
                <span>Medio de pago: <strong>${A.escapeHtml(order.paymentMethod || 'Mercado Pago')}</strong></span>
                ${order.mpPaymentId ? `<span>• ID Pago MP: <code>${A.escapeHtml(order.mpPaymentId)}</code></span>` : ''}
                ${order.shipping > 0 ? `<span>• Envío: ${A.formatPrecio(order.shipping)}</span>` : '<span class="text-green">• Envío Gratis</span>'}
              </div>
            </div>

            <!-- Quick management controls -->
            <div class="admin-order-col controls-col">
              <div class="order-section-title">Gestión de Estado</div>

              <div class="admin-order-field">
                <label>Estado del Pago</label>
                <select class="admin-select-status" onchange="AdminPanel.updateOrderStatus('${order.id}', { paymentStatus: this.value })">
                  <option value="Aprobado" ${order.paymentStatus === 'Aprobado' ? 'selected' : ''}>✅ Aprobado</option>
                  <option value="Pendiente" ${order.paymentStatus === 'Pendiente' ? 'selected' : ''}>⏳ Pendiente</option>
                  <option value="Rechazado" ${order.paymentStatus === 'Rechazado' ? 'selected' : ''}>❌ Rechazado</option>
                  <option value="Cancelado" ${order.paymentStatus === 'Cancelado' ? 'selected' : ''}>🚫 Cancelado</option>
                  <option value="Reembolsado" ${order.paymentStatus === 'Reembolsado' ? 'selected' : ''}>↩️ Reembolsado</option>
                </select>
              </div>

              <div class="admin-order-field">
                <label>Estado del Envío</label>
                <select class="admin-select-status" onchange="AdminPanel.updateOrderStatus('${order.id}', { shippingStatus: this.value })">
                  <option value="Por preparar" ${order.shippingStatus === 'Por preparar' ? 'selected' : ''}>📦 Por preparar</option>
                  <option value="En camino" ${order.shippingStatus === 'En camino' ? 'selected' : ''}>🚚 En camino</option>
                  <option value="Entregado" ${order.shippingStatus === 'Entregado' ? 'selected' : ''}>🎉 Entregado</option>
                  <option value="Cancelado" ${order.shippingStatus === 'Cancelado' ? 'selected' : ''}>🚫 Cancelado</option>
                </select>
              </div>

              <div class="admin-order-field tracking-field">
                <label>N° Guía / Seguimiento</label>
                <div class="tracking-input-row">
                  <input type="text" placeholder="Ej: AND-9283716" value="${A.escapeHtml(order.trackingCode || '')}" id="tracking-input-${order.id}">
                  <button class="btn-save-tracking" onclick="AdminPanel.saveTracking('${order.id}')" title="Guardar guía">
                    Guardar
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      `;
    }).join('');
  }

  function saveTracking(orderId) {
    const input = document.getElementById(`tracking-input-${orderId}`);
    if (!input) return;
    const tracking = input.value.trim();
    updateOrderStatus(orderId, { trackingCode: tracking });
  }

  function filterOrders(searchStr) {
    state.orderSearch = searchStr;
    renderOrdersList();
  }

  function filterOrderPayment(val) {
    state.orderPaymentFilter = val;
    renderOrdersList();
  }

  function filterOrderShipping(val) {
    state.orderShippingFilter = val;
    renderOrdersList();
  }

  Object.assign(A, {
    updateOrderStatus,
    renderOrdersTab,
    renderOrdersList,
    saveTracking,
    filterOrders,
    filterOrderPayment,
    filterOrderShipping
  });
})();
