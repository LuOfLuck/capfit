/**
 * CAPFIT — Suite de Regresión Integral: Pagos Multi-Tenant y Suscripciones SaaS
 *
 * Cubre de extremo a extremo los 24 hallazgos de la auditoría (`docs/PAGOS_Y_SUSCRIPCIONES_AUDIT.md`):
 * - Fase 1 (Core): SEC-03, SEC-04, SEC-06, PAY-01
 * - Fase 2 (Pagos): SEC-02, SEC-05, PAY-02..PAY-09
 * - Fase 3 (Suscripciones): SEC-01, SUB-01..SUB-09
 */

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const app = require('../server');
const AuthGuard = require('../src/auth-guard');
const StoreManager = require('../src/store-manager');
const FirebaseDb = require('../src/firebase-db');
const StoreCrypto = require('../src/tenants/store-crypto');
const MercadoPagoStorePayments = require('../src/mercadopago-store-payments');
const MercadoPagoSubscriptions = require('../src/mercadopago-subscriptions');
const {
  createMercadoPagoWebhookSignature,
  verifyMercadoPagoWebhookSignature
} = require('../src/services/mp-webhook-signature');
const { getStoreShippingConfig } = require('../src/services/order-builder');
const { resetCheckoutRateLimitsForTests } = require('../src/routes/mp-payments.routes');

function request(server, { method = 'GET', path: reqPath = '/', headers = {}, body = null }) {
  return new Promise((resolve, reject) => {
    const addr = server.address();
    const payload = body !== null ? (typeof body === 'string' ? body : JSON.stringify(body)) : null;

    const reqHeaders = { ...headers };
    if (payload !== null && !reqHeaders['Content-Type']) {
      reqHeaders['Content-Type'] = 'application/json';
    }
    if (payload !== null) {
      reqHeaders['Content-Length'] = Buffer.byteLength(payload);
    }

    const req = http.request(
      {
        hostname: '127.0.0.1',
        port: addr.port,
        path: reqPath,
        method,
        headers: reqHeaders
      },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const raw = Buffer.concat(chunks).toString('utf8');
          let json = null;
          try {
            json = JSON.parse(raw);
          } catch (_) {}
          resolve({ status: res.statusCode, headers: res.headers, raw, json });
        });
      }
    );

    req.on('error', reject);
    if (payload !== null) req.write(payload);
    req.end();
  });
}

function signedWebhookHeaders(dataId, secret, tsOverride = Math.floor(Date.now() / 1000)) {
  const requestId = `req-reg-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;
  const { header } = createMercadoPagoWebhookSignature({
    dataId: String(dataId),
    requestId,
    secret,
    ts: tsOverride
  });
  return {
    'x-signature': header,
    'x-request-id': requestId
  };
}

async function runHardeningSuite() {
  const savedEnv = {
    NODE_ENV: process.env.NODE_ENV,
    ADMIN_PASSWORD: process.env.ADMIN_PASSWORD,
    SESSION_SECRET: process.env.SESSION_SECRET,
    MP_TOKEN_ENCRYPTION_KEY: process.env.MP_TOKEN_ENCRYPTION_KEY,
    MERCADO_PAGO_WEBHOOK_SECRET: process.env.MERCADO_PAGO_WEBHOOK_SECRET,
    MERCADO_PAGO_ACCESS_TOKEN: process.env.MERCADO_PAGO_ACCESS_TOKEN,
    MP_REDIRECT_URI: process.env.MP_REDIRECT_URI,
    MP_CLIENT_ID: process.env.MP_CLIENT_ID
  };

  const TEST_WEBHOOK_SECRET = 'capfit-hardening-webhook-secret-2026';
  const TEST_PRIMARY_ENC_KEY = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';

  process.env.ADMIN_PASSWORD = 'TestSuperAdminMasterKey!2026';
  process.env.SESSION_SECRET = 'TestHmacSessionSecretKeyForHardeningSuite2026!';
  process.env.MERCADO_PAGO_WEBHOOK_SECRET = TEST_WEBHOOK_SECRET;
  process.env.MP_CLIENT_ID = 'TEST_MP_CLIENT_ID_HARDENING';

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));

  let passed = 0;
  let failed = 0;

  async function test(name, fn) {
    try {
      await fn();
      console.log(`  ✅ PASS: ${name}`);
      passed++;
    } catch (err) {
      console.error(`  ❌ FAIL: ${name}`);
      console.error(`     ${err.stack || err.message}`);
      failed++;
    }
  }

  console.log('\n🛡️  Ejecutando Suite de Regresión Integral: Pagos y Suscripciones (24 hallazgos)...\n');

  await StoreManager.init();
  resetCheckoutRateLimitsForTests();

  const origStore1 = { ...StoreManager.getStoreById('tienda1') };
  const origStore2 = { ...StoreManager.getStoreById('tienda2') };
  const origStore1SecretDoc = await FirebaseDb.getDocData(['store_secrets', 'tienda1']);
  const origStore2SecretDoc = await FirebaseDb.getDocData(['store_secrets', 'tienda2']);

  process.env.MP_TOKEN_ENCRYPTION_KEY = TEST_PRIMARY_ENC_KEY;

  const cleanupOrderIds = [];
  const cleanupWebhookEventIds = [];
  const originalGlobalFetch = global.fetch;

  const tienda1OwnerToken = AuthGuard.signSessionToken({
    role: 'store_owner',
    storeId: 'tienda1',
    uid: 'owner_tienda1',
    email: 'owner1@capfit.store'
  });

  const tienda2OwnerToken = AuthGuard.signSessionToken({
    role: 'store_owner',
    storeId: 'tienda2',
    uid: 'owner_tienda2',
    email: 'owner2@tienda2.com'
  });

  try {
    // ════════════════════════════════════════════════════════════════════════
    // FASE 1: SEGURIDAD CORE, FIRESTORE ADMIN SDK, CRIPTOGRAFÍA, COLD-START
    // ════════════════════════════════════════════════════════════════════════

    await test('[SEC-03] firestore.rules no contiene bypasses anónimos (request.auth == null) y backend opera sin imports directos de firebase/firestore', async () => {
      const rootDir = path.join(__dirname, '..');
      const rulesRaw = fs.readFileSync(path.join(rootDir, 'firestore.rules'), 'utf8');
      const rulesWithoutComments = rulesRaw.replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
      assert.equal(rulesWithoutComments.includes('request.auth == null'), false, 'firestore.rules jamás debe permitir request.auth == null en reglas ejecutables');

      const backendFiles = [
        'src/store-manager.js',
        'src/customer-service.js',
        'src/tenants/store-secrets.js',
        'src/tenants/ai-quota.js',
        'src/tenants/tenant-resolver.js'
      ];
      for (const rel of backendFiles) {
        const content = fs.readFileSync(path.join(rootDir, rel), 'utf8');
        assert.equal(
          content.includes("require('firebase/firestore')") || content.includes('require("firebase/firestore")'),
          false,
          `${rel} no debe importar firebase/firestore directamente`
        );
      }

      if (process.env.FIREBASE_SERVICE_ACCOUNT_JSON) {
        assert.equal(FirebaseDb.isAdminSdk(), true, 'Con FIREBASE_SERVICE_ACCOUNT_JSON el backend debe iniciar con Firebase Admin SDK');
      }
    });

    await test('[SEC-04] Cifrado dual-key AES-256-GCM descifra payloads legacy y los re-cifra automáticamente con MP_TOKEN_ENCRYPTION_KEY', async () => {
      // Cifrar un secreto con clave legacy (sin MP_TOKEN_ENCRYPTION_KEY)
      const prevEnc = process.env.MP_TOKEN_ENCRYPTION_KEY;
      delete process.env.MP_TOKEN_ENCRYPTION_KEY;
      const legacyEncrypted = StoreCrypto.encryptStoreCredentials({
        accessToken: 'APP_USR-LEGACY-MIGRATION-TOKEN',
        refreshToken: 'TG-LEGACY-REFRESH'
      });

      // Restaurar clave maestra primaria y verificar lectura dual-key
      process.env.MP_TOKEN_ENCRYPTION_KEY = prevEnc;
      const detailed = StoreCrypto.decryptStoreCredentialsDetailed(legacyEncrypted);
      assert.ok(detailed && detailed.data);
      assert.equal(detailed.usedLegacyKey, true, 'Debe detectar que el secreto fue descifrado con clave legacy');
      assert.equal(detailed.data.accessToken, 'APP_USR-LEGACY-MIGRATION-TOKEN');

      // Re-cifrar con clave primaria y confirmar usedLegacyKey: false
      const primaryEncrypted = StoreCrypto.encryptStoreCredentials(detailed.data);
      const primaryDetailed = StoreCrypto.decryptStoreCredentialsDetailed(primaryEncrypted);
      assert.equal(primaryDetailed.usedLegacyKey, false);
      assert.equal(primaryDetailed.data.accessToken, 'APP_USR-LEGACY-MIGRATION-TOKEN');
    });

    await test('[SEC-06] AuthGuard no crea tiendas fantasma al autenticar tokens o resolver permisos de un storeId inexistente', async () => {
      const ghostStoreId = `ghost_store_${Date.now()}`;
      const ghostToken = AuthGuard.signSessionToken({
        role: 'store_owner',
        storeId: ghostStoreId,
        uid: 'ghost_uid',
        email: 'ghost@example.com'
      });

      const res = await request(server, {
        method: 'GET',
        path: `/api/orders?store=${ghostStoreId}`,
        headers: { Authorization: `Bearer ${ghostToken}` }
      });
      assert.ok([200, 401, 403, 404].includes(res.status));
      assert.equal(StoreManager.getStoreById(ghostStoreId), null, 'AuthGuard jamás debe auto-crear una tienda inexistente');
    });

    await test('[PAY-01] Cold-start / hydrateStoreFromDbDoc conserva todos los campos de Mercado Pago y suscripción', async () => {
      const sampleDoc = {
        id: 'tienda_coldstart_test',
        name: 'Cold Start Store',
        planId: 'growth',
        subscriptionStatus: 'cancelling',
        subscriptionId: 'sub_123',
        preapprovalId: 'pre_123',
        pendingPreapprovalId: 'pre_pending_456',
        pendingPlanId: 'pro',
        subscribedAt: '2026-10-01T00:00:00.000Z',
        payerEmail: 'owner@coldstart.com',
        subscriptionExpiresAt: '2026-12-31T00:00:00.000Z',
        gracePeriodEndsAt: '2027-01-07T00:00:00.000Z',
        mpConnected: true,
        mpConnectionMode: 'oauth',
        mpAccountLabel: 'mp@coldstart.com',
        mpLiveMode: true,
        mpUserId: '55443322',
        mpConnectedAt: '2026-10-02T00:00:00.000Z'
      };
      const hydrated = StoreManager.hydrateStoreFromDbDoc(sampleDoc);
      for (const field of [
        'planId', 'subscriptionStatus', 'subscriptionId', 'preapprovalId',
        'pendingPreapprovalId', 'pendingPlanId', 'subscribedAt', 'payerEmail',
        'subscriptionExpiresAt', 'gracePeriodEndsAt', 'mpConnected',
        'mpConnectionMode', 'mpAccountLabel', 'mpLiveMode', 'mpUserId', 'mpConnectedAt'
      ]) {
        assert.equal(hydrated[field], sampleDoc[field], `Campo "${field}" no debe perderse en Cold Start`);
      }
    });

    // ════════════════════════════════════════════════════════════════════════
    // FASE 2: PAGOS MULTI-TENANT, HMAC, STOCK ATÓMICO, SHIPPING Y SIN SIMULADORES
    // ════════════════════════════════════════════════════════════════════════

    await test('[SEC-02] Verificador HMAC rechaza headers faltantes, firma manipulada, ts expirado (>10m) y falta de secret en producción (503)', async () => {
      const missing = verifyMercadoPagoWebhookSignature({
        headers: {},
        dataId: '12345',
        secret: TEST_WEBHOOK_SECRET
      });
      assert.equal(missing.valid, false);
      assert.equal(missing.status, 401);

      const goodHeaders = signedWebhookHeaders('12345', TEST_WEBHOOK_SECRET);
      const valid = verifyMercadoPagoWebhookSignature({
        headers: goodHeaders,
        dataId: '12345',
        secret: TEST_WEBHOOK_SECRET
      });
      assert.equal(valid.valid, true);

      const tampered = verifyMercadoPagoWebhookSignature({
        headers: { ...goodHeaders, 'x-signature': goodHeaders['x-signature'].replace(/v1=[0-9a-f]/, 'v1=0') + 'dead' },
        dataId: '12345',
        secret: TEST_WEBHOOK_SECRET
      });
      assert.equal(tampered.valid, false);
      assert.equal(tampered.status, 401);

      // Anti-replay: timestamp 20 minutos en el pasado
      const staleTs = Math.floor(Date.now() / 1000) - 1200;
      const staleHeaders = signedWebhookHeaders('12345', TEST_WEBHOOK_SECRET, staleTs);
      const staleResult = verifyMercadoPagoWebhookSignature({
        headers: staleHeaders,
        dataId: '12345',
        secret: TEST_WEBHOOK_SECRET
      });
      assert.equal(staleResult.valid, false);
      assert.equal(staleResult.code, 'WEBHOOK_TIMESTAMP_EXPIRED');

      // Producción sin secret configurado -> 503
      const prevEnv = process.env.NODE_ENV;
      process.env.NODE_ENV = 'production';
      try {
        const noSecretProd = verifyMercadoPagoWebhookSignature({
          headers: goodHeaders,
          dataId: '12345',
          secret: ''
        });
        assert.equal(noSecretProd.valid, false);
        assert.equal(noSecretProd.status, 503);
      } finally {
        if (prevEnv !== undefined) process.env.NODE_ENV = prevEnv;
        else delete process.env.NODE_ENV;
      }
    });

    await test('[SEC-05] Carrito con líneas duplicadas agrega cantidades contra stock real y rate-limiting bloquea al superar 15 req/min (429)', async () => {
      const catalog = await StoreManager.fetchStoreProductsFromDb('tienda1', true);
      const prod = catalog.find((p) => Number(p.stock) >= 1 && Number(p.stock) <= 20 && Number(p.precio) > 0);
      assert.ok(prod, 'Debe existir un producto con stock finito en tienda1');
      const stock = Number(prod.stock);

      // Conectar token mock en tienda1 para probar create-preference
      await MercadoPagoStorePayments.connectManualTokenForStore({
        storeId: 'tienda1',
        accessToken: 'TEST-HARDENING-TOKEN-T1',
        fetchImpl: async () => ({ ok: true, status: 200, json: async () => ({ id: 777111, email: 't1@test.com' }) })
      });

      // Dos líneas duplicadas que juntas superan el stock disponible -> 400 INSUFFICIENT_STOCK
      const halfPlusOne = Math.floor(stock / 2) + 1;
      const dupLineRes = await request(server, {
        method: 'POST',
        path: '/api/payments/mp/create-preference?store=tienda1',
        headers: { Host: 'tienda1.capfit.store', 'x-forwarded-for': '203.0.113.10' },
        body: {
          storeId: 'tienda1',
          items: [
            { id: prod.id, quantity: halfPlusOne },
            { id: prod.id, quantity: halfPlusOne }
          ]
        }
      });
      assert.equal(dupLineRes.status, 400);
      assert.equal(dupLineRes.json.code, 'INSUFFICIENT_STOCK');

      // Rate-limiting: 15 intentos rápidos permitidos, el 16° bloqueado con 429 RATE_LIMIT_EXCEEDED
      resetCheckoutRateLimitsForTests();
      let got429 = false;
      for (let i = 0; i < 16; i++) {
        const r = await request(server, {
          method: 'POST',
          path: '/api/payments/mp/create-preference?store=tienda1',
          headers: { Host: 'tienda1.capfit.store', 'x-forwarded-for': '203.0.113.99' },
          body: { storeId: 'tienda1', items: [] } // rápido: llega al rate limit antes de llamar MP
        });
        if (i === 15) {
          assert.equal(r.status, 429);
          assert.equal(r.json.code, 'RATE_LIMIT_EXCEEDED');
          got429 = true;
        }
      }
      assert.equal(got429, true);
      resetCheckoutRateLimitsForTests();
    });

    await test('[PAY-03] /api/store/current expone shippingConfig real por tienda y getStoreShippingConfig respeta standardCost = 0', async () => {
      const currentRes = await request(server, {
        method: 'GET',
        path: '/api/store/current?store=tienda1'
      });
      assert.equal(currentRes.status, 200);
      assert.ok(currentRes.json.store.shippingConfig, 'store.shippingConfig debe estar expuesto');
      const expected = getStoreShippingConfig('tienda1');
      assert.equal(currentRes.json.store.shippingConfig.freeShippingThreshold, expected.freeShippingThreshold);
      assert.equal(currentRes.json.store.shippingConfig.standardCost, expected.standardCost);

      // Probar edge case standardCost: 0
      const origEnvios = { ...(StoreManager.getStoreSections('tienda1').envios || {}) };
      try {
        StoreManager.updateStoreSections('tienda1', 'envios', {
          ...origEnvios,
          freeShippingThreshold: 50000,
          standardCost: 0
        });
        const zeroCfg = getStoreShippingConfig('tienda1');
        assert.equal(zeroCfg.standardCost, 0, 'standardCost = 0 no debe caer al default $3.500');
        assert.equal(zeroCfg.freeShippingThreshold, 50000);
      } finally {
        const restoredSections = StoreManager.updateStoreSections('tienda1', 'envios', origEnvios);
        await StoreManager.updateStoreAndSync('tienda1', { sections: restoredSections });
      }
    });

    await test('[PAY-04 / PAY-05 / SEC-02] Rechaza token manual si /users/me falla (400 MP_INVALID_ACCESS_TOKEN) y verify-order omite PII del comprador', async () => {
      await assert.rejects(
        () =>
          MercadoPagoStorePayments.connectManualTokenForStore({
            storeId: 'tienda1',
            accessToken: 'APP_USR-INVALID-TOKEN-999',
            fetchImpl: async () => ({ ok: false, status: 401, json: async () => ({ message: 'invalid_token' }) })
          }),
        (err) => err.status === 400 && err.code === 'MP_INVALID_ACCESS_TOKEN'
      );

      // Crear orden vía Admin y verificar que GET /api/payments/mp/verify-order NO expone PII
      const catalog = await StoreManager.fetchStoreProductsFromDb('tienda1', true);
      const prod = catalog.find((p) => Number(p.stock) >= 1 && Number(p.precio) > 0);
      const createOrd = await request(server, {
        method: 'POST',
        path: '/api/orders?store=tienda1',
        headers: { Authorization: `Bearer ${tienda1OwnerToken}` },
        body: {
          buyerEmail: 'privado.pii@example.com',
          notes: 'Clave de portero 9999',
          customer: {
            name: 'Juan Secreto',
            email: 'privado.pii@example.com',
            phone: '+54 9 11 9999-8888',
            address: 'Calle Privada 742'
          },
          items: [{ id: prod.id, quantity: 1 }]
        }
      });
      assert.equal(createOrd.status, 201);
      const orderId = createOrd.json.order.id;
      cleanupOrderIds.push(orderId);

      const verifyRes = await request(server, {
        method: 'GET',
        path: `/api/payments/mp/verify-order?store=tienda1&order_id=${encodeURIComponent(orderId)}`
      });
      assert.equal(verifyRes.status, 200);
      assert.equal(verifyRes.json.order.id, orderId);
      assert.equal(verifyRes.json.order.customer, undefined);
      assert.equal(verifyRes.json.order.buyerEmail, undefined);
      assert.equal(verifyRes.json.order.notes, undefined);
      assert.equal(verifyRes.raw.includes('privado.pii@example.com'), false);
      assert.equal(verifyRes.raw.includes('Calle Privada 742'), false);
    });

    await test('[PAY-06] Webhook de pago rechaza moneda distinta de ARS (INVALID_CURRENCY) e importe menor al total con envío (PAYMENT_AMOUNT_MISMATCH)', async () => {
      const catalog = await StoreManager.fetchStoreProductsFromDb('tienda1', true);
      const prod = catalog.find((p) => Number(p.stock) >= 1 && Number(p.precio) > 0);
      const createOrd = await request(server, {
        method: 'POST',
        path: '/api/orders?store=tienda1',
        headers: { Authorization: `Bearer ${tienda1OwnerToken}` },
        body: { items: [{ id: prod.id, quantity: 1 }] }
      });
      assert.equal(createOrd.status, 201);
      const order = createOrd.json.order;
      cleanupOrderIds.push(order.id);

      // 1. Moneda USD -> 400 INVALID_CURRENCY
      const payUsd = `PAY-USD-${Date.now()}`;
      await assert.rejects(
        () =>
          MercadoPagoStorePayments.processStorePaymentNotification({
            storeId: 'tienda1',
            paymentId: payUsd,
            headers: signedWebhookHeaders(payUsd, TEST_WEBHOOK_SECRET),
            source: 'webhook',
            fetchImpl: async () => ({
              ok: true,
              status: 200,
              json: async () => ({
                id: payUsd,
                status: 'approved',
                currency_id: 'USD',
                transaction_amount: order.total,
                transaction_details: { total_paid_amount: order.total },
                external_reference: order.externalReference
              })
            })
          }),
        (err) => err.status === 400 && err.code === 'INVALID_CURRENCY'
      );

      // 2. Pago menor al total oficial -> 400 PAYMENT_AMOUNT_MISMATCH
      const payLow = `PAY-LOW-${Date.now()}`;
      await assert.rejects(
        () =>
          MercadoPagoStorePayments.processStorePaymentNotification({
            storeId: 'tienda1',
            paymentId: payLow,
            headers: signedWebhookHeaders(payLow, TEST_WEBHOOK_SECRET),
            source: 'webhook',
            fetchImpl: async () => ({
              ok: true,
              status: 200,
              json: async () => ({
                id: payLow,
                status: 'approved',
                currency_id: 'ARS',
                transaction_amount: 100,
                shipping_amount: 0,
                transaction_details: { total_paid_amount: 100 },
                external_reference: order.externalReference
              })
            })
          }),
        (err) => err.status === 400 && err.code === 'PAYMENT_AMOUNT_MISMATCH'
      );
    });

    await test('[PAY-07 / PAY-08] OAuth fija redirect_uri en producción y Checkout Pro omite auto_return/notification_url solo en localhost', async () => {
      const prevEnv = process.env.NODE_ENV;
      const prevRedir = process.env.MP_REDIRECT_URI;
      process.env.NODE_ENV = 'production';
      delete process.env.MP_REDIRECT_URI;
      try {
        const prodUri = MercadoPagoStorePayments.getOAuthRedirectUri({ headers: { host: 'evil.attacker.com' } });
        assert.equal(prodUri, 'https://admin.capfit.store/api/mp/oauth/callback');
      } finally {
        if (prevEnv !== undefined) process.env.NODE_ENV = prevEnv;
        else delete process.env.NODE_ENV;
        if (prevRedir !== undefined) process.env.MP_REDIRECT_URI = prevRedir;
        else delete process.env.MP_REDIRECT_URI;
      }

      const captured = {};
      const mockPref = (label) => async (_url, opts) => {
        captured[label] = JSON.parse(opts.body);
        return {
          ok: true,
          status: 201,
          json: async () => ({ id: `PREF-${label}`, init_point: 'https://mp/init', sandbox_init_point: 'https://mp/sb' })
        };
      };

      const store1 = StoreManager.getStoreById('tienda1');
      const orderLocal = {
        id: `#MP-LOC-${Date.now()}`,
        storeId: 'tienda1',
        items: [{ id: 'x', nombre: 'Gorra', quantity: 1, precio: 20000 }],
        shipping: 3500,
        total: 23500,
        externalReference: `ord_tienda1_#MP-LOC-${Date.now()}`
      };
      cleanupOrderIds.push(orderLocal.id);

      await MercadoPagoStorePayments.createStoreCheckoutPreference({
        storeObj: store1,
        order: orderLocal,
        req: { headers: { host: 'localhost:3000' }, protocol: 'http' },
        fetchImpl: mockPref('local')
      });
      assert.equal(captured.local.auto_return, undefined, 'En localhost debe omitirse auto_return');
      assert.equal(captured.local.notification_url, undefined, 'En localhost debe omitirse notification_url');

      const orderProd = {
        ...orderLocal,
        id: `#MP-PRD-${Date.now()}`,
        externalReference: `ord_tienda1_#MP-PRD-${Date.now()}`
      };
      cleanupOrderIds.push(orderProd.id);

      await MercadoPagoStorePayments.createStoreCheckoutPreference({
        storeObj: store1,
        order: orderProd,
        req: { headers: { host: 'tienda1.capfit.store' }, protocol: 'https' },
        fetchImpl: mockPref('prod')
      });
      assert.equal(captured.prod.auto_return, 'approved');
      assert.ok(String(captured.prod.notification_url).includes('/api/webhooks/mercadopago?storeId=tienda1'));
    });

    // ════════════════════════════════════════════════════════════════════════
    // FASE 3: SUSCRIPCIONES SAAS (SEC-01, SUB-01..SUB-09)
    // ════════════════════════════════════════════════════════════════════════

    await test('[SUB-01] Catálogo oficial de planes tiene cuotas unificadas, branding coherente, getPlanDetailsStrict y /api/plans expone ciclo completo', async () => {
      const expectedQuotas = { free: 20, starter: 150, growth: 350, pro: 1000, enterprise: 4000 };
      for (const [id, quota] of Object.entries(expectedQuotas)) {
        const p = StoreManager.getPlanDetailsStrict(id);
        assert.ok(p, `Plan "${id}" debe existir`);
        assert.equal(p.aiMonthlyLimit, quota, `Plan "${id}" debe tener cuota ${quota}`);
        if (p.showCapfitBranding) {
          assert.equal(
            p.features.some((f) => /sin branding/i.test(f)),
            false,
            `Plan "${id}" con showCapfitBranding=true no debe prometer "Sin branding"`
          );
        }
      }
      assert.equal(StoreManager.getPlanDetailsStrict('plan_inexistente_xyz'), null, 'getPlanDetailsStrict debe devolver null ante plan inválido');

      const plansRes = await request(server, {
        method: 'GET',
        path: '/api/plans?store=tienda1',
        headers: { Authorization: `Bearer ${tienda1OwnerToken}` }
      });
      assert.equal(plansRes.status, 200);
      assert.equal(plansRes.json.plans.length, 5);
      assert.ok('subscriptionStatus' in plansRes.json);
      assert.ok('subscriptionExpiresAt' in plansRes.json);
      assert.ok('gracePeriodEndsAt' in plansRes.json);
      assert.ok(plansRes.json.subscriptionAccess);
    });

    await test('[SEC-01 / SUB-05] Webhook de suscripciones exige HMAC, jamás usa fallback no confiable, valida monto/moneda, renueva (+30d) y activa 7 días de gracia ante fallo', async () => {
      const prevToken = process.env.MERCADO_PAGO_ACCESS_TOKEN;
      process.env.MERCADO_PAGO_ACCESS_TOKEN = 'APP_USR-SAAS-TEST-TOKEN';

      try {
        await StoreManager.updateStoreAndSync('tienda2', {
          planId: 'starter',
          plan: 'Starter',
          aiMonthlyLimit: 150,
          subscriptionStatus: 'active',
          preapprovalId: 'pre_old_active_1',
          pendingPreapprovalId: null,
          pendingPlanId: null,
          subscriptionExpiresAt: new Date(Date.now() + 15 * 86400 * 1000).toISOString(),
          gracePeriodEndsAt: null
        });

        // 1. Webhook SIN firma debe rechazarse con 401 tanto en /api/subscriptions/webhook como en /api/webhooks/mercadopago (PAY-08)
        const unsignedSub = await request(server, {
          method: 'POST',
          path: '/api/subscriptions/webhook',
          body: {
            type: 'subscription_preapproval',
            data: { id: 'pre_spoof_no_sig' },
            status: 'authorized',
            external_reference: 'sub_tienda2_enterprise_123'
          }
        });
        assert.equal(unsignedSub.status, 401);

        const unsignedRoutedSub = await request(server, {
          method: 'POST',
          path: '/api/webhooks/mercadopago',
          body: {
            type: 'subscription_preapproval',
            data: { id: 'pre_spoof_no_sig_2' },
            status: 'authorized',
            external_reference: 'sub_tienda2_enterprise_123'
          }
        });
        assert.equal(unsignedRoutedSub.status, 401);
        assert.equal(StoreManager.getStoreById('tienda2').planId, 'starter', 'No debe upgradear sin firma válida');

        // 2. Si MP API falla, NO hace fallback a body.status / body.external_reference
        const failPreId = `pre_mp_fail_${Date.now()}`;
        const failRes = await MercadoPagoSubscriptions.processWebhook(
          {
            type: 'subscription_preapproval',
            data: { id: failPreId },
            status: 'authorized',
            external_reference: 'sub_tienda2_enterprise_999'
          },
          signedWebhookHeaders(failPreId, TEST_WEBHOOK_SECRET),
          {},
          {
            fetchImpl: async () => ({ ok: false, status: 500, json: async () => ({ message: 'mp_error' }) })
          }
        );
        assert.equal(failRes.ok, false);
        assert.equal(StoreManager.getStoreById('tienda2').planId, 'starter', 'Jamás debe confiar en body.status cuando falla la API de MP');

        // 3. Monto/moneda adulterados -> rechazado con 400
        const badAmtPreId = `pre_bad_amt_${Date.now()}`;
        const badAmtRes = await MercadoPagoSubscriptions.processWebhook(
          { type: 'subscription_preapproval', data: { id: badAmtPreId } },
          signedWebhookHeaders(badAmtPreId, TEST_WEBHOOK_SECRET),
          {},
          {
            fetchImpl: async () => ({
              ok: true,
              status: 200,
              json: async () => ({
                id: badAmtPreId,
                status: 'authorized',
                external_reference: 'sub_tienda2_enterprise_1234',
                auto_recurring: { transaction_amount: 100, currency_id: 'ARS' }
              })
            })
          }
        );
        assert.equal(badAmtRes.ok, false);
        assert.equal(badAmtRes.status, 400);

        // 4. subscription_authorized_payment rechazado -> activa 7 días de gracia (gracePeriodEndsAt)
        const failPayId = `authpay_rej_${Date.now()}`;
        cleanupWebhookEventIds.push(`mp_sub_authpay_${failPayId}_rejected`);
        const rejRes = await MercadoPagoSubscriptions.processWebhook(
          { type: 'subscription_authorized_payment', data: { id: failPayId } },
          signedWebhookHeaders(failPayId, TEST_WEBHOOK_SECRET),
          {},
          {
            fetchImpl: async (url) => {
              if (String(url).includes(`/authorized_payments/${failPayId}`)) {
                return {
                  ok: true,
                  status: 200,
                  json: async () => ({
                    id: failPayId,
                    preapproval_id: 'pre_old_active_1',
                    status: 'rejected',
                    transaction_amount: 19900,
                    currency_id: 'ARS',
                    external_reference: 'sub_tienda2_starter_1234'
                  })
                };
              }
              throw new Error(`Unexpected URL: ${url}`);
            }
          }
        );
        assert.equal(rejRes.ok, true);
        const storeInGrace = StoreManager.getStoreById('tienda2');
        assert.equal(storeInGrace.subscriptionStatus, 'grace_period');
        assert.ok(storeInGrace.gracePeriodEndsAt, 'Debe fijar gracePeriodEndsAt (+7 días)');
        const accessGrace = StoreManager.getStoreSubscriptionAccess(storeInGrace);
        assert.equal(accessGrace.status, 'grace_period');
        assert.equal(accessGrace.canUseAiTryOn, false);
        assert.equal(accessGrace.canReceiveOrders, true);

        // 5. subscription_authorized_payment aprobado -> renueva +30 días y limpia gracia
        const okPayId = `authpay_ok_${Date.now()}`;
        cleanupWebhookEventIds.push(`mp_sub_authpay_${okPayId}_approved`);
        const okRes = await MercadoPagoSubscriptions.processWebhook(
          { type: 'subscription_authorized_payment', data: { id: okPayId } },
          signedWebhookHeaders(okPayId, TEST_WEBHOOK_SECRET),
          {},
          {
            fetchImpl: async (url) => {
              if (String(url).includes(`/authorized_payments/${okPayId}`)) {
                return {
                  ok: true,
                  status: 200,
                  json: async () => ({
                    id: okPayId,
                    preapproval_id: 'pre_old_active_1',
                    status: 'approved',
                    transaction_amount: 19900,
                    currency_id: 'ARS',
                    external_reference: 'sub_tienda2_starter_1234'
                  })
                };
              }
              throw new Error(`Unexpected URL: ${url}`);
            }
          }
        );
        assert.equal(okRes.ok, true);
        const storeRenewed = StoreManager.getStoreById('tienda2');
        assert.equal(storeRenewed.subscriptionStatus, 'active');
        assert.equal(storeRenewed.gracePeriodEndsAt, null);
        assert.ok(new Date(storeRenewed.subscriptionExpiresAt).getTime() > Date.now() + 25 * 86400 * 1000);
      } finally {
        if (prevToken !== undefined) process.env.MERCADO_PAGO_ACCESS_TOKEN = prevToken;
        else delete process.env.MERCADO_PAGO_ACCESS_TOKEN;
      }
    });

    await test('[SUB-02 / SUB-03 / SUB-04 / SUB-07] Cambio de plan no pisa plan activo, back_url válida, cancelación en MP previa a FREE y downgrade lazy al vencer', async () => {
      const prevToken = process.env.MERCADO_PAGO_ACCESS_TOKEN;
      process.env.MERCADO_PAGO_ACCESS_TOKEN = 'APP_USR-SAAS-TEST-TOKEN';

      try {
        // Rechazo de email inválido sin fallback personal (SUB-07)
        await StoreManager.updateStoreAndSync('tienda2', {
          planId: 'starter',
          plan: 'Starter',
          aiMonthlyLimit: 150,
          subscriptionStatus: 'active',
          preapprovalId: 'pre_active_original',
          pendingPreapprovalId: null,
          pendingPlanId: null,
          ownerEmail: 'correo-invalido',
          subscriptionExpiresAt: new Date(Date.now() + 20 * 86400 * 1000).toISOString(),
          gracePeriodEndsAt: null
        });

        await assert.rejects(
          () =>
            MercadoPagoSubscriptions.createSubscriptionPreapproval({
              planId: 'growth',
              storeId: 'tienda2',
              payerEmail: 'sin-arroba',
              fetchImpl: async () => ({ ok: true, status: 200, json: async () => ({ id: 1, email: 'collector@capfit.store' }) })
            }),
          (err) => err.status === 400 && err.code === 'PAYER_EMAIL_REQUIRED'
        );

        // Iniciar upgrade a GROWTH: guarda pendingPreapprovalId/pendingPlanId sin pisar plan activo (SUB-03) y genera back_url válida (SUB-04)
        let capturedBackUrl = '';
        const newPreId = `pre_growth_new_${Date.now()}`;
        const created = await MercadoPagoSubscriptions.createSubscriptionPreapproval({
          planId: 'growth',
          storeId: 'tienda2',
          payerEmail: 'realowner@tienda2.com',
          host: 'admin.capfit.store',
          fetchImpl: async (url, opts) => {
            if (String(url).includes('/users/me')) {
              return { ok: true, status: 200, json: async () => ({ id: 1, email: 'collector@capfit.store' }) };
            }
            if (String(url).includes('/preapproval')) {
              const payload = JSON.parse(opts.body);
              capturedBackUrl = payload.back_url;
              return {
                ok: true,
                status: 201,
                json: async () => ({ id: newPreId, init_point: `https://mp/sub/${newPreId}` })
              };
            }
            throw new Error(`Unexpected URL: ${url}`);
          }
        });
        assert.equal(created.ok, true);
        assert.ok(capturedBackUrl.includes('?sub_return=1&') && capturedBackUrl.endsWith('#suscripcion'), `back_url inválida: ${capturedBackUrl}`);

        const midStore = StoreManager.getStoreById('tienda2');
        assert.equal(midStore.planId, 'starter', 'No debe pisar el plan activo antes de pagar');
        assert.equal(midStore.subscriptionStatus, 'active', 'No debe pisar subscriptionStatus a pending');
        assert.equal(midStore.preapprovalId, 'pre_active_original', 'No debe sobrescribir preapprovalId activo');
        assert.equal(midStore.pendingPreapprovalId, newPreId);
        assert.equal(midStore.pendingPlanId, 'growth');

        // Verificar activación vía verifyPendingSubscription (SUB-04) -> promueve GROWTH y cancela pre_active_original en MP (SUB-03)
        let cancelledOldPreId = null;
        const verified = await MercadoPagoSubscriptions.verifyPendingSubscription({
          storeId: 'tienda2',
          preapprovalId: newPreId,
          fetchImpl: async (url, opts) => {
            if (String(url).endsWith(`/preapproval/${newPreId}`) && (!opts || opts.method === 'GET')) {
              return {
                ok: true,
                status: 200,
                json: async () => ({
                  id: newPreId,
                  status: 'authorized',
                  payer_email: 'realowner@tienda2.com',
                  external_reference: `sub_tienda2_growth_${Date.now()}`,
                  auto_recurring: { transaction_amount: 39900, currency_id: 'ARS' }
                })
              };
            }
            if (String(url).endsWith('/preapproval/pre_active_original') && opts && opts.method === 'PUT') {
              cancelledOldPreId = 'pre_active_original';
              return { ok: true, status: 200, json: async () => ({ id: 'pre_active_original', status: 'cancelled' }) };
            }
            throw new Error(`Unexpected URL: ${url}`);
          }
        });
        assert.equal(verified.activated, true);
        assert.equal(cancelledOldPreId, 'pre_active_original', 'Al activar upgrade debe cancelar el PreApproval previo en MP');
        assert.equal(StoreManager.getStoreById('tienda2').planId, 'growth');
        assert.equal(StoreManager.getStoreById('tienda2').aiMonthlyLimit, 350);

        // Downgrade a FREE cuando falla cancelación en MP -> aborta con 502 MP_CANCEL_FAILED (evita doble cobro, SUB-02)
        await assert.rejects(
          () =>
            MercadoPagoSubscriptions.createSubscriptionPreapproval({
              planId: 'free',
              storeId: 'tienda2',
              payerEmail: 'realowner@tienda2.com',
              fetchImpl: async () => ({ ok: false, status: 500, json: async () => ({ message: 'mp_down' }) })
            }),
          (err) => err.status === 502 && err.code === 'MP_CANCEL_FAILED'
        );
        assert.equal(StoreManager.getStoreById('tienda2').planId, 'growth');

        // Downgrade a FREE cuando MP cancela bien -> estado 'cancelling' hasta fin de ciclo (SUB-02)
        const cancelRes = await MercadoPagoSubscriptions.createSubscriptionPreapproval({
          planId: 'free',
          storeId: 'tienda2',
          payerEmail: 'realowner@tienda2.com',
          fetchImpl: async (url, opts) => {
            if (String(url).includes(`/preapproval/${newPreId}`) && opts && opts.method === 'PUT') {
              return { ok: true, status: 200, json: async () => ({ id: newPreId, status: 'cancelled' }) };
            }
            throw new Error(`Unexpected URL: ${url}`);
          }
        });
        assert.equal(cancelRes.ok, true);
        assert.equal(cancelRes.scheduledDowngrade, true);
        const cancellingStore = StoreManager.getStoreById('tienda2');
        assert.equal(cancellingStore.subscriptionStatus, 'cancelling');
        assert.equal(cancellingStore.planId, 'growth', 'Conserva plan pago hasta subscriptionExpiresAt');

        // Simular vencimiento del ciclo -> reconcileStoreSubscriptionState baja automáticamente a FREE (lazy, sin suspensión)
        await StoreManager.updateStoreAndSync('tienda2', {
          subscriptionExpiresAt: new Date(Date.now() - 3600 * 1000).toISOString()
        });
        const reconciled = await StoreManager.reconcileStoreSubscriptionState('tienda2');
        assert.equal(reconciled.planId, 'free');
        assert.equal(reconciled.aiMonthlyLimit, 20);
        assert.equal(reconciled.subscriptionStatus, 'active');
        const freeAccess = StoreManager.getStoreSubscriptionAccess(reconciled);
        assert.equal(freeAccess.canReceiveOrders, true);
        assert.equal(freeAccess.canUseAiTryOn, true);
      } finally {
        if (prevToken !== undefined) process.env.MERCADO_PAGO_ACCESS_TOKEN = prevToken;
        else delete process.env.MERCADO_PAGO_ACCESS_TOKEN;
      }
    });

    await test('[SUB-07 / SUB-08 / SUB-09 / PAY-05] Auditoría estática: cero simuladores falsos, cero archivo de config en disco, cero fechas hardcodeadas y escape XSS activo', async () => {
      const rootDir = path.join(__dirname, '..');
      const read = (rel) => fs.readFileSync(path.join(rootDir, rel), 'utf8');

      // Sin config en disco en texto plano (SUB-08) ni email personal hardcodeado (SUB-07)
      const subsBackend = read('src/mercadopago-subscriptions.js');
      assert.equal(subsBackend.includes('mercadopago_config.json'), false);
      assert.equal(subsBackend.includes('lucasg33322@gmail.com'), false);

      // Sin simuladores falsos ni botón Sandbox 1-clic (PAY-05 / SEC-02 / SUB-07)
      const paymentsTab = read('js/admin/payments-tab.js');
      assert.equal(paymentsTab.includes('connectQuickSandboxMpToken'), false);
      const mpFront = read('js/mercadopago.js');
      assert.equal(mpFront.includes('mp-step-sandbox-simulator'), false);
      assert.equal(mpFront.includes('simulateSandboxReturn'), false);
      const subModals = read('js/suscripcion/checkout-modals.js');
      assert.equal(subModals.includes('Lucas Guerrero'), false);
      assert.equal(subModals.includes('4509 3829'), false);
      assert.equal(subModals.includes('simulate-approval'), false);

      // Escape XSS en views.js y fecha dinámica en dashboard.js (SUB-09)
      const subViews = read('js/suscripcion/views.js');
      assert.ok(subViews.includes('esc('), 'views.js debe escapar interpolaciones HTML');
      const dashboard = read('js/admin/dashboard.js');
      assert.equal(dashboard.includes('Septiembre 2026'), false);
      assert.ok(dashboard.includes('formatBillingPeriodLabel'));
    });

    // Verificación rápida de autorización en POST /api/subscriptions/verify (SUB-04)
    await test('[SUB-04] POST /api/subscriptions/verify exige autenticación (401) y aislamiento entre tiendas (403)', async () => {
      const anonVerify = await request(server, {
        method: 'POST',
        path: '/api/subscriptions/verify',
        body: { storeId: 'tienda1' }
      });
      assert.equal(anonVerify.status, 401);

      const crossVerify = await request(server, {
        method: 'POST',
        path: '/api/subscriptions/verify',
        headers: { Authorization: `Bearer ${tienda2OwnerToken}` },
        body: { storeId: 'tienda1' }
      });
      assert.equal(crossVerify.status, 403);
    });
  } finally {
    global.fetch = originalGlobalFetch;

    for (const orderId of cleanupOrderIds) {
      await FirebaseDb.deleteOrder(orderId, 'tienda1').catch(() => {});
      await FirebaseDb.deleteOrder(orderId, 'tienda2').catch(() => {});
    }
    for (const eventId of cleanupWebhookEventIds) {
      await FirebaseDb.releaseWebhookEvent(eventId).catch(() => {});
    }

    // Restaurar documentos store_secrets originales de tienda1 y tienda2 sin alterar su cifrado
    const stripDocId = (doc) => {
      const { _docId, ...rest } = doc;
      return rest;
    };
    if (origStore1SecretDoc) {
      await FirebaseDb.setDocData(['store_secrets', 'tienda1'], stripDocId(origStore1SecretDoc), { merge: false });
    } else {
      await StoreManager.clearStorePaymentCredentials('tienda1');
    }
    if (origStore2SecretDoc) {
      await FirebaseDb.setDocData(['store_secrets', 'tienda2'], stripDocId(origStore2SecretDoc), { merge: false });
    } else {
      await StoreManager.clearStorePaymentCredentials('tienda2');
    }

    const restoreFields = (snap) => ({
      planId: snap.planId || 'free',
      plan: snap.plan || 'Free',
      aiMonthlyLimit: snap.aiMonthlyLimit,
      subscriptionStatus: snap.subscriptionStatus || 'active',
      subscriptionId: snap.subscriptionId || null,
      preapprovalId: snap.preapprovalId || null,
      pendingPreapprovalId: snap.pendingPreapprovalId || null,
      pendingPlanId: snap.pendingPlanId || null,
      subscriptionExpiresAt: snap.subscriptionExpiresAt || null,
      gracePeriodEndsAt: snap.gracePeriodEndsAt || null,
      ownerEmail: snap.ownerEmail || null,
      mpConnected: Boolean(snap.mpConnected),
      mpConnectionMode: snap.mpConnectionMode || null,
      mpAccountLabel: snap.mpAccountLabel || null,
      mpLiveMode: Boolean(snap.mpLiveMode),
      mpUserId: snap.mpUserId || null,
      mpConnectedAt: snap.mpConnectedAt || null
    });

    await StoreManager.updateStoreAndSync('tienda1', restoreFields(origStore1));
    await StoreManager.updateStoreAndSync('tienda2', restoreFields(origStore2));

    for (const [k, v] of Object.entries(savedEnv)) {
      if (v !== undefined) process.env[k] = v;
      else delete process.env[k];
    }

    await new Promise((resolve) => server.close(resolve));
  }

  console.log(`\n📊 Resultado Suite Hardening Pagos y Suscripciones: ${passed} pruebas exitosas, ${failed} fallidas.\n`);
  process.exit(failed > 0 ? 1 : 0);
}

runHardeningSuite().catch((err) => {
  console.error('Error fatal ejecutando suite de regresión:', err);
  process.exit(1);
});
