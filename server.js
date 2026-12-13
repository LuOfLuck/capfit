/**
 * CAPFIT — Entrypoint HTTP (Local Dev Server y Handler único para Vercel Serverless)
 * Lee las API keys del archivo .env y despacha hacia los módulos en `src/routes/` y `src/http/`.
 *
 * Uso:
 *   npm install
 *   node server.js
 *   Abrí http://localhost:3000
 */

require('dotenv').config();

const http = require('http');
const url  = require('url');

const StoreManager = require('./src/store-manager');
const { corsHeaders } = require('./src/http/utils');
const { handleStaticRequest } = require('./src/http/static-handler');

const { handleAiRoutes } = require('./src/routes/ai.routes');
const { handleStoreRoutes } = require('./src/routes/stores.routes');
const { handleAuthRoutes } = require('./src/routes/auth.routes');
const { handleCustomerRoutes } = require('./src/routes/customer.routes');
const { handleSubscriptionRoutes } = require('./src/routes/subscriptions.routes');
const { handleCatalogRoutes } = require('./src/routes/catalog.routes');
const { handleOrderRoutes } = require('./src/routes/orders.routes');
const { handleMpPaymentRoutes } = require('./src/routes/mp-payments.routes');

StoreManager.init().catch(err => console.error('StoreManager init error:', err));

const PORT = parseInt(process.env.PORT, 10) || 3000;

if (!process.env.FAL_KEY) {
  console.warn('⚠️  FAL_KEY no encontrada en .env — el try-on no va a funcionar');
}

const API_ROUTE_HANDLERS = [
  handleAiRoutes,
  handleStoreRoutes,
  handleAuthRoutes,
  handleCustomerRoutes,
  handleSubscriptionRoutes,
  handleCatalogRoutes,
  handleOrderRoutes,
  handleMpPaymentRoutes
];

async function appHandler(req, res) {
  const parsed  = url.parse(req.url, true);
  const reqPath = parsed.pathname;
  const qs      = parsed.query;

  if (req.method === 'OPTIONS') {
    res.writeHead(204, corsHeaders());
    res.end();
    return;
  }

  // Asegurar que la base de datos Firestore esté sincronizada antes de resolver tienda
  await StoreManager.ensureInitialized();
  if (typeof StoreManager.ensureRequestStoreLoaded === 'function') {
    await StoreManager.ensureRequestStoreLoaded(req);
  }

  // Resolver la tienda actual según host, subdominio o parámetro (?store=tienda1)
  const currentStore = StoreManager.resolveStoreFromRequest(req);

  const rawHost = req.headers['x-forwarded-host'] || req.headers.host || '';
  const hostHdr = rawHost.toLowerCase().split(',')[0].trim().split(':')[0];

  const isCapfitDomain = hostHdr.endsWith('capfit.store');
  const isAdminDomain =
    hostHdr === 'admin.capfit.store' ||
    hostHdr.startsWith('admin.') ||
    hostHdr === 'account.capfit.store' ||
    hostHdr.startsWith('account.');
  const isDedicatedTenantSubdomain = Boolean(
    isCapfitDomain &&
    !isAdminDomain &&
    hostHdr !== 'capfit.store' &&
    hostHdr !== 'www.capfit.store' &&
    hostHdr !== 'app.capfit.store' &&
    currentStore &&
    !currentStore.isAdminPortal
  );
  const isMainPlatformHost = !isDedicatedTenantSubdomain;

  // Redirección hacia admin.capfit.store cuando se intenta acceder al panel/login desde una tienda pública
  if (isCapfitDomain && !isAdminDomain && (reqPath === '/admin' || reqPath === '/admin/' || reqPath === '/admin.html' || reqPath === '/account' || reqPath === '/account/')) {
    const rawSearch = parsed.search || '';
    res.writeHead(302, {
      'Location': `https://admin.capfit.store/${rawSearch}`,
      'Cache-Control': 'no-cache, no-store, must-revalidate'
    });
    res.end();
    return;
  }

  const ctx = {
    req,
    res,
    reqPath,
    qs,
    currentStore,
    hostHdr,
    isCapfitDomain,
    isAdminDomain,
    isMainPlatformHost,
    isDedicatedTenantSubdomain
  };

  if (reqPath.startsWith('/api/')) {
    for (const routeHandler of API_ROUTE_HANDLERS) {
      const handled = await routeHandler(ctx);
      if (handled) return;
    }
  }

  handleStaticRequest(ctx);
}

const server = http.createServer(appHandler);

if (require.main === module) {
  server.listen(PORT, '0.0.0.0', () => {
    console.log('');
    console.log('╔═══════════════════════════════════════╗');
    console.log('║         CAPFIT — Dev Server           ║');
    console.log('╠═══════════════════════════════════════╣');
    console.log(`║  Sitio:  http://localhost:${PORT}         ║`);
    console.log('╚═══════════════════════════════════════╝');
    console.log('');
    console.log('  Keys cargadas:');
    console.log('  FAL_KEY:       ', process.env.FAL_KEY       ? '✓' : '✗ falta en .env');
    console.log('  ANTHROPIC_KEY: ', process.env.ANTHROPIC_KEY ? '✓' : '✗ falta en .env (opcional)');
    console.log('');
  });
}

module.exports = appHandler;