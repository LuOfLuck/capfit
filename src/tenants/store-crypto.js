/**
 * CAPFIT — Criptografía Centralizada de Credenciales y Sesiones (AES-256-GCM, HMAC-SHA256 y scrypt)
 *
 * Fuente única de verdad para:
 * - Cifrado AES-256-GCM de credenciales de pasarela de pago por tienda (`MP_TOKEN_ENCRYPTION_KEY`)
 * - Migración sin downtime (lectura dual-key desde claves legacy con re-cifrado automático)
 * - Firma HMAC-SHA256 de sesiones y estados OAuth (`SESSION_SECRET`)
 * - Hashing de contraseñas de tienda (`scrypt_v1`)
 */

const crypto = require('crypto');

const FIREBASE_PROJECT_ID = process.env.FIREBASE_PROJECT_ID || 'capfit-6689b';

let _warnedEncryptionKey = false;
let _warnedSessionSecret = false;

function isProductionRuntime() {
  return process.env.NODE_ENV === 'production' || Boolean(process.env.VERCEL);
}

/**
 * Devuelve el secreto maestro para firma HMAC (sesiones Admin/Cliente y estado OAuth).
 * Prioriza SESSION_SECRET (>=16 chars), luego ADMIN_TOKEN_SECRET.
 */
function getSessionHmacSecret() {
  const sessionSecret = (process.env.SESSION_SECRET || '').trim();
  if (sessionSecret.length >= 16) {
    return sessionSecret;
  }

  const adminTokenSecret = (process.env.ADMIN_TOKEN_SECRET || '').trim();
  if (adminTokenSecret.length >= 16) {
    return adminTokenSecret;
  }

  if (!_warnedSessionSecret) {
    _warnedSessionSecret = true;
    const level = isProductionRuntime() ? 'error' : 'warn';
    console[level](
      '🚨 [Security] SESSION_SECRET no configurada (mínimo 16 caracteres). Configure SESSION_SECRET en sus variables de entorno.'
    );
  }

  // Derivación determinística de respaldo únicamente para evitar caída en entornos aún no migrados
  const fallbackSeed = `${process.env.ADMIN_PASSWORD || ''}::${process.env.MP_TOKEN_ENCRYPTION_KEY || ''}::${FIREBASE_PROJECT_ID}::capfit-serverless-v1`;
  return crypto.createHash('sha256').update(fallbackSeed).digest('hex');
}

function hasDedicatedEncryptionKey() {
  return (process.env.MP_TOKEN_ENCRYPTION_KEY || '').trim().length >= 16;
}

function hasDedicatedSessionSecret() {
  return (
    (process.env.SESSION_SECRET || '').trim().length >= 16 ||
    (process.env.ADMIN_TOKEN_SECRET || '').trim().length >= 16
  );
}

/**
 * Clave maestra primaria de 32 bytes para AES-256-GCM.
 */
function getMasterEncryptionKey32() {
  const dedicated = (process.env.MP_TOKEN_ENCRYPTION_KEY || '').trim();
  if (dedicated.length >= 16) {
    return crypto.createHash('sha256').update(`capfit-aes256gcm::${dedicated}`).digest();
  }

  if (!_warnedEncryptionKey) {
    _warnedEncryptionKey = true;
    const level = isProductionRuntime() ? 'error' : 'warn';
    console[level](
      '🚨 [Security] MP_TOKEN_ENCRYPTION_KEY no configurada (mínimo 16 caracteres). Configure MP_TOKEN_ENCRYPTION_KEY para aislar el cifrado de credenciales MP.'
    );
  }

  const sessionSecret = (process.env.SESSION_SECRET || '').trim();
  if (sessionSecret.length >= 16) {
    return crypto.createHash('sha256').update(`capfit-aes256gcm::${sessionSecret}`).digest();
  }

  const adminTokenSecret = (process.env.ADMIN_TOKEN_SECRET || '').trim();
  if (adminTokenSecret.length >= 16) {
    return crypto.createHash('sha256').update(`capfit-aes256gcm::${adminTokenSecret}`).digest();
  }

  const legacySeed = `${process.env.ADMIN_PASSWORD || ''}::${FIREBASE_PROJECT_ID}::capfit-serverless-v1`;
  return crypto.createHash('sha256').update(`capfit-aes256gcm::${legacySeed}`).digest();
}

/**
 * Genera claves candidatas legacy para permitir migración dual-key sin romper
 * tokens MP ya cifrados en Firestore antes de activar MP_TOKEN_ENCRYPTION_KEY.
 */
function getLegacyDecryptionKeys32() {
  const candidates = [];
  const seen = new Set();

  const addSeed = (rawKey) => {
    const buf = crypto.createHash('sha256').update(`capfit-aes256gcm::${rawKey}`).digest();
    const hex = buf.toString('hex');
    if (!seen.has(hex)) {
      seen.add(hex);
      candidates.push(buf);
    }
  };

  // Clave legacy opcional explícita (permite rotación controlada de MP_TOKEN_ENCRYPTION_KEY)
  const previousKey = (process.env.MP_TOKEN_ENCRYPTION_KEY_LEGACY || '').trim();
  if (previousKey.length >= 16) {
    addSeed(previousKey);
  }

  // Fallback legacy de store-crypto.js anterior
  const sessionSecret = (process.env.SESSION_SECRET || '').trim();
  if (sessionSecret) addSeed(sessionSecret);
  const adminTokenSecret = (process.env.ADMIN_TOKEN_SECRET || '').trim();
  if (adminTokenSecret) addSeed(adminTokenSecret);

  const adminPass = process.env.ADMIN_PASSWORD || '';
  addSeed(`${adminPass}::${FIREBASE_PROJECT_ID}::capfit-serverless-v1`);
  addSeed(`::${FIREBASE_PROJECT_ID}::capfit-serverless-v1`);

  // Fallback legacy de auth-guard.js anterior (cuando derivaba desde getHmacSecret())
  const oldAuthGuardHmac = crypto
    .createHash('sha256')
    .update(`${adminPass}::::${FIREBASE_PROJECT_ID}::capfit-serverless-v1`)
    .digest('hex');
  addSeed(oldAuthGuardHmac);

  return candidates;
}

function decryptWithKey(parts, key32) {
  const iv = Buffer.from(parts[1], 'hex');
  const authTag = Buffer.from(parts[2], 'hex');
  const encrypted = Buffer.from(parts[3], 'hex');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key32, iv);
  decipher.setAuthTag(authTag);
  return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8');
}

function encryptStoreCredentials(data) {
  if (data === null || data === undefined) return null;
  const plainText = typeof data === 'string' ? data : JSON.stringify(data);
  const key = getMasterEncryptionKey32();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plainText, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `enc_v1:${iv.toString('hex')}:${authTag.toString('hex')}:${encrypted.toString('hex')}`;
}

/**
 * Descifra credenciales indicando si fue necesario usar una clave legacy (para disparar re-cifrado automático).
 */
function decryptStoreCredentialsDetailed(payload, parseJson = true) {
  if (!payload || typeof payload !== 'string' || !payload.startsWith('enc_v1:')) {
    return { data: null, usedLegacyKey: false };
  }
  const parts = payload.split(':');
  if (parts.length !== 4) {
    return { data: null, usedLegacyKey: false };
  }

  const parseResult = (raw) => {
    if (!parseJson) return raw;
    try {
      return JSON.parse(raw);
    } catch (_) {
      return raw;
    }
  };

  const primaryKey = getMasterEncryptionKey32();
  try {
    const raw = decryptWithKey(parts, primaryKey);
    return { data: parseResult(raw), usedLegacyKey: false };
  } catch (_) {
    // Intentar claves legacy para migración transparente sin downtime
    const primaryHex = primaryKey.toString('hex');
    const legacyKeys = getLegacyDecryptionKeys32();
    for (const legacyKey of legacyKeys) {
      if (legacyKey.toString('hex') === primaryHex) continue;
      try {
        const raw = decryptWithKey(parts, legacyKey);
        return { data: parseResult(raw), usedLegacyKey: true };
      } catch (_) {
        // Probar siguiente candidata
      }
    }
    console.warn('[StoreCrypto] No se pudieron descifrar credenciales con la clave primaria ni con claves legacy.');
    return { data: null, usedLegacyKey: false };
  }
}

function decryptStoreCredentials(payload, parseJson = true) {
  return decryptStoreCredentialsDetailed(payload, parseJson).data;
}

function hashStorePassword(password) {
  if (!password || typeof password !== 'string') return '';
  if (password.startsWith('scrypt_v1:')) return password;
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt_v1:${salt}:${derived}`;
}

function verifyStorePassword(plainPassword, storedSecret) {
  if (!plainPassword || !storedSecret || typeof plainPassword !== 'string' || typeof storedSecret !== 'string') {
    return false;
  }
  if (storedSecret.startsWith('scrypt_v1:')) {
    const parts = storedSecret.split(':');
    if (parts.length !== 3) return false;
    try {
      const derivedBuf = crypto.scryptSync(plainPassword, parts[1], 64);
      const expectedBuf = Buffer.from(parts[2], 'hex');
      if (derivedBuf.length !== expectedBuf.length) return false;
      return crypto.timingSafeEqual(derivedBuf, expectedBuf);
    } catch (_) {
      return false;
    }
  }
  const plainBuf = Buffer.from(plainPassword, 'utf8');
  const storedBuf = Buffer.from(storedSecret, 'utf8');
  if (plainBuf.length !== storedBuf.length) return false;
  return crypto.timingSafeEqual(plainBuf, storedBuf);
}

function getCryptoSecurityStatus() {
  return {
    hasDedicatedEncryptionKey: hasDedicatedEncryptionKey(),
    hasDedicatedSessionSecret: hasDedicatedSessionSecret(),
    isProduction: isProductionRuntime()
  };
}

module.exports = {
  isProductionRuntime,
  getSessionHmacSecret,
  getMasterEncryptionKey32,
  hasDedicatedEncryptionKey,
  hasDedicatedSessionSecret,
  getCryptoSecurityStatus,
  encryptStoreCredentials,
  decryptStoreCredentials,
  decryptStoreCredentialsDetailed,
  hashStorePassword,
  verifyStorePassword
};
