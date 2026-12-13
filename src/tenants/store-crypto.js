/**
 * CAPFIT — Criptografía de Credenciales de Tienda (AES-256-GCM y scrypt)
 */

const crypto = require('crypto');

function getMasterEncryptionKey32() {
  const seed = (process.env.MP_TOKEN_ENCRYPTION_KEY || '').trim() ||
    (process.env.SESSION_SECRET || '').trim() ||
    (process.env.ADMIN_TOKEN_SECRET || '').trim() ||
    `${process.env.ADMIN_PASSWORD || ''}::capfit-6689b::capfit-serverless-v1`;
  return crypto.createHash('sha256').update(`capfit-aes256gcm::${seed}`).digest();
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

function decryptStoreCredentials(payload) {
  if (!payload || typeof payload !== 'string' || !payload.startsWith('enc_v1:')) return null;
  const parts = payload.split(':');
  if (parts.length !== 4) return null;
  try {
    const key = getMasterEncryptionKey32();
    const iv = Buffer.from(parts[1], 'hex');
    const authTag = Buffer.from(parts[2], 'hex');
    const encrypted = Buffer.from(parts[3], 'hex');
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(authTag);
    const decrypted = Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8');
    return JSON.parse(decrypted);
  } catch (err) {
    console.warn('[StoreManager] Error descifrando credenciales de tienda:', err.message);
    return null;
  }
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

module.exports = {
  getMasterEncryptionKey32,
  encryptStoreCredentials,
  decryptStoreCredentials,
  hashStorePassword,
  verifyStorePassword
};
