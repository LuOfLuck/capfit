/**
 * CAPFIT — Suite de Pruebas Fase 1: Mercado Pago Multi-Tenant (OAuth, Checkout Pro Directo y Webhooks Firmados)
 *
 * Verifica:
 * 1. Bloqueo de checkout (409 MP_NOT_CONNECTED) cuando una tienda aún no vinculó su cuenta de Mercado Pago.
 * 2. Flujo OAuth 2.0 por tienda: auth.mercadopago.com.ar, estado firmado con HMAC, protección anti-CSRF/cross-tenant, intercambio de código y renovación automática de Refresh Token.
 * 3. Validación estricta de credenciales manuales (/users/me + rechazo de TEST-SANDBOX-*), aislamiento de Access Tokens entre Tienda 1 y Tienda 2, y 0% de comisión de plataforma.
 * 4. Confirmación mediante Webhooks multi-tenant firmados con HMAC-SHA256: rechazo sin firma (401), pago aprobado con descuento atómico de stock e idempotencia distribuida, rechazo de spoofing entre tiendas (403), cancelación con restauración única de stock y pago reembolsado.
 * 5. Desconexión segura de cuenta de Mercado Pago por tienda sin afectar a otras tiendas.
 */

const assert = require('node:assert/strict');
const http = require('node:http');
const app = require('../server');
const AuthGuard = require('../src/auth-guard');
const StoreManager = require('../src/store-manager');
const FirebaseDb = require('../src/firebase-db');
const MercadoPagoStorePayments = require('../src/mercadopago-store-payments');
const { createMercadoPagoWebhookSignature } = require('../src/services/mp-webhook-signature');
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

function buildSignedWebhookHeaders(dataId, secret) {
  const requestId = `req-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;
  const ts = Math.floor(Date.now() / 1000);
  const { header } = createMercadoPagoWebhookSignature({
    dataId: String(dataId),
    requestId,
    ts,
    secret
  });
  return {
    'x-signature': header,
    'x-request-id': requestId
  };
}

async function runPhase1Tests() {
  const prevWebhookSecret = process.env.MERCADO_PAGO_WEBHOOK_SECRET;
  const TEST_WEBHOOK_SECRET = 'test-mp-webhook-secret-phase1-2026';

  process.env.ADMIN_PASSWORD = 'TestSuperAdminMasterKey!2026';
  process.env.SESSION_SECRET = 'TestHmacSessionSecretKeyForCapFitPhase1Suite2026';
  process.env.MP_TOKEN_ENCRYPTION_KEY = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
  process.env.MP_CLIENT_ID = 'TEST_MP_CLIENT_ID_123456';
  process.env.MP_CLIENT_SECRET = 'TEST_MP_CLIENT_SECRET_654321';
  process.env.MERCADO_PAGO_WEBHOOK_SECRET = TEST_WEBHOOK_SECRET;

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));

  console.log('\n💳 Ejecutando Suite de Mercado Pago Multi-Tenant Fase 1 (OAuth, Checkout Pro Directo y Webhooks Firmados)...\n');

  let passed = 0;
  let failed = 0;

  async function test(name, fn) {
    try {
      await fn();
      console.log(`  ✅ PASS: ${name}`);
      passed++;
    } catch (err) {
      console.log(`  ❌ FAIL: ${name}`);
      console.log(`     Detalle: ${err.stack || err.message}`);
      failed++;
    }
  }

  await StoreManager.init();
  resetCheckoutRateLimitsForTests();

  // Guardar estado previo de credenciales MP de tienda1 y tienda2 para restaurar al finalizar
  const prevStore1Creds = await StoreManager.getStorePaymentCredentials('tienda1');
  const prevStore2Creds = await StoreManager.getStorePaymentCredentials('tienda2');
  const prevStore1Snap = { ...StoreManager.getStoreById('tienda1') };
  const prevStore2Snap = { ...StoreManager.getStoreById('tienda2') };

  const createdOrderIds = [];
  const createdWebhookEventIds = [];
  const originalGlobalFetch = global.fetch;

  const tienda1OwnerToken = AuthGuard.signSessionToken({
    role: 'store_owner',
    storeId: 'tienda1',
    uid: 'owner_tienda1',
    email: 'owner1@capfit.store'
  });

  try {
    await MercadoPagoStorePayments.disconnectStoreMercadoPago('tienda1');
    await MercadoPagoStorePayments.disconnectStoreMercadoPago('tienda2');

    // ── 1. BLOQUEO DE CHECKOUT CUANDO LA TIENDA NO CONECTÓ MERCADO PAGO ──
    await test('GET /api/store/current informa mpConnected: false y POST /api/payments/mp/create-preference bloquea el pago (409 MP_NOT_CONNECTED) si la tienda no vinculó Mercado Pago', async () => {
      const currentRes = await request(server, {
        method: 'GET',
        path: '/api/store/current?store=tienda1'
      });
      assert.equal(currentRes.status, 200);
      assert.equal(currentRes.json.store.id, 'tienda1');
      assert.equal(currentRes.json.store.mpConnected, false);

      const prefRes = await request(server, {
        method: 'POST',
        path: '/api/payments/mp/create-preference?store=tienda1',
        headers: { Host: 'tienda1.capfit.store' },
        body: {
          storeId: 'tienda1',
          items: [{ id: 1, quantity: 1 }],
          customer: {
            name: 'Comprador Sin MP',
            email: 'sinmp@example.com',
            phone: '1122334455',
            address: 'Av. Santa Fe 1234',
            city: 'CABA',
            zip: '1425'
          }
        }
      });
      assert.equal(prefRes.status, 409);
      assert.equal(prefRes.json.code, 'MP_NOT_CONNECTED');
    });

    // ── 2. FLUJO OAUTH 2.0 POR TIENDA Y RENOVACIÓN AUTOMÁTICA DE CREDENCIALES ──
    await test('GET /api/mp/oauth/authorize firma el state con HMAC por tienda, usa auth.mercadopago.com.ar y bloquea solicitudes OAuth cruzadas (403)', async () => {
      const crossTenantRes = await request(server, {
        method: 'GET',
        path: '/api/mp/oauth/authorize?store=tienda2',
        headers: { Authorization: `Bearer ${tienda1OwnerToken}` }
      });
      assert.equal(crossTenantRes.status, 403);

      const authUrlRes = await request(server, {
        method: 'GET',
        path: '/api/mp/oauth/authorize?store=tienda1',
        headers: { Authorization: `Bearer ${tienda1OwnerToken}` }
      });
      assert.equal(authUrlRes.status, 200);
      assert.equal(authUrlRes.json.storeId, 'tienda1');
      assert.ok(authUrlRes.json.authorizeUrl.includes('auth.mercadopago.com.ar/authorization'));
      assert.ok(authUrlRes.json.state);

      const verified = MercadoPagoStorePayments.verifyOAuthState(authUrlRes.json.state);
      assert.equal(verified.valid, true);
      assert.equal(verified.storeId, 'tienda1');

      const tampered = MercadoPagoStorePayments.verifyOAuthState(authUrlRes.json.state + 'tampered');
      assert.equal(tampered.valid, false);
    });

    await test('Intercambio OAuth cifra Access Token y Refresh Token exclusivamente en tienda1 y renueva automáticamente credenciales próximas a vencer', async () => {
      const state = MercadoPagoStorePayments.signOAuthState('tienda1');

      const mockFetchOAuth = async (url, options) => {
        if (String(url).includes('/oauth/token')) {
          const body = JSON.parse(options.body);
          assert.equal(body.grant_type, 'authorization_code');
          assert.equal(body.code, 'TG-OAUTH-CODE-TIENDA1');
          return {
            ok: true,
            status: 200,
            json: async () => ({
              access_token: 'APP_USR-OAUTH-TOKEN-TIENDA-1-SECRET',
              refresh_token: 'TG-REFRESH-TOKEN-TIENDA-1',
              public_key: 'APP_USR-PUBKEY-TIENDA-1',
              user_id: 99887766,
              expires_in: 15552000,
              live_mode: true
            })
          };
        }
        if (String(url).includes('/users/me')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              id: 99887766,
              nickname: 'MARCA1_OFICIAL',
              email: 'cobros@marca1.com'
            })
          };
        }
        throw new Error(`Unexpected URL: ${url}`);
      };

      const result = await MercadoPagoStorePayments.exchangeOAuthCodeForStore({
        code: 'TG-OAUTH-CODE-TIENDA1',
        state,
        req: { headers: { host: 'app.capfit.store' }, protocol: 'https' },
        fetchImpl: mockFetchOAuth
      });

      assert.equal(result.storeId, 'tienda1');
      assert.equal(result.mpAccountLabel, 'cobros@marca1.com');

      const statusT1 = await MercadoPagoStorePayments.getStoreConnectionStatus('tienda1');
      const statusT2 = await MercadoPagoStorePayments.getStoreConnectionStatus('tienda2');
      assert.equal(statusT1.mpConnected, true);
      assert.equal(statusT1.mpConnectionMode, 'oauth');
      assert.equal(statusT1.mpAccountLabel, 'cobros@marca1.com');
      assert.equal(statusT2.mpConnected, false);

      // Simular vencimiento próximo (< 24h) para probar renovación automática de Refresh Token
      const currentCreds = await StoreManager.getStorePaymentCredentials('tienda1');
      await StoreManager.saveStorePaymentCredentials('tienda1', {
        ...currentCreds,
        mpTokenExpiresAt: new Date(Date.now() + 60 * 1000).toISOString()
      });

      let refreshCalled = false;
      const mockFetchRefresh = async (url, options) => {
        if (String(url).includes('/oauth/token')) {
          const body = JSON.parse(options.body);
          assert.equal(body.grant_type, 'refresh_token');
          assert.equal(body.refresh_token, 'TG-REFRESH-TOKEN-TIENDA-1');
          refreshCalled = true;
          return {
            ok: true,
            status: 200,
            json: async () => ({
              access_token: 'APP_USR-OAUTH-RENOVADO-TIENDA-1',
              refresh_token: 'TG-REFRESH-TOKEN-TIENDA-1-NEW',
              public_key: 'APP_USR-PUBKEY-TIENDA-1',
              user_id: 99887766,
              expires_in: 15552000,
              live_mode: true
            })
          };
        }
        throw new Error(`Unexpected URL: ${url}`);
      };

      const refreshedCreds = await MercadoPagoStorePayments.ensureFreshStoreAccessToken('tienda1', {
        fetchImpl: mockFetchRefresh
      });
      assert.equal(refreshCalled, true);
      assert.equal(refreshedCreds.accessToken, 'APP_USR-OAUTH-RENOVADO-TIENDA-1');
    });

    // ── 3. VALIDACIÓN ESTRICTA /users/me + AISLAMIENTO ENTRE TIENDA 1 Y TIENDA 2 (0% COMISIÓN) ──
    await test('Rechaza tokens falsos TEST-SANDBOX-* y valida /users/me; Tienda 1 y Tienda 2 usan exclusivamente sus propios Access Tokens con 0% de comisión', async () => {
      const fakeSandboxRes = await request(server, {
        method: 'POST',
        path: '/api/mp/credentials/manual',
        headers: { Authorization: `Bearer ${tienda1OwnerToken}` },
        body: {
          storeId: 'tienda1',
          accessToken: 'TEST-SANDBOX-FAKE-TOKEN-123'
        }
      });
      assert.equal(fakeSandboxRes.status, 400);
      assert.equal(fakeSandboxRes.json.code, 'FAKE_SANDBOX_DISABLED');

      const mockUsersMe = (id, email) => async (url) => {
        if (String(url).includes('/users/me')) {
          return { ok: true, status: 200, json: async () => ({ id, email, nickname: email.split('@')[0] }) };
        }
        throw new Error(`Unexpected URL: ${url}`);
      };

      const connectT1 = await MercadoPagoStorePayments.connectManualTokenForStore({
        storeId: 'tienda1',
        accessToken: 'TEST-TOKEN-EXCLUSIVO-MARCA-1-999999',
        publicKey: 'TEST-PUB-MARCA-1',
        accountLabel: 'Cuenta MP Marca 1',
        fetchImpl: mockUsersMe(1010101, 'marca1@example.com')
      });
      assert.equal(connectT1.mpConnected, true);

      const connectT2 = await MercadoPagoStorePayments.connectManualTokenForStore({
        storeId: 'tienda2',
        accessToken: 'TEST-TOKEN-EXCLUSIVO-MARCA-2-888888',
        publicKey: 'TEST-PUB-MARCA-2',
        accountLabel: 'Cuenta MP Marca 2',
        fetchImpl: mockUsersMe(2020202, 'marca2@example.com')
      });
      assert.equal(connectT2.mpConnected, true);

      const capturedAuthHeaders = {};
      const capturedPayloads = {};

      const mockPreferenceFetch = async (url, options) => {
        const payload = JSON.parse(options.body);
        const stId = payload.metadata.store_id;
        capturedAuthHeaders[stId] = options.headers.Authorization;
        capturedPayloads[stId] = payload;
        return {
          ok: true,
          status: 201,
          json: async () => ({
            id: `PREF-${stId.toUpperCase()}-123`,
            init_point: `https://www.mercadopago.com.ar/checkout/v1/redirect?pref_id=PREF-${stId}`,
            sandbox_init_point: `https://sandbox.mercadopago.com.ar/checkout/v1/redirect?pref_id=PREF-${stId}`
          })
        };
      };

      const store1Obj = StoreManager.getStoreById('tienda1');
      const store2Obj = StoreManager.getStoreById('tienda2');
      const catalogT1 = await StoreManager.fetchStoreProductsFromDb('tienda1', true);
      const catalogT2 = await StoreManager.fetchStoreProductsFromDb('tienda2', true);
      const prodT1 = catalogT1.find((p) => Number(p.stock) >= 2 && Number(p.precio) > 0);
      const prodT2 = catalogT2.find((p) => Number(p.stock) >= 1 && Number(p.precio) > 0);
      assert.ok(prodT1 && prodT2);

      const orderT1 = {
        id: '#MP-TEST-T1',
        storeId: 'tienda1',
        buyerEmail: 'cliente1@example.com',
        customer: { name: 'Cliente Marca 1', email: 'cliente1@example.com', phone: '1144445555', address: 'Av. Cabildo 2000', postalCode: '1428' },
        items: [{ id: prodT1.id, nombre: prodT1.nombre, quantity: 2, precio: Number(prodT1.precio), unitPrice: Number(prodT1.precio) }],
        shipping: 0,
        total: Number(prodT1.precio) * 2,
        externalReference: 'ord_tienda1_#MP-TEST-T1'
      };

      const orderT2 = {
        id: '#MP-TEST-T2',
        storeId: 'tienda2',
        buyerEmail: 'cliente2@example.com',
        customer: { name: 'Cliente Marca 2', email: 'cliente2@example.com', phone: '1166667777', address: 'Av. Corrientes 3000', postalCode: '1193' },
        items: [{ id: prodT2.id, nombre: prodT2.nombre, quantity: 1, precio: Number(prodT2.precio), unitPrice: Number(prodT2.precio) }],
        shipping: 0,
        total: Number(prodT2.precio),
        externalReference: 'ord_tienda2_#MP-TEST-T2'
      };

      const prefT1 = await MercadoPagoStorePayments.createStoreCheckoutPreference({
        storeObj: store1Obj,
        order: orderT1,
        req: { headers: { host: 'tienda1.capfit.store' }, protocol: 'https' },
        fetchImpl: mockPreferenceFetch
      });

      const prefT2 = await MercadoPagoStorePayments.createStoreCheckoutPreference({
        storeObj: store2Obj,
        order: orderT2,
        req: { headers: { host: 'tienda2.capfit.store' }, protocol: 'https' },
        fetchImpl: mockPreferenceFetch
      });

      createdOrderIds.push('#MP-TEST-T1', '#MP-TEST-T2');

      assert.equal(capturedAuthHeaders.tienda1, 'Bearer TEST-TOKEN-EXCLUSIVO-MARCA-1-999999');
      assert.equal(capturedAuthHeaders.tienda2, 'Bearer TEST-TOKEN-EXCLUSIVO-MARCA-2-888888');
      assert.notEqual(capturedAuthHeaders.tienda1, capturedAuthHeaders.tienda2);

      assert.equal(capturedPayloads.tienda1.application_fee, undefined);
      assert.equal(capturedPayloads.tienda1.marketplace_fee, undefined);
      assert.equal(capturedPayloads.tienda2.application_fee, undefined);
      assert.equal(capturedPayloads.tienda2.marketplace_fee, undefined);

      assert.equal(prefT1.externalReference, 'ord_tienda1_#MP-TEST-T1');
      assert.equal(prefT2.externalReference, 'ord_tienda2_#MP-TEST-T2');
    });

    // ── 4. WEBHOOKS MULTI-TENANT FIRMADOS CON HMAC: APROBADO, STOCK ATÓMICO, IDEMPOTENCIA, RECHAZO Y REEMBOLSO ──
    const mockMpPayments = new Map();
    global.fetch = async (url, options) => {
      const urlStr = String(url);
      if (urlStr.startsWith('https://api.mercadopago.com/checkout/preferences')) {
        const body = JSON.parse(options.body || '{}');
        const stId = (body.metadata && body.metadata.store_id) || 'store';
        return {
          ok: true,
          status: 201,
          json: async () => ({
            id: `PREF-MOCK-${stId}-${Date.now()}`,
            init_point: `https://www.mercadopago.com.ar/checkout/v1/redirect?pref_id=PREF-MOCK-${stId}`,
            sandbox_init_point: `https://sandbox.mercadopago.com.ar/checkout/v1/redirect?pref_id=PREF-MOCK-${stId}`
          })
        };
      }
      const payMatch = urlStr.match(/^https:\/\/api\.mercadopago\.com\/v1\/payments\/([^/?]+)/);
      if (payMatch) {
        const payId = decodeURIComponent(payMatch[1]);
        const mocked = mockMpPayments.get(payId);
        if (!mocked) {
          return { ok: false, status: 404, json: async () => ({ message: 'payment not found' }) };
        }
        return { ok: true, status: 200, json: async () => mocked };
      }
      return originalGlobalFetch(url, options);
    };

    await test('Webhook firmado de pago aprobado actualiza orden a Aprobado, descuenta stock atómicamente, es idempotente y rechaza sin firma (401) o spoofing cross-tenant (403)', async () => {
      const catalogT1 = await StoreManager.fetchStoreProductsFromDb('tienda1', true);
      const prod = catalogT1.find((p) => Number(p.stock) >= 2 && Number(p.precio) > 0);
      assert.ok(prod, 'Debe existir un producto con stock >= 2 en tienda1');
      const stockBefore = Number(prod.stock);

      // Enviar precio manipulado ($1): servidor debe recalcular precio oficial y omitir PII en la respuesta
      const createRes = await request(server, {
        method: 'POST',
        path: '/api/payments/mp/create-preference?store=tienda1',
        headers: { Host: 'tienda1.capfit.store' },
        body: {
          storeId: 'tienda1',
          items: [{ id: prod.id, precio: 1, quantity: 1 }],
          customer: {
            name: 'Comprador Webhook',
            email: 'webhook@example.com',
            phone: '1155556666',
            address: 'Av. Libertador 1000',
            city: 'CABA',
            postalCode: '1425'
          }
        }
      });
      assert.equal(createRes.status, 201);
      assert.equal(createRes.json.order.items[0].precio, Number(prod.precio));
      assert.equal(createRes.json.order.customer, undefined, 'create-preference no debe filtrar PII en el resumen público');
      const orderId = createRes.json.order.id;
      const orderTotal = Number(createRes.json.order.total);
      const externalReference = createRes.json.externalReference;
      createdOrderIds.push(orderId);

      // Verificar que crear checkout pendiente NO descuenta stock (SEC-05)
      const afterPending = (await StoreManager.fetchStoreProductsFromDb('tienda1', true)).find((p) => String(p.id) === String(prod.id));
      assert.equal(Number(afterPending.stock), stockBefore, 'El stock no debe descontarse antes de la aprobación del pago');

      const paymentId = `PAY-APPROVED-${Date.now()}`;
      mockMpPayments.set(paymentId, {
        id: paymentId,
        status: 'approved',
        status_detail: 'accredited',
        currency_id: 'ARS',
        transaction_amount: orderTotal,
        shipping_amount: 0,
        transaction_details: { total_paid_amount: orderTotal },
        external_reference: externalReference
      });
      createdWebhookEventIds.push(`mp_pay_tienda1_${paymentId}_approved`);

      try {
        // Webhook SIN firma HMAC debe rechazarse con 401 (SEC-02)
        const unsignedWebhook = await request(server, {
          method: 'POST',
          path: '/api/webhooks/mercadopago?store=tienda1',
          body: { type: 'payment', data: { id: paymentId }, external_reference: externalReference }
        });
        assert.equal(unsignedWebhook.status, 401);

        // Intento de spoofing cross-tenant: procesar en tienda2 un pago cuya external_reference pertenece a tienda1
        const spoofHeaders = buildSignedWebhookHeaders(paymentId, TEST_WEBHOOK_SECRET);
        await assert.rejects(
          () =>
            MercadoPagoStorePayments.processStorePaymentNotification({
              storeId: 'tienda2',
              paymentId,
              externalReferenceHint: externalReference,
              headers: spoofHeaders,
              source: 'webhook'
            }),
          (err) => err.status === 403
        );

        // Webhook legítimo firmado para tienda1
        const signedHeaders = buildSignedWebhookHeaders(paymentId, TEST_WEBHOOK_SECRET);
        const webhookRes = await request(server, {
          method: 'POST',
          path: '/api/webhooks/mercadopago?store=tienda1',
          headers: signedHeaders,
          body: { type: 'payment', data: { id: paymentId } }
        });
        assert.equal(webhookRes.status, 200);
        assert.equal(webhookRes.json.paymentStatus, 'Aprobado');

        const updatedOrder = await StoreManager.getSingleStoreOrder('tienda1', orderId);
        assert.equal(updatedOrder.paymentStatus, 'Aprobado');
        assert.equal(updatedOrder.status, 'paid');
        assert.equal(updatedOrder.mpPaymentId, paymentId);
        assert.equal(updatedOrder.stockDeducted, true);
        assert.ok(updatedOrder.paidAt);

        const afterApproved = (await StoreManager.fetchStoreProductsFromDb('tienda1', true)).find((p) => String(p.id) === String(prod.id));
        assert.equal(Number(afterApproved.stock), stockBefore - 1, 'El stock debe descontarse en 1 al aprobarse el pago');

        // Webhook duplicado firmado verifica idempotencia distribuida (no descuenta stock de nuevo)
        const dupHeaders = buildSignedWebhookHeaders(paymentId, TEST_WEBHOOK_SECRET);
        const duplicateWebhookRes = await request(server, {
          method: 'POST',
          path: '/api/webhooks/mercadopago?store=tienda1',
          headers: dupHeaders,
          body: { type: 'payment', data: { id: paymentId } }
        });
        assert.equal(duplicateWebhookRes.status, 200);
        assert.equal(duplicateWebhookRes.json.alreadyProcessed, true);

        const afterDup = (await StoreManager.fetchStoreProductsFromDb('tienda1', true)).find((p) => String(p.id) === String(prod.id));
        assert.equal(Number(afterDup.stock), stockBefore - 1, 'Webhook duplicado no debe descontar stock dos veces');
      } finally {
        // Restaurar stock descontado para no alterar el inventario real
        const finalOrder = await StoreManager.getSingleStoreOrder('tienda1', orderId);
        if (finalOrder && finalOrder.stockDeducted && !finalOrder.stockRestored) {
          await StoreManager.adjustStoreStockAtomic('tienda1', [{ productId: String(prod.id), delta: +1 }], { allowClampToZero: true });
        }
      }
    });

    await test('Webhook de pago rechazado no descuenta stock en pendiente, y cancelar una orden aprobada restaura el stock atómicamente una sola vez', async () => {
      const productsBefore = await StoreManager.fetchStoreProductsFromDb('tienda1', true);
      const prodBefore = productsBefore.find((p) => Number(p.stock) >= 2 && Number(p.precio) > 0);
      assert.ok(prodBefore, 'Debe existir un producto con stock >= 2 en tienda1');
      const targetProdId = prodBefore.id;
      const initialStock = Number(prodBefore.stock);

      const createRes = await request(server, {
        method: 'POST',
        path: '/api/payments/mp/create-preference?store=tienda1',
        headers: { Host: 'tienda1.capfit.store' },
        body: {
          storeId: 'tienda1',
          items: [{ id: targetProdId, quantity: 2 }],
          customer: {
            name: 'Comprador Cancelacion',
            email: 'cancelado@example.com',
            phone: '1177778888',
            address: 'Calle Falsa 123',
            city: 'CABA',
            postalCode: '1400'
          }
        }
      });
      assert.equal(createRes.status, 201);
      const orderId = createRes.json.order.id;
      const orderTotal = Number(createRes.json.order.total);
      const externalReference = createRes.json.externalReference;
      createdOrderIds.push(orderId);

      // Stock intacto en Pendiente
      const prodPending = (await StoreManager.fetchStoreProductsFromDb('tienda1', true)).find((p) => String(p.id) === String(targetProdId));
      assert.equal(Number(prodPending.stock), initialStock);

      const approvePayId = `PAY-TO-CANCEL-${Date.now()}`;
      mockMpPayments.set(approvePayId, {
        id: approvePayId,
        status: 'approved',
        currency_id: 'ARS',
        transaction_amount: orderTotal,
        shipping_amount: 0,
        transaction_details: { total_paid_amount: orderTotal },
        external_reference: externalReference
      });
      createdWebhookEventIds.push(`mp_pay_tienda1_${approvePayId}_approved`, `mp_pay_tienda1_${approvePayId}_cancelled`);

      try {
        // 1. Se aprueba el pago -> descuenta 2 unidades
        const approveRes = await request(server, {
          method: 'POST',
          path: '/api/webhooks/mercadopago?store=tienda1',
          headers: buildSignedWebhookHeaders(approvePayId, TEST_WEBHOOK_SECRET),
          body: { type: 'payment', data: { id: approvePayId } }
        });
        assert.equal(approveRes.status, 200);
        assert.equal(approveRes.json.paymentStatus, 'Aprobado');

        const prodAfterApprove = (await StoreManager.fetchStoreProductsFromDb('tienda1', true)).find((p) => String(p.id) === String(targetProdId));
        assert.equal(Number(prodAfterApprove.stock), initialStock - 2);

        // 2. MP notifica cancelación del pago -> restaura exactamente 2 unidades (stockRestored: true)
        mockMpPayments.set(approvePayId, {
          id: approvePayId,
          status: 'cancelled',
          currency_id: 'ARS',
          transaction_amount: orderTotal,
          shipping_amount: 0,
          transaction_details: { total_paid_amount: orderTotal },
          external_reference: externalReference
        });

        const cancelWebhook = await request(server, {
          method: 'POST',
          path: '/api/webhooks/mercadopago?store=tienda1',
          headers: buildSignedWebhookHeaders(approvePayId, TEST_WEBHOOK_SECRET),
          body: { type: 'payment', data: { id: approvePayId } }
        });
        assert.equal(cancelWebhook.status, 200);
        assert.equal(cancelWebhook.json.paymentStatus, 'Cancelado');

        const prodAfterCancel = (await StoreManager.fetchStoreProductsFromDb('tienda1', true)).find((p) => String(p.id) === String(targetProdId));
        assert.equal(Number(prodAfterCancel.stock), initialStock);

        const cancelledOrder = await StoreManager.getSingleStoreOrder('tienda1', orderId);
        assert.equal(cancelledOrder.paymentStatus, 'Cancelado');
        assert.equal(cancelledOrder.stockRestored, true);
      } finally {
        const finalOrder = await StoreManager.getSingleStoreOrder('tienda1', orderId);
        if (finalOrder && finalOrder.stockDeducted && !finalOrder.stockRestored) {
          await StoreManager.adjustStoreStockAtomic('tienda1', [{ productId: String(targetProdId), delta: +2 }], { allowClampToZero: true });
        }
      }
    });

    await test('Webhook firmado de pago reembolsado actualiza el estado a Reembolsado', async () => {
      const catalogT2 = await StoreManager.fetchStoreProductsFromDb('tienda2', true);
      const prodT2 = catalogT2.find((p) => Number(p.stock) >= 1 && Number(p.precio) > 0);
      assert.ok(prodT2);

      const createRes = await request(server, {
        method: 'POST',
        path: '/api/payments/mp/create-preference?store=tienda2',
        headers: { Host: 'tienda2.capfit.store' },
        body: {
          storeId: 'tienda2',
          items: [{ id: prodT2.id, quantity: 1 }],
          customer: {
            name: 'Comprador Reembolso',
            email: 'reembolso@example.com',
            phone: '1199990000',
            address: 'Av. Rivadavia 5000',
            city: 'CABA',
            postalCode: '1424'
          }
        }
      });
      assert.equal(createRes.status, 201);
      const orderId = createRes.json.order.id;
      const orderTotal = Number(createRes.json.order.total);
      const externalReference = createRes.json.externalReference;
      createdOrderIds.push(orderId);

      const refundPayId = `PAY-REFUND-${Date.now()}`;
      mockMpPayments.set(refundPayId, {
        id: refundPayId,
        status: 'refunded',
        currency_id: 'ARS',
        transaction_amount: orderTotal,
        shipping_amount: 0,
        transaction_details: { total_paid_amount: orderTotal },
        external_reference: externalReference
      });
      createdWebhookEventIds.push(`mp_pay_tienda2_${refundPayId}_refunded`);

      const refundWebhook = await request(server, {
        method: 'POST',
        path: '/api/webhooks/mercadopago?store=tienda2',
        headers: buildSignedWebhookHeaders(refundPayId, TEST_WEBHOOK_SECRET),
        body: { type: 'payment', data: { id: refundPayId } }
      });
      assert.equal(refundWebhook.status, 200);
      assert.equal(refundWebhook.json.paymentStatus, 'Reembolsado');
    });

    // ── 5. DESCONEXIÓN DE CUENTA MERCADO PAGO ──
    await test('POST /api/mp/credentials/disconnect elimina credenciales de la tienda sin afectar a otras tiendas', async () => {
      const discRes = await request(server, {
        method: 'POST',
        path: '/api/mp/credentials/disconnect',
        headers: { Authorization: `Bearer ${tienda1OwnerToken}` },
        body: { storeId: 'tienda1' }
      });
      assert.equal(discRes.status, 200);
      assert.equal(discRes.json.mpConnected, false);

      const statusT2 = await MercadoPagoStorePayments.getStoreConnectionStatus('tienda2');
      assert.equal(statusT2.mpConnected, true);
    });
  } finally {
    global.fetch = originalGlobalFetch;

    // Limpiar órdenes y eventos webhook temporales de Firestore
    for (const orderId of createdOrderIds) {
      await FirebaseDb.deleteOrder(orderId, 'tienda1').catch(() => {});
      await FirebaseDb.deleteOrder(orderId, 'tienda2').catch(() => {});
    }
    for (const eventId of createdWebhookEventIds) {
      await FirebaseDb.releaseWebhookEvent(eventId).catch(() => {});
    }

    // Restaurar credenciales MP originales de tienda1 y tienda2
    if (prevStore1Creds && prevStore1Creds.accessToken) {
      await StoreManager.saveStorePaymentCredentials('tienda1', prevStore1Creds);
    } else {
      await StoreManager.clearStorePaymentCredentials('tienda1');
    }
    await StoreManager.updateStoreAndSync('tienda1', {
      mpConnected: Boolean(prevStore1Snap.mpConnected),
      mpConnectionMode: prevStore1Snap.mpConnectionMode || null,
      mpAccountLabel: prevStore1Snap.mpAccountLabel || null,
      mpLiveMode: prevStore1Snap.mpLiveMode || false,
      mpUserId: prevStore1Snap.mpUserId || null,
      mpConnectedAt: prevStore1Snap.mpConnectedAt || null
    });

    if (prevStore2Creds && prevStore2Creds.accessToken) {
      await StoreManager.saveStorePaymentCredentials('tienda2', prevStore2Creds);
    } else {
      await StoreManager.clearStorePaymentCredentials('tienda2');
    }
    await StoreManager.updateStoreAndSync('tienda2', {
      mpConnected: Boolean(prevStore2Snap.mpConnected),
      mpConnectionMode: prevStore2Snap.mpConnectionMode || null,
      mpAccountLabel: prevStore2Snap.mpAccountLabel || null,
      mpLiveMode: prevStore2Snap.mpLiveMode || false,
      mpUserId: prevStore2Snap.mpUserId || null,
      mpConnectedAt: prevStore2Snap.mpConnectedAt || null
    });

    if (prevWebhookSecret !== undefined) {
      process.env.MERCADO_PAGO_WEBHOOK_SECRET = prevWebhookSecret;
    } else {
      delete process.env.MERCADO_PAGO_WEBHOOK_SECRET;
    }

    await new Promise((resolve) => server.close(resolve));
  }

  console.log(`\n📊 Resultado Fase 1: ${passed} pruebas exitosas, ${failed} fallidas.\n`);
  process.exit(failed > 0 ? 1 : 0);
}

runPhase1Tests().catch((err) => {
  console.error('Error fatal ejecutando pruebas de Fase 1:', err);
  process.exit(1);
});
