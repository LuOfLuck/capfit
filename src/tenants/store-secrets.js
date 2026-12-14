/**
 * CAPFIT — Verificación y Persistencia Cifrada de Secretos por Tienda (`store_secrets/{storeId}`)
 * Opera a través de FirebaseDb (Admin SDK primario) y soporta re-cifrado automático dual-key.
 */

const FirebaseDb = require('../firebase-db');
const { storeSecretsCache } = require('./store-cache');
const {
  hasDedicatedEncryptionKey,
  encryptStoreCredentials,
  decryptStoreCredentialsDetailed,
  hashStorePassword,
  verifyStorePassword
} = require('./store-crypto');

/**
 * Verificación segura de credenciales contra store_secrets (con soporte para scrypt_v1 y migración automática)
 */
async function verifyStoreCredentials(storeId, username, password) {
  if (!storeId || !password) return { valid: false, reason: 'Credenciales incompletas' };

  const masterPassword = (process.env.ADMIN_PASSWORD || '').trim();
  if (masterPassword && password === masterPassword && (!username || username === 'admin' || username === 'superadmin' || username === (process.env.SUPERADMIN_EMAIL || 'lucasg33322@gmail.com'))) {
    return { valid: true, role: 'superadmin', storeId: '*' };
  }

  // Verificar primero en caché privada de servidor (para tiendas creadas en la sesión actual)
  const memSecret = storeSecretsCache.get(storeId);
  if (memSecret && memSecret.adminPassword) {
    const userOk = !username || !memSecret.adminUsername || memSecret.adminUsername.toLowerCase() === username.toLowerCase() || storeId.toLowerCase() === username.toLowerCase();
    if (userOk && verifyStorePassword(password, memSecret.adminPassword)) {
      return { valid: true, role: 'tenant_admin', storeId };
    }
  }

  // Verificar variable de entorno por tienda opcional: STORE_PASSWORD_<STOREID>
  const envStorePass = process.env[`STORE_PASSWORD_${String(storeId).toUpperCase().replace(/[^A-Z0-9]/g, '_')}`];
  if (envStorePass && envStorePass.trim() && verifyStorePassword(password, envStorePass.trim())) {
    return { valid: true, role: 'tenant_admin', storeId };
  }

  try {
    const secret = await FirebaseDb.getStoreSecret(storeId);
    if (!secret) {
      return { valid: false, reason: 'No existen credenciales configuradas para esta tienda' };
    }

    const usernameMatches = !username || !secret.adminUsername || secret.adminUsername.toLowerCase() === username.toLowerCase();
    const passwordMatches = Boolean(secret.adminPassword && verifyStorePassword(password, secret.adminPassword));

    if (usernameMatches && passwordMatches) {
      const hashed = hashStorePassword(password);
      storeSecretsCache.set(storeId, { ...secret, storeId, adminPassword: hashed });
      if (!String(secret.adminPassword).startsWith('scrypt_v1:')) {
        FirebaseDb.saveStoreSecret(storeId, {
          adminPassword: hashed
        }).catch(() => {});
      }
      return { valid: true, role: 'tenant_admin', storeId };
    }
  } catch (err) {
    return { valid: false, reason: `Error al verificar credenciales: ${err.message}` };
  }

  return { valid: false, reason: 'Usuario o contraseña incorrectos' };
}

/**
 * Gestión cifrada (AES-256-GCM) de credenciales de pasarela de pago por tienda en store_secrets/{storeId}.
 * Consulta siempre Firestore como fuente de verdad para consistencia entre instancias Serverless.
 * Si el secreto estaba cifrado con una clave legacy y ya existe MP_TOKEN_ENCRYPTION_KEY,
 * re-cifra y migra el documento en Firestore automáticamente sin downtime (SEC-04).
 */
async function getStorePaymentCredentials(storeId) {
  if (!storeId) return null;
  const cleanId = String(storeId).trim();

  let secretDoc = null;
  if (FirebaseDb && typeof FirebaseDb.getStoreSecret === 'function') {
    secretDoc = await FirebaseDb.getStoreSecret(cleanId);
  }
  if (!secretDoc && storeSecretsCache.has(cleanId)) {
    secretDoc = storeSecretsCache.get(cleanId);
  }
  if (!secretDoc || !secretDoc.mpEncryptedCredentials) {
    return null;
  }

  storeSecretsCache.set(cleanId, { ...(storeSecretsCache.get(cleanId) || {}), ...secretDoc });
  const { data, usedLegacyKey } = decryptStoreCredentialsDetailed(secretDoc.mpEncryptedCredentials, true);

  if (data && usedLegacyKey && hasDedicatedEncryptionKey()) {
    try {
      const reEncrypted = encryptStoreCredentials(data);
      const migratedAt = new Date().toISOString();
      storeSecretsCache.set(cleanId, {
        ...(storeSecretsCache.get(cleanId) || {}),
        mpEncryptedCredentials: reEncrypted,
        mpUpdatedAt: migratedAt
      });
      await FirebaseDb.saveStoreSecret(cleanId, {
        mpEncryptedCredentials: reEncrypted,
        mpUpdatedAt: migratedAt,
        mpKeyMigratedAt: migratedAt
      });
      console.log(`🔐 [StoreSecrets] Credenciales MP de "${cleanId}" migradas automáticamente a MP_TOKEN_ENCRYPTION_KEY.`);
    } catch (err) {
      console.warn(`[StoreSecrets] No se pudo completar re-cifrado automático para "${cleanId}":`, err.message);
    }
  }

  return data;
}

async function saveStorePaymentCredentials(storeId, credentialsObj) {
  if (!storeId || !credentialsObj) {
    throw new Error('storeId y credentialsObj son requeridos');
  }
  const cleanId = String(storeId).trim();
  const encrypted = encryptStoreCredentials(credentialsObj);

  const existingSecret = storeSecretsCache.get(cleanId) || {};
  const updatedSecret = {
    ...existingSecret,
    storeId: cleanId,
    mpEncryptedCredentials: encrypted,
    mpUpdatedAt: new Date().toISOString()
  };
  storeSecretsCache.set(cleanId, updatedSecret);

  if (FirebaseDb && typeof FirebaseDb.saveStoreSecret === 'function') {
    await FirebaseDb.saveStoreSecret(cleanId, {
      mpEncryptedCredentials: encrypted,
      mpUpdatedAt: updatedSecret.mpUpdatedAt
    });
  }

  return true;
}

async function clearStorePaymentCredentials(storeId) {
  if (!storeId) return false;
  const cleanId = String(storeId).trim();
  const existingSecret = storeSecretsCache.get(cleanId) || {};
  delete existingSecret.mpEncryptedCredentials;
  storeSecretsCache.set(cleanId, existingSecret);

  if (FirebaseDb && typeof FirebaseDb.saveStoreSecret === 'function') {
    await FirebaseDb.saveStoreSecret(cleanId, {
      mpEncryptedCredentials: null,
      mpUpdatedAt: new Date().toISOString()
    });
  }
  return true;
}

module.exports = {
  verifyStoreCredentials,
  getStorePaymentCredentials,
  saveStorePaymentCredentials,
  clearStorePaymentCredentials
};
