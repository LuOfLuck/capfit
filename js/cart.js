// ── CAPFIT Shopping Cart Manager (LocalStorage) ──

const Cart = (() => {
  const STORAGE_KEY = 'capfit_cart_v1';
  const DEFAULT_FREE_SHIPPING_THRESHOLD = 40000;
  const DEFAULT_STANDARD_SHIPPING_COST = 3500;
  const _listeners = {};

  function getShippingConfig() {
    if (window.Store && typeof window.Store.getShippingConfig === 'function') {
      return window.Store.getShippingConfig();
    }
    return {
      freeShippingThreshold: DEFAULT_FREE_SHIPPING_THRESHOLD,
      standardCost: DEFAULT_STANDARD_SHIPPING_COST
    };
  }

  function on(event, fn) {
    if (!_listeners[event]) _listeners[event] = [];
    _listeners[event].push(fn);
  }

  function emit(event, payload) {
    (_listeners[event] || []).forEach(fn => fn(payload));
  }

  function loadFromStorage() {
    try {
      const data = localStorage.getItem(STORAGE_KEY);
      return data ? JSON.parse(data) : [];
    } catch (e) {
      console.error('[Cart] Error reading localStorage cart:', e);
      return [];
    }
  }

  function saveToStorage(cartItems) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(cartItems));
      emit('cart:updated', cartItems);
      updateCartBadgeUI();
    } catch (e) {
      console.error('[Cart] Error saving cart:', e);
    }
  }

  function getItemKey(productId, colorHex) {
    return `${productId}_${colorHex || 'default'}`;
  }

  function updateCartBadgeUI() {
    const items = loadFromStorage();
    const totalCount = items.reduce((acc, item) => acc + (item.quantity || 1), 0);
    const badges = document.querySelectorAll('.cart-badge');
    badges.forEach(b => {
      b.textContent = totalCount;
      b.style.display = totalCount > 0 ? 'flex' : 'none';
    });
  }

  return {
    get FREE_SHIPPING_THRESHOLD() {
      return getShippingConfig().freeShippingThreshold;
    },
    getShippingConfig,
    on,
    getItems() {
      return loadFromStorage();
    },

    addToCart(product, selectedColor = null, quantity = 1) {
      const cart = loadFromStorage();
      const colorObj = selectedColor || (product.colores && product.colores[0]) || { name: 'Único', hex: '#000000' };
      const key = getItemKey(product.id, colorObj.hex);

      const existing = cart.find(item => item.key === key);
      if (existing) {
        existing.quantity += quantity;
      } else {
        cart.push({
          key,
          product: {
            id: product.id,
            nombre: product.nombre,
            marca: product.marca,
            precio: product.precio,
            imgPreview: product.imgPreview,
            categoria: product.categoria
          },
          selectedColor: colorObj,
          quantity
        });
      }

      saveToStorage(cart);
      if (window.showToast) {
        window.showToast(`✓ "${product.nombre}" agregada al carrito`);
      }
      if (window.capfitTrack) {
        window.capfitTrack('add_to_cart', {
          product_id: String(product.id),
          product_name: product.nombre,
          price: Number(product.precio || 0),
          quantity: Number(quantity || 1)
        });
      }
    },

    removeFromCart(productId, colorHex) {
      const key = getItemKey(productId, colorHex);
      const cart = loadFromStorage().filter(item => item.key !== key);
      saveToStorage(cart);
    },

    updateQuantity(productId, colorHex, quantity) {
      const key = getItemKey(productId, colorHex);
      const cart = loadFromStorage();
      const target = cart.find(item => item.key === key);
      if (target) {
        if (quantity <= 0) {
          this.removeFromCart(productId, colorHex);
        } else {
          target.quantity = quantity;
          saveToStorage(cart);
        }
      }
    },

    clearCart() {
      saveToStorage([]);
    },

    getSubtotal() {
      const items = loadFromStorage();
      return items.reduce((sum, i) => sum + (i.product.precio || 0) * (i.quantity || 1), 0);
    },

    getItemCount() {
      const items = loadFromStorage();
      return items.reduce((count, i) => count + (i.quantity || 1), 0);
    },

    getFreeShippingProgress() {
      const subtotal = this.getSubtotal();
      const { freeShippingThreshold } = getShippingConfig();
      if (freeShippingThreshold <= 0 || subtotal >= freeShippingThreshold) return 100;
      return Math.min(100, Math.round((subtotal / freeShippingThreshold) * 100));
    },

    getFreeShippingRemaining() {
      const subtotal = this.getSubtotal();
      const { freeShippingThreshold } = getShippingConfig();
      return Math.max(0, freeShippingThreshold - subtotal);
    },

    getShippingCost() {
      const subtotal = this.getSubtotal();
      if (subtotal <= 0) return 0;
      const { freeShippingThreshold, standardCost } = getShippingConfig();
      return subtotal >= freeShippingThreshold ? 0 : standardCost;
    },

    getTotal() {
      return this.getSubtotal() + this.getShippingCost();
    },

    init() {
      updateCartBadgeUI();
    }
  };
})();

window.Cart = Cart;
window.addEventListener('DOMContentLoaded', () => Cart.init());
