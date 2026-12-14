/**
 * CAPFIT — Verificador Unificado de Firmas HMAC-SHA256 de Webhooks de Mercado Pago
 *
 * Implementa la especificación oficial de Mercado Pago:
 * - Header `x-signature`: `ts=<timestamp>,v1=<hmac_sha256_hex>`
 * - Header `x-request-id`: `<uuid>`
 * - Manifest: `id:<data.id>;request-id:<x-request-id>;ts:<ts>;`
 * - Validación de ventana anti-replay sobre `ts` (por defecto ±10 minutos)
 * - En producción (`NODE_ENV=production` o `VERCEL`), exige `MERCADO_PAGO_WEBHOOK_SECRET`
 *   y headers válidos sin excepciones (SEC-01 / SEC-02).
 */

const crypto = require('crypto');
const StoreCrypto = require('../tenants/store-crypto');

const MAX_WEBHOOK_PAST_SKEW_MS = 10 * 60 * 1000;   // 10 minutos hacia atrás
const MAX_WEBHOOK_FUTURE_SKEW_MS = 2 * 60 * 1000;  // 2 minutos de margen de reloj hacia adelante

function getHeaderCaseInsensitive(headers, name) {
  if (!headers || typeof headers !== 'object') return '';
  const target = String(name).toLowerCase();
  for (const [k, v] of Object.entries(headers)) {
    if (String(k).toLowerCase() === target) {
      return Array.isArray(v) ? String(v[0] || '').trim() : String(v || '').trim();
    }
  }
  return '';
}

function parseSignatureHeader(signatureHeader) {
  if (!signatureHeader || typeof signatureHeader !== 'string') {
    return { ts: '', v1: '' };
  }
  let ts = '';
  let v1 = '';
  for (const part of signatureHeader.split(',')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim().toLowerCase();
    const val = part.slice(idx + 1).trim();
    if (key === 'ts') ts = val;
    if (key === 'v1') v1 = val;
  }
  return { ts, v1 };
}

function parseTimestampMs(tsRaw) {
  if (!tsRaw || !/^\d+$/.test(tsRaw)) return null;
  const num = Number(tsRaw);
  if (!Number.isFinite(num) || num <= 0) return null;
  // Mercado Pago suele enviar `ts` en segundos Unix (10 dígitos) o milisegundos (13 dígitos)
  return num < 1e12 ? num * 1000 : num;
}

/**
 * Construye una firma válida de Mercado Pago (útil también en tests automatizados).
 */
function createMercadoPagoWebhookSignature({ dataId, requestId, ts = Math.floor(Date.now() / 1000), secret }) {
  const normalizedId = String(dataId || '').trim().toLowerCase();
  const tsStr = String(ts).trim();
  const manifest = `id:${normalizedId};request-id:${String(requestId || '').trim()};ts:${tsStr};`;
  const v1 = crypto.createHmac('sha256', String(secret)).update(manifest).digest('hex');
  return {
    manifest,
    ts: tsStr,
    v1,
    header: `ts=${tsStr},v1=${v1}`
  };
}

/**
 * Valida la firma HMAC y frescura (`ts`) de un webhook entrante de Mercado Pago.
 *
 * @returns {{ valid: boolean, status?: number, code?: string, error?: string, skippedInDev?: boolean }}
 */
function verifyMercadoPagoWebhookSignature({
  headers = {},
  dataId = '',
  secret = process.env.MERCADO_PAGO_WEBHOOK_SECRET || '',
  nowMs = Date.now(),
  maxPastSkewMs = MAX_WEBHOOK_PAST_SKEW_MS,
  maxFutureSkewMs = MAX_WEBHOOK_FUTURE_SKEW_MS,
  requireInProduction = true
}) {
  const trimmedSecret = String(secret || '').trim();
  const isProd = StoreCrypto.isProductionRuntime();
  const signatureHeader = getHeaderCaseInsensitive(headers, 'x-signature');
  const requestId = getHeaderCaseInsensitive(headers, 'x-request-id');

  if (!trimmedSecret) {
    if (requireInProduction && isProd) {
      return {
        valid: false,
        status: 503,
        code: 'WEBHOOK_SECRET_NOT_CONFIGURED',
        error: 'MERCADO_PAGO_WEBHOOK_SECRET no está configurada en producción. Webhook rechazado por seguridad.'
      };
    }
    return { valid: true, skippedInDev: true };
  }

  if (!signatureHeader || !requestId) {
    return {
      valid: false,
      status: 401,
      code: 'WEBHOOK_SIGNATURE_MISSING',
      error: 'Headers de firma de Mercado Pago (x-signature y x-request-id) obligatorios.'
    };
  }

  const { ts, v1 } = parseSignatureHeader(signatureHeader);
  if (!ts || !v1 || !/^[a-fA-F0-9]{64}$/.test(v1)) {
    return {
      valid: false,
      status: 401,
      code: 'WEBHOOK_SIGNATURE_MALFORMED',
      error: 'Formato inválido en header x-signature de Mercado Pago.'
    };
  }

  const tsMs = parseTimestampMs(ts);
  if (!tsMs) {
    return {
      valid: false,
      status: 401,
      code: 'WEBHOOK_TIMESTAMP_INVALID',
      error: 'Timestamp (ts) inválido en x-signature.'
    };
  }

  const ageMs = nowMs - tsMs;
  if (ageMs > maxPastSkewMs || ageMs < -maxFutureSkewMs) {
    return {
      valid: false,
      status: 401,
      code: 'WEBHOOK_TIMESTAMP_EXPIRED',
      error: 'Webhook expirado o fuera de la ventana temporal permitida (posible replay attack).'
    };
  }

  const rawDataId = String(dataId || '').trim();
  const candidateIds = rawDataId === rawDataId.toLowerCase()
    ? [rawDataId]
    : [rawDataId.toLowerCase(), rawDataId];

  const providedBuf = Buffer.from(v1.toLowerCase(), 'hex');

  for (const cid of candidateIds) {
    const manifest = `id:${cid};request-id:${requestId};ts:${ts};`;
    const expectedHex = crypto.createHmac('sha256', trimmedSecret).update(manifest).digest('hex');
    const expectedBuf = Buffer.from(expectedHex, 'hex');
    if (providedBuf.length === expectedBuf.length && crypto.timingSafeEqual(providedBuf, expectedBuf)) {
      return { valid: true, tsMs, requestId };
    }
  }

  return {
    valid: false,
    status: 401,
    code: 'WEBHOOK_SIGNATURE_INVALID',
    error: 'Firma HMAC-SHA256 de webhook de Mercado Pago inválida.'
  };
}

module.exports = {
  MAX_WEBHOOK_PAST_SKEW_MS,
  MAX_WEBHOOK_FUTURE_SKEW_MS,
  createMercadoPagoWebhookSignature,
  verifyMercadoPagoWebhookSignature
};
