# Auditoría de Pagos y Suscripciones — CAPFIT

> **Rama de trabajo:** `pagos-y-suscripciones` (desde `main` @ `3be136b`)  
> **Última actualización:** 2026-12-14  
> **Restricción crítica de despliegue:** Vercel Free (Hobby) — `/api` debe mantener estrictamente **una única Serverless Function** (`api/serverless.js`).  
> **Uso de este archivo:** Línea de contexto viva del proyecto. Cada decisión del `/grill-me` y cada corrección aplicada debe reflejarse acá actualizando estados (`[ ]` → `[~]` → `[x]`) y el registro de cambios al final.

---

## Resumen de Estado

| Categoría | Total | Pendientes `[ ]` | En progreso `[~]` | Resueltos `[x]` |
| :--- | :---: | :---: | :---: | :---: |
| **1. Seguridad Crítica (`SEC`)** | 6 | 0 | 0 | 6 |
| **2. Pagos Multi-Tenant (`PAY`)** | 9 | 0 | 0 | 9 |
| **3. Suscripciones SaaS (`SUB`)** | 9 | 0 | 0 | 9 |
| **TOTAL** | **24** | **0** | **0** | **24** |

**Leyenda de severidad:**
- 🔴 **CRÍTICO**: Vulnerabilidad explotable (fraude de pagos/planes, robo de credenciales/PII, pérdida de datos).
- 🟠 **ALTO**: Bug funcional grave que rompe cobros, suscripciones, stock o persistencia en Vercel.
- 🟡 **MEDIO**: Inconsistencia de negocio/UX, deuda técnica o fuga menor que afecta confiabilidad.
- 🟢 **BAJO**: Pulido visual, limpieza o mejora de mantenibilidad.

---

## 1. Seguridad Crítica (`SEC`)

- [x] **SEC-01** 🔴 **Webhook de Suscripciones falsificable (bypass de firma HMAC + fallback a payload no confiable)** *(Resuelto en Fase 3)*
  - **Archivos:** `src/mercadopago-subscriptions.js`, `src/routes/subscriptions.routes.js`, `src/services/mp-webhook-signature.js`
  - **Corrección aplicada:** Se exige firma HMAC-SHA256 válida + ventana anti-replay `ts` (±10 min) mediante `verifyMercadoPagoWebhookSignature` (bloqueando con HTTP `401`/`503` si falta `x-signature`/`x-request-id` o `MERCADO_PAGO_WEBHOOK_SECRET` en producción). Se eliminó por completo el fallback a `body.status`/`body.external_reference` no confiables: siempre se consulta la API oficial de Mercado Pago (`PreApproval.get` / `/authorized_payments/:id`), se valida moneda `ARS` y monto exacto contra el plan oficial, y se registra idempotencia distribuida con `FirebaseDb.claimWebhookEvent` (liberando el lock ante errores transitorios).

- [x] **SEC-02** 🔴 **Confirmación de pagos de tienda falsificable + bypass de Sandbox en producción + fuga de PII** *(Resuelto en Fase 2)*
  - **Archivos:** `src/services/mp-webhook-signature.js`, `src/routes/mp-payments.routes.js`, `src/mercadopago-store-payments.js`, `js/mercadopago.js`
  - **Corrección aplicada:** Se creó `src/services/mp-webhook-signature.js` con verificación criptográfica HMAC-SHA256 (`x-signature` + `x-request-id`), ventana anti-replay sobre `ts` (±10 min) y bloqueo obligatorio en producción si falta `MERCADO_PAGO_WEBHOOK_SECRET`. Se eliminaron por completo los simuladores falsos (`sandboxStatusOverride`, `mp_sandbox_checkout=1`, `sandbox_simulated`, `mp-step-sandbox-simulator`, `simulateSandboxReturn`), se usa `FirebaseDb.claimWebhookEvent` para idempotencia distribuida y `/api/payments/mp/verify-order` devuelve únicamente `toPublicOrderSummary` sin PII del comprador.

- [x] **SEC-03** 🔴 **`firestore.rules` expone toda la base de datos a lectura/escritura anónima (`request.auth == null`)** *(Resuelto en Fase 1)*
  - **Archivos:** `firestore.rules`, `scripts/test-rules.js`, `src/firebase-db.js`, `src/store-manager.js`, `src/customer-service.js`, `src/tenants/{store-secrets,ai-quota,tenant-resolver}.js`
  - **Corrección aplicada:** Se instaló `firebase-admin`, se migró `src/firebase-db.js` a **Firebase Admin SDK** primario (`FIREBASE_SERVICE_ACCOUNT_JSON` ya cargada y verificada en `.env` local con `sdkMode: 'admin'`) con primitivas unificadas y cero imports directos de `firebase/firestore` en el resto del backend. Se cerraron completamente las reglas en `firestore.rules` (cero `request.auth == null`, `store_secrets`/`orders`/`webhook_events`/`ai_logs`/`try_on_generations` server-only, `store_owners` restringido a SuperAdmin) y se verificó con `npm run test:rules`.

- [x] **SEC-04** 🔴 **Cifrado de tokens y firma de sesiones con clave débil/hardcodeada e inconsistencia entre módulos** *(Resuelto en Fase 1)*
  - **Archivos:** `src/tenants/store-crypto.js`, `src/auth-guard.js`, `src/mercadopago-store-payments.js`, `src/tenants/store-secrets.js`
  - **Corrección aplicada:** Se centralizó toda la derivación de claves AES-256-GCM y HMAC-SHA256 en `src/tenants/store-crypto.js` (`auth-guard.js` y `mercadopago-store-payments.js` delegan en la misma fuente, eliminando el secreto público hardcodeado). Se agregó lectura dual-key (`decryptStoreCredentialsDetailed`) y re-cifrado automático en `store-secrets.js` para migrar credenciales MP existentes a `MP_TOKEN_ENCRYPTION_KEY` sin downtime.

- [x] **SEC-05** 🔴 **Ataque de vaciado de stock (Inventory Drain DoS) + bypass de costo de envío en checkout público** *(Resuelto en Fase 2)*
  - **Archivos:** `src/routes/orders.routes.js`, `src/routes/mp-payments.routes.js`, `src/services/order-builder.js`, `src/mercadopago-store-payments.js`
  - **Corrección aplicada:** Se restringió `POST /api/orders` únicamente a Admin autenticado (`canManageStore`) con `allowShippingOverride: false`. Se agregó agregación de cantidades por producto para evitar bypass de stock con ítems duplicados en carrito, rate-limiting por IP/tienda (15 req/min → `429 RATE_LIMIT_EXCEEDED`) en `POST /api/payments/mp/create-preference`, se eliminó el descuento prematuro de stock en estado `Pendiente` y el stock ahora se descuenta/restaura únicamente mediante transacción atómica idempotente (`adjustStoreStockAtomic` + flags `stockDeducted`/`stockRestored`/`stockConflict`) al aprobar o cancelar el pago.

- [x] **SEC-06** 🔴 **Backdoor de creación silenciosa de tiendas ("Auto-Rehydration") en `AuthGuard`** *(Resuelto en Fase 1)*
  - **Archivos:** `src/auth-guard.js`
  - **Corrección aplicada:** Se eliminaron ambos bloques de auto-creación silenciosa de tiendas (`resolveUserPermissions` y `authenticateRequest`) que llamaban a `StoreManager.createStore()` desde el middleware de autenticación.

---

## 2. Pagos Multi-Tenant (`PAY`)

- [x] **PAY-01** 🟠 **Pérdida de estado de Mercado Pago y suscripción en cada Cold Start (`StoreManager.init`)** *(Resuelto en Fase 1)*
  - **Archivos:** `src/store-manager.js` (`hydrateStoreFromDbDoc`, `init`)
  - **Corrección aplicada:** `StoreManager.init()` ahora delega en `hydrateStoreFromDbDoc(st)` preservando todos los campos de suscripción (`planId`, `subscriptionStatus`, `subscriptionId`, `preapprovalId`, `pendingPreapprovalId`, `pendingPlanId`, `subscribedAt`, `payerEmail`, `subscriptionExpiresAt`, `gracePeriodEndsAt`) y de Mercado Pago (`mpConnected`, `mpConnectionMode`, `mpAccountLabel`, `mpLiveMode`, `mpUserId`, `mpConnectedAt`), además de actualizar `storesLastSyncAt`.

- [x] **PAY-02** 🟠 **Escrituras a Firestore sin `await` en entorno Serverless (pérdida silenciosa de cambios)** *(Resuelto en Fase 1 y Fase 2)*
  - **Archivos:** `src/store-manager.js`, `src/tenants/store-inventory.js`, `src/mercadopago-store-payments.js`, `src/services/order-builder.js`
  - **Corrección aplicada:** Todas las mutaciones de tienda en `mercadopago-store-payments.js` (`exchangeOAuthCodeForStore`, `connectManualTokenForStore`, `disconnectStoreMercadoPago`, `getStoreConnectionStatus`) hacen `await StoreManager.updateStoreAndSync(...)`, se eliminó `deductReservedStock` sin `await` y todas las actualizaciones de stock usan `await StoreManager.adjustStoreStockAtomic(...)`.

- [x] **PAY-03** 🟠 **Desajuste de envío gratis entre Carrito (frontend) y Backend** *(Resuelto en Fase 2)*
  - **Archivos:** `src/services/order-builder.js`, `src/routes/stores.routes.js`, `src/tenants/default-sections.js`, `js/store.js`, `js/cart.js`, `js/ui.js`, `js/mercadopago.js`
  - **Corrección aplicada:** Se creó `getStoreShippingConfig(storeId)` en backend (corrigiendo también el edge-case de `standardCost: 0`), se expuso `store.shippingConfig` en `GET /api/store/current`, se agregó `Store.getShippingConfig()` en `js/store.js` y se sincronizaron `js/cart.js`, `js/ui.js` (con listener `store:synced`) y `js/mercadopago.js` (refrescando totales tras `fetchFreshStoreStatus()`), eliminando todos los valores hardcodeados `$39.999` / `$3.500`.

- [x] **PAY-04** 🟠 **Validación laxa de Access Token manual en Admin** *(Resuelto en Fase 2)*
  - **Archivos:** `src/mercadopago-store-payments.js` (`connectManualTokenForStore`, `fetchMercadoPagoSellerProfile`)
  - **Corrección aplicada:** Se rechazan de inmediato tokens ficticios `TEST-SANDBOX-*` (`400 FAKE_SANDBOX_DISABLED`) y cualquier token manual cuya verificación contra `/users/me` falle o no devuelva `id` (`400 MP_INVALID_ACCESS_TOKEN`).

- [x] **PAY-05** 🟠 **Botón "Activar Modo Prueba (Sandbox) en 1 clic" visible en producción** *(Resuelto en Fase 2)*
  - **Archivos:** `js/admin/payments-tab.js`, `js/admin/dashboard.js`, `js/mercadopago.js`
  - **Corrección aplicada:** Se eliminaron completamente `connectQuickSandboxMpToken`, el botón `"Activar Modo Prueba (Sandbox) en 1 clic"`, su exportación en `AdminPanel` y todo el paso `mp-step-sandbox-simulator` del storefront (decisión Q4).

- [x] **PAY-06** 🟠 **Verificación incompleta de monto y moneda en webhook de pagos de tienda** *(Resuelto en Fase 2)*
  - **Archivos:** `src/mercadopago-store-payments.js` (`processStorePaymentNotification`)
  - **Corrección aplicada:** Se exige `currency_id === 'ARS'` (`400 INVALID_CURRENCY`) y se valida el importe efectivo cobrado (`transaction_details.total_paid_amount` o `transaction_amount + shipping_amount`) contra `order.total` completo incluyendo envío (`400 PAYMENT_AMOUNT_MISMATCH`).

- [x] **PAY-07** 🟡 **OAuth de Mercado Pago: `redirect_uri` dinámico y dominio `.com` vs `.com.ar`** *(Resuelto en Fase 2)*
  - **Archivos:** `src/mercadopago-store-payments.js` (`MP_OAUTH_AUTH_BASE`, `getOAuthRedirectUri`)
  - **Corrección aplicada:** `MP_OAUTH_AUTH_BASE` apunta por defecto a `https://auth.mercadopago.com.ar/authorization` (configurable vía `MP_OAUTH_AUTH_URL`/`MP_OAUTH_AUTH_BASE`) y `getOAuthRedirectUri` fija `https://admin.capfit.store/api/mp/oauth/callback` en producción si no se definió `MP_REDIRECT_URI` (nunca se deriva de un `host` no confiable en producción).

- [x] **PAY-08** 🟡 **Enrutamiento ambiguo de webhooks MP + falla de `auto_return` en `localhost`** *(Resuelto en Fase 2)*
  - **Archivos:** `src/routes/mp-payments.routes.js`, `src/mercadopago-store-payments.js`
  - **Corrección aplicada:** `/api/webhooks/mercadopago` enruta a suscripciones únicamente por `topic`/`type` (`preapproval`/`subscription`) o prefijo `sub_` en `external_reference`, resuelve `storeId` desde `ord_{storeId}_{orderId}` si falta en query, y `createStoreCheckoutPreference` omite `auto_return` y `notification_url` únicamente cuando `baseUrl` es `localhost`/`127.0.0.1`.

- [x] **PAY-09** 🟡 **Inconsistencia en estadísticas de clientes (`store_customers`) y reposición manual de stock en Admin** *(Resuelto en Fase 2)*
  - **Archivos:** `src/routes/orders.routes.js`, `src/mercadopago-store-payments.js`
  - **Corrección aplicada:** `store_customers.stats` (`totalOrders`, `totalSpent`, `lastOrderAt`) ahora se incrementa una única vez al pasar el pedido a `Aprobado` (`customerStatsCounted: true`) tanto por webhook MP como por aprobación manual en Admin; cancelar/rechazar desde `PUT /api/orders/:id` restaura stock atómicamente (`stockRestored: true`).

---

## 3. Suscripciones SaaS (`SUB`)

- [x] **SUB-01** 🟠 **Contradicción de cuotas y features de planes entre Backend y Frontend (sin fuente única de verdad)** *(Resuelto en Fase 3)*
  - **Archivos:** `src/tenants/plans.js`, `js/suscripcion/plans-state.js`
  - **Corrección aplicada:** Se unificó `src/tenants/plans.js` como única fuente de verdad con cuotas oficiales (`FREE` 20, `STARTER` 150, `GROWTH` 350, `PRO` 1.000, `ENTERPRISE` 4.000), features y flags de branding coherentes (`showCapfitBranding`), y metadatos de UI (`badge`, `badgeColor`, `tagline`, `tierLevel`). Se separó `getPlanDetailsStrict()` (retorna `null` para IDs inválidos) de `getPlanDetails()`/`getPlanDetailsOrDefault()`. En frontend, `js/suscripcion/plans-state.js` consume y renderiza directamente `data.plans` desde `/api/plans`.

- [x] **SUB-02** 🟠 **Doble cobro al bajar a plan `FREE` (no cancela el PreApproval activo en Mercado Pago)** *(Resuelto en Fase 3)*
  - **Archivos:** `src/mercadopago-subscriptions.js`, `src/tenants/tenant-resolver.js`, `src/store-manager.js`, `src/routes/subscriptions.routes.js`, `src/routes/stores.routes.js`
  - **Corrección aplicada:** Al bajar a `FREE` o cancelar (`cancelSubscription` / `createSubscriptionPreapproval`), si existe un `preapprovalId` activo primero se cancela en la API de Mercado Pago (abortando con `502 MP_CANCEL_FAILED` si MP falla para impedir doble cobro). Si resta ciclo pago (`subscriptionExpiresAt > now`), la tienda queda en estado `cancelling` conservando su plan y cuota hasta el vencimiento; al vencer, `StoreManager.reconcileStoreSubscriptionState` ejecuta el downgrade automático a `FREE` de forma lazy (sin cron extra en Vercel).

- [x] **SUB-03** 🟠 **Sobrescritura prematura de `subscriptionStatus: 'pending'` y `preapprovalId` al abrir checkout** *(Resuelto en Fase 3)*
  - **Archivos:** `src/mercadopago-subscriptions.js`
  - **Corrección aplicada:** Al iniciar un checkout de suscripción se guardan únicamente `pendingPreapprovalId` y `pendingPlanId` sin alterar `planId`, `subscriptionStatus` ni `preapprovalId` activos. Recién cuando la activación es verificada contra Mercado Pago (webhook o `verifyPendingSubscription`) se promueve el nuevo plan y se cancela automáticamente el `preapprovalId` anterior si existía un cambio de plan.

- [x] **SUB-04** 🟠 **`back_url` de suscripción rota (query string después de `#`) y modal de confirmación que nunca abre** *(Resuelto en Fase 3)*
  - **Archivos:** `src/mercadopago-subscriptions.js`, `src/routes/subscriptions.routes.js`, `js/suscripcion/plans-state.js`, `js/suscripcion/checkout-modals.js`, `js/suscripcion/views.js`
  - **Corrección aplicada:** `back_url` ahora coloca los query params antes del hash (`https://admin.capfit.store/?sub_return=1&plan=...&store=...#suscripcion`). Se agregó `POST /api/subscriptions/verify` (`verifyPendingSubscription`) para validar el estado real en Mercado Pago al retornar o al pulsar `"✓ Ya completé la suscripción"`, se exponen `subscriptionStatus`, `subscriptionExpiresAt`, `gracePeriodEndsAt`, `pendingPlanId` y `subscriptionAccess` en `/api/plans` y `/api/subscriptions/status`, y `plans-state.js` popula `estadoSuscripcion` y fechas reales.

- [x] **SUB-05** 🟠 **Pagos recurrentes mensuales (`subscription_authorized_payment`) y período de gracia nunca se activan** *(Resuelto en Fase 3)*
  - **Archivos:** `src/mercadopago-subscriptions.js`, `src/tenants/tenant-resolver.js`, `js/suscripcion/views.js`
  - **Corrección aplicada:** El webhook procesa tanto `subscription_preapproval` como `subscription_authorized_payment`: ante un cobro recurrente aprobado renueva `subscriptionExpiresAt` (+30 días) y limpia cualquier gracia previa; ante un cobro rechazado/fallido activa automáticamente `grace_period` por 7 días (`gracePeriodEndsAt`). `getStoreSubscriptionAccess` calcula `graceDaysRemaining` dinámicamente, exime planes `FREE` de suspensión por pago y `views.js` muestra avisos claros para `cancelling`, `grace_period` y `suspended`.

- [x] **SUB-06** 🟠 **Escrituras de suscripción sin `await` en Vercel Serverless** *(Resuelto en Fase 3)*
  - **Archivos:** `src/mercadopago-subscriptions.js`, `src/store-manager.js`
  - **Corrección aplicada:** Todas las mutaciones de suscripción (checkout pendiente, activación, renovación, período de gracia, cancelación y downgrade lazy) usan `await StoreManager.updateStoreAndSync(...)` garantizando persistencia en Firestore antes de responder la Lambda.

- [x] **SUB-07** 🟡 **Email personal hardcodeado como fallback de `payer_email` + datos ficticios en modal simulado** *(Resuelto en Fase 3)*
  - **Archivos:** `src/mercadopago-subscriptions.js`, `src/routes/subscriptions.routes.js`, `js/suscripcion/checkout-modals.js`, `js/suscripcion/views.js`
  - **Corrección aplicada:** Se eliminó el fallback personal `'lucasg33322@gmail.com'` (ahora se exige email real válido del usuario autenticado o de la tienda, retornando `400 VALID_PAYER_EMAIL_REQUIRED`), se eliminaron el simulador `sim_sub_*`, el modal de tarjeta ficticia (`"Lucas Guerrero"`, `"4509 3829"`) y la rama `simulated=true`, y `POST /api/subscriptions/simulate-approval` responde permanentemente `403 SIMULATED_APPROVAL_DISABLED`.

- [x] **SUB-08** 🟡 **Escritura de credenciales en archivo local efímero (`data/mercadopago_config.json`)** *(Resuelto en Fase 3)*
  - **Archivos:** `src/mercadopago-subscriptions.js`
  - **Corrección aplicada:** Se eliminó toda lectura/escritura a `data/mercadopago_config.json`; las credenciales SaaS de Mercado Pago se resuelven exclusivamente desde variables de entorno (`MERCADO_PAGO_ACCESS_TOKEN`, `MERCADO_PAGO_PUBLIC_KEY`, `MERCADO_PAGO_WEBHOOK_SECRET`).

- [x] **SUB-09** 🟢 **XSS en vista de Suscripción + fecha de período hardcodeada en Dashboard** *(Resuelto en Fase 3)*
  - **Archivos:** `js/suscripcion/plans-state.js`, `js/suscripcion/views.js`, `js/suscripcion/checkout-modals.js`, `js/admin/dashboard.js`
  - **Corrección aplicada:** Se exportó `escapeHtml` en `plans-state.js` y se escapó `activeStoreName` y toda metadata interpolada en `views.js` y `checkout-modals.js`. En `js/admin/dashboard.js` se reemplazó el texto fijo `"📅 Período: Septiembre 2026 · Se reinicia el 1° de Octubre"` por `formatBillingPeriodLabel(quota.period)` calculado dinámicamente.

---

## 4. Variables de Entorno Faltantes / a Configurar

| Variable | Estado actual en `.env` | Uso requerido |
| :--- | :---: | :--- |
| `MP_TOKEN_ENCRYPTION_KEY` | ❌ Falta | Clave maestra (64 hex chars / 32 bytes) para cifrado AES-256-GCM de tokens MP de tiendas |
| `SESSION_SECRET` | ❌ Falta | Clave independiente para firma HMAC de sesiones y estados OAuth |
| `MERCADO_PAGO_WEBHOOK_SECRET` | ❌ Falta | Secret de webhooks configurado en el panel de desarrolladores de Mercado Pago |
| `MP_REDIRECT_URI` | ❌ Falta | URI fija de callback OAuth (ej. `https://admin.capfit.store/api/mp/oauth/callback`) |
| `FIREBASE_SERVICE_ACCOUNT_JSON` | ✅ Cargada en `.env` local *(pendiente agregar en Vercel)* | Credencial Service Account para Firebase Admin SDK (requerida para operar con `firestore.rules` cerradas) |

---

## 5. Decisiones Acordadas (`/grill-me`)

> *(Todas las decisiones fueron alineadas con el usuario antes de iniciar la implementación.)*

1. **Cuotas y catálogo oficial de planes (`SUB-01`):** ✅ **Acordado** — Usar las cuotas del Backend (`FREE` 20, `STARTER` 150, `GROWTH` 350, `PRO` 1.000, `ENTERPRISE` 4.000) con `/api/plans` como única fuente de verdad, alineando features/branding y eliminando el fallback silencioso a `Starter` en `getPlanDetails`.
2. **Arquitectura de seguridad de Firestore (`SEC-03`):** ✅ **Acordado** — Migrar el backend (`src/firebase-db.js`) a **Firebase Admin SDK** usando `FIREBASE_SERVICE_ACCOUNT_JSON` y cerrar `firestore.rules` eliminando todos los `request.auth == null` (bloqueando completamente `store_secrets` desde cliente).
3. **Estrategia de reserva/descuento de stock y endpoint público de órdenes (`SEC-05`):** ✅ **Acordado** — Validar stock disponible al crear checkout, pero **descontar recién cuando MP aprueba el pago** mediante transacción atómica idempotente (`stockDeducted`) + marcar conflicto si se agotó en paralelo; agregar rate-limiting a checkout público y restringir `POST /api/orders` únicamente a Admin autenticado (eliminando `allowShippingOverride` público).
4. **Política de Modo Sandbox / Simulador en producción (`SEC-02`, `PAY-05`, `SUB-07`):** ✅ **Acordado** — **Eliminar los simuladores falsos por completo** (tanto en producción como en local): quitar botón Sandbox 1-clic, `/api/mp/connect-sandbox`, soporte de `sandboxStatus`/`simulated_status`, `simulate-approval` y modal simulado de suscripción. Todo pago/suscripción se valida siempre contra la API real de Mercado Pago (usando credenciales `TEST-` oficiales de MP para pruebas o `APP_USR-` para producción).
5. **Downgrade a FREE y período de gracia en suscripciones (`SUB-02`, `SUB-05`):** ✅ **Acordado** — Al cancelar/bajar a `FREE`: cancelar primero el `PreApproval` en Mercado Pago de inmediato, marcar la suscripción como `cancelling` manteniendo la cuota/plan pago hasta `subscriptionExpiresAt`, y bajar automáticamente a `FREE` al vencer (evaluación lazy sin cron extra en Vercel). Ante un cobro mensual fallido (`subscription_authorized_payment`), activar automáticamente **7 días de gracia** (`gracePeriodEndsAt`).
6. **Configuración de OAuth, Webhooks y migración de claves (`SEC-01`, `SEC-04`, `PAY-07`):** ✅ **Acordado** — Usar `auth.mercadopago.com.ar/authorization` (configurable vía `MP_OAUTH_AUTH_BASE`), `MP_REDIRECT_URI` fija en producción (`https://admin.capfit.store/api/mp/oauth/callback`), firma HMAC obligatoria en webhooks en producción con ventana `ts` e idempotencia, y cifrado AES centralizado con `MP_TOKEN_ENCRYPTION_KEY` + fallback temporal de lectura con clave legacy para migrar secretos ya guardados en Firestore sin downtime.
7. **Alcance y orden de ejecución de las correcciones:** ✅ **Acordado** — Ejecutar los 24 puntos completos en 4 fases verificadas (**Fase 1:** Seguridad Core/DB/Cold-Start → **Fase 2:** Pagos Multi-Tenant/Stock/Carrito → **Fase 3:** Suscripciones SaaS/Planes/UI → **Fase 4:** Tests de Regresión y `.env.example`), actualizando este `.md` al completar cada fase y pausando para revisión del usuario entre fases.

---

## 6. Registro de Cambios Realizados

| Fecha | IDs Resueltos | Commit | Resumen de cambios y verificación |
| :--- | :--- | :---: | :--- |
| 2026-12-14 | _(Auditoría inicial)_ | — | Creación del informe y lista de seguimiento en rama `pagos-y-suscripciones`. |
| 2026-12-14 | `SEC-03`, `SEC-04`, `SEC-06`, `PAY-01`, `PAY-02` *(infra)* | _(pendiente commit)_ | **Fase 1 completada:** `firebase-admin` instalado y migración unificada de `firebase-db.js` + 5 módulos backend (cero imports directos de `firebase/firestore`), `firestore.rules` cerradas sin `request.auth == null`, `FIREBASE_SERVICE_ACCOUNT_JSON` cargada y verificada en `.env` (`SDK: admin`), criptografía centralizada con migración dual-key en `store-crypto.js`/`store-secrets.js`/`auth-guard.js`, eliminación de ambos backdoors de auto-creación de tiendas en `auth-guard.js`, corrección de Cold-Start en `StoreManager.init()` y primitivas `updateStoreAndSync`/`adjustStoreStockAtomic`/`claimWebhookEvent`. Verificado con `npm run lint`, `npm run test:rules` y pruebas unitarias dirigidas. |
| 2026-12-14 | `SEC-02`, `SEC-05`, `PAY-02`..`PAY-09` | _(pendiente commit)_ | **Fase 2 reimplementada y verificada en runtime:** Nuevo verificador HMAC-SHA256 + anti-replay `ts` (`src/services/mp-webhook-signature.js`) con bloqueo en producción sin secret; eliminación total de simuladores falsos en backend, Admin (`payments-tab.js`, `dashboard.js`) y Storefront (`mercadopago.js`); idempotencia distribuida (`claimWebhookEvent`); `verify-order` sin PII (`toPublicOrderSummary`); `POST /api/orders` solo Admin sin `allowShippingOverride`; agregación de stock por producto duplicado y rate-limit 15 req/min; descuento/restauración atómica de stock al aprobar/cancelar pago; validación estricta `/users/me` + rechazo `TEST-SANDBOX-*`; validación de moneda `ARS` y total efectivo con envío; OAuth `auth.mercadopago.com.ar` + `MP_REDIRECT_URI` fija en prod; `await updateStoreAndSync`; `auto_return` seguro en `localhost`; enrutamiento explícito por `topic`; `shippingConfig` real desde `/api/store/current` sincronizado en `store.js`, `cart.js`, `ui.js` y `mercadopago.js`; `customerStatsCounted` idempotente. Verificado con `npm run lint`, `node -c` y 10 pruebas HTTP/Firestore reales contra Admin SDK. |
| 2026-12-14 | `SEC-01`, `SUB-01`..`SUB-09` | _(pendiente commit)_ | **Fase 3 completada y verificada en runtime:** `src/tenants/plans.js` unificado como única fuente de verdad (`FREE` 20, `STARTER` 150, `GROWTH` 350, `PRO` 1.000, `ENTERPRISE` 4.000) con `getPlanDetailsStrict` y metadata UI consumida desde `/api/plans`; `src/mercadopago-subscriptions.js` endurecido con HMAC-SHA256 + anti-replay `ts`, cero fallback a `body.status`/`external_reference`, validación estricta `ARS` y monto, idempotencia distribuida (`claimWebhookEvent`), procesamiento de `subscription_preapproval` y `subscription_authorized_payment` (renovación +30d y período de gracia automático de 7 días), cancelación real en MP antes de bajar a `FREE` (`cancelling` hasta fin de ciclo + downgrade lazy en `StoreManager.reconcileStoreSubscriptionState`), `pendingPreapprovalId`/`pendingPlanId` sin pisar plan activo + cancelación automática del `preapprovalId` anterior al actualizar, `back_url` válida antes de `#suscripcion` + `POST /api/subscriptions/verify`, todas las escrituras con `await StoreManager.updateStoreAndSync`, sin fallback de email personal ni archivo en disco `data/mercadopago_config.json`; `POST /api/subscriptions/simulate-approval` bloqueado con `403 SIMULATED_APPROVAL_DISABLED`; frontend (`plans-state.js`, `checkout-modals.js`, `views.js`, `dashboard.js`) sin modal ficticio, con escape XSS completo, avisos de estado (`cancelling`/`grace_period`/`suspended`) y período de cuota dinámico. Verificado con `npm run lint`, escaneo de patrones legacy (0 coincidencias) y 7 bloques de pruebas HTTP/Firestore reales contra Admin SDK. |
| 2026-12-14 | _(Fase 4 — Regresión & `.env.example`)_ | _(pendiente commit)_ | **Fase 4 completada y 100% en verde:** Suites existentes (`tests/security.test.js`, `tests/phase0-infrastructure.test.js`, `tests/phase1-mp-multitenant.test.js`) actualizadas al modelo endurecido (Admin-only `POST /api/orders`, webhooks firmados con HMAC-SHA256, stock atómico al aprobar/cancelar, limpieza automática en Firestore y de archivos temporales); nueva suite integral `tests/payments-subscriptions-hardening.test.js` (15 pruebas cubriendo los 24 hallazgos `SEC-01..06`, `PAY-01..09`, `SUB-01..09`); `.env.example` documentado con todas las variables de producción (`FIREBASE_SERVICE_ACCOUNT_JSON`, `MP_TOKEN_ENCRYPTION_KEY`, `SESSION_SECRET`, `MERCADO_PAGO_WEBHOOK_SECRET`, `MP_REDIRECT_URI`, `MP_OAUTH_AUTH_BASE`) y `package.json` actualizado (`test` + `lint` ampliado). Verificación final completa: `npm run lint` PASS, `npm run test:rules` 7/7 PASS, `npm test` **52/52 PASS** (59/59 totales). |
