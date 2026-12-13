// ── CAPFIT CONFIG ──
window.formatPrecio = function(n) {
  return '$' + Number(n || 0).toLocaleString('es-AR');
};
window.formatPrice = window.formatPrecio;

const CONFIG = {
  whatsapp:   '5491138607910',      // ← tu número sin + ni espacios
  whatsappMsg:'Hola! Vi una gorra en CAPFIT y me encantó. ¡Quiero comprarla!',

  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  //  MODELO DE IA CENTRALIZADO
  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  aiModel: 'gpt-image-2.5-sunburst',
  aiModelRoute: 'openai/gpt-image-2.5/sunburst/edit',   // ruta exacta en fal.ai
  aiFallbackRoute: 'openai/gpt-image-2/edit',        // fallback si falla

  proxyBase: window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1'
    ? window.location.origin
    : '',
};

(function initProxyBasePath() {
  try {
    if (window.location.protocol !== 'http:' && window.location.protocol !== 'https:') return;
    if (!window.location.hostname) return;
    const cs = document.currentScript;
    if (cs && cs.src) {
      const scriptUrl = new URL(cs.src, window.location.href);
      if (scriptUrl.origin !== window.location.origin) return;
      const idx = scriptUrl.pathname.lastIndexOf('/js/config.js');
      if (idx > 0) {
        const basePath = scriptUrl.pathname.slice(0, idx);
        window.__CAPFIT_BASE_PATH__ = basePath;
        if (typeof window.fetch === 'function') {
          const origFetch = window.fetch.bind(window);
          window.fetch = function(input, init) {
            if (typeof input === 'string' && (input.startsWith('/api/') || input.startsWith('/vendor/'))) {
              return origFetch(basePath + input, init);
            }
            return origFetch(input, init);
          };
        }
      }
    }
  } catch (_) {}
})();

(function initSrcdocImageBridge() {
  try {
    if (window.location.protocol === 'http:' || window.location.protocol === 'https:') return;
    if (typeof window.fetch !== 'function') return;

    const PLACEHOLDER_GIF = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
    const blobCache = new Map();
    const pendingFetches = new Map();

    function isLocalRelativeAsset(src) {
      if (!src || typeof src !== 'string') return false;
      const s = src.trim();
      if (!s) return false;
      if (/^(data:|blob:|https?:|about:|javascript:|#)/i.test(s)) return false;
      return true;
    }

    function normalizeAssetPath(src) {
      return '/' + src.trim().replace(/^\.?\//, '');
    }

    function resolveAssetToBlobUrl(assetPath) {
      if (blobCache.has(assetPath)) {
        return Promise.resolve(blobCache.get(assetPath));
      }
      if (pendingFetches.has(assetPath)) {
        return pendingFetches.get(assetPath);
      }
      const p = window.fetch(assetPath)
        .then(res => {
          if (!res.ok) throw new Error('HTTP ' + res.status);
          return res.blob();
        })
        .then(blob => {
          const url = URL.createObjectURL(blob);
          blobCache.set(assetPath, url);
          pendingFetches.delete(assetPath);
          return url;
        })
        .catch(err => {
          pendingFetches.delete(assetPath);
          throw err;
        });
      pendingFetches.set(assetPath, p);
      return p;
    }

    function hydrateImage(img) {
      if (!img || img.tagName !== 'IMG') return;
      const rawSrc = img.getAttribute('src');
      if (!isLocalRelativeAsset(rawSrc)) return;
      if (img.dataset.capfitHydrating === rawSrc) return;

      const assetPath = normalizeAssetPath(rawSrc);
      img.dataset.capfitHydrating = rawSrc;

      if (blobCache.has(assetPath)) {
        img.src = blobCache.get(assetPath);
        return;
      }

      // Evitar que onerror destruya el <img> mientras se descarga el blob
      const origOnError = img.onerror;
      img.onerror = null;
      img.src = PLACEHOLDER_GIF;

      resolveAssetToBlobUrl(assetPath)
        .then(blobUrl => {
          if (img.dataset.capfitHydrating === rawSrc) {
            img.onerror = origOnError;
            img.src = blobUrl;
          }
        })
        .catch(() => {
          if (typeof origOnError === 'function') {
            img.onerror = origOnError;
            try { origOnError.call(img, new Event('error')); } catch (_) {}
          }
        });
    }

    function scanTree(root) {
      if (!root) return;
      if (root.tagName === 'IMG') hydrateImage(root);
      if (typeof root.querySelectorAll === 'function') {
        root.querySelectorAll('img').forEach(hydrateImage);
      }
    }

    // Interceptar errores tempranos de <img> antes de que corran handlers inline
    document.addEventListener('error', (e) => {
      const target = e.target;
      if (target && target.tagName === 'IMG') {
        const rawSrc = target.getAttribute('src');
        if (isLocalRelativeAsset(rawSrc)) {
          e.stopImmediatePropagation();
          e.preventDefault();
          hydrateImage(target);
        }
      }
    }, true);

    const observer = new MutationObserver((mutations) => {
      for (const m of mutations) {
        if (m.type === 'attributes' && m.attributeName === 'src' && m.target && m.target.tagName === 'IMG') {
          hydrateImage(m.target);
        } else if (m.type === 'childList') {
          m.addedNodes.forEach(scanTree);
        }
      }
    });

    if (document.documentElement) {
      observer.observe(document.documentElement, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['src']
      });
    }

    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', () => scanTree(document.body));
    } else {
      scanTree(document.body);
    }
  } catch (_) {}
})();

window.CONFIG = CONFIG;