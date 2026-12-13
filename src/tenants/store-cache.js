/**
 * CAPFIT — Cachés en Memoria Multi-Tenant con TTL para Entornos Serverless
 */

const { defaultPrincipal } = require('./plans');

const CACHE_TTL_MS = 30 * 1000; // 30 segundos TTL para lecturas en entornos multi-instancia

const storesCache = new Map([['principal', { ...defaultPrincipal }]]);
const storeSecretsCache = new Map();
const cachedProducts = new Map();
const cachedOrders = new Map();
const storesLastSyncAt = new Map();
const productsLastSyncAt = new Map();
const ordersLastSyncAt = new Map();

module.exports = {
  CACHE_TTL_MS,
  storesCache,
  storeSecretsCache,
  cachedProducts,
  cachedOrders,
  storesLastSyncAt,
  productsLastSyncAt,
  ordersLastSyncAt
};
