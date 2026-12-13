/**
 * CAPFIT — Configuración de Planes SaaS, Subdominios Reservados y Helpers de Sanitización
 */

// Planes oficiales actualizados (Octubre 2026) con enrutamiento de modelo ($0.020 vs $0.024)
const PLAN_CONFIG = {
  Free: {
    id: 'free',
    name: 'FREE',
    priceUsd: 0,
    price_monthly_usd: 0,
    price_monthly_ars: 0,
    aiMonthlyLimit: 20,
    generations_per_month: 20,
    limit: 20,
    modelTier: 'standard',
    primaryModel: 'openai/gpt-image-2/edit',
    fallbackModel: 'openai/gpt-image-2/edit',
    unitCostUsd: 0.020,
    showCapfitBranding: true,
    features: [
      'Sin branding CapFit',
      'Catálogo básico',
      'Prueba inicial',
      'Conversión a plan pagado'
    ]
  },
  Starter: {
    id: 'starter',
    name: 'STARTER',
    priceUsd: 10,
    price_monthly_usd: 10,
    price_monthly_ars: 18000,
    aiMonthlyLimit: 150,
    generations_per_month: 150,
    limit: 150,
    modelTier: 'standard',
    primaryModel: 'openai/gpt-image-2/edit',
    fallbackModel: 'openai/gpt-image-2/edit',
    unitCostUsd: 0.020,
    showCapfitBranding: true,
    features: [
      'Sin branding CapFit',
      'Catálogo básico',
      'Email support',
      'Acceso API básico'
    ]
  },
  Growth: {
    id: 'growth',
    name: 'GROWTH',
    priceUsd: 20,
    price_monthly_usd: 20,
    price_monthly_ars: 36000,
    aiMonthlyLimit: 350,
    generations_per_month: 350,
    limit: 350,
    popular: true,
    modelTier: 'hd',
    primaryModel: 'openai/gpt-image-2.5/sunburst/edit',
    fallbackModel: 'openai/gpt-image-2/edit',
    unitCostUsd: 0.024,
    showCapfitBranding: false,
    features: [
      'Con branding personalizado',
      'Analytics básico',
      'Integración TiendaNube',
      'Dashboard',
      'Soporte prioritario'
    ]
  },
  Pro: {
    id: 'pro',
    name: 'PRO',
    priceUsd: 50,
    price_monthly_usd: 50,
    price_monthly_ars: 90000,
    aiMonthlyLimit: 1000,
    generations_per_month: 1000,
    limit: 1000,
    modelTier: 'hd',
    primaryModel: 'openai/gpt-image-2.5/sunburst/edit',
    fallbackModel: 'openai/gpt-image-2/edit',
    unitCostUsd: 0.024,
    showCapfitBranding: false,
    features: [
      'Branding + watermark custom',
      'Analytics avanzado',
      'API access + webhooks',
      'Soporte prioritario',
      'Integración avanzada',
      'Custom dashboard'
    ]
  },
  Enterprise: {
    id: 'enterprise',
    name: 'ENTERPRISE',
    priceUsd: 200,
    price_monthly_usd: 200,
    price_monthly_ars: 360000,
    aiMonthlyLimit: 4000,
    generations_per_month: 4000,
    limit: 4000,
    modelTier: 'hd',
    primaryModel: 'openai/gpt-image-2.5/sunburst/edit',
    fallbackModel: 'openai/gpt-image-2/edit',
    unitCostUsd: 0.024,
    showCapfitBranding: false,
    features: [
      'Generaciones ilimitadas',
      'Account manager dedicado',
      'Integraciones custom',
      'SLA garantizado 99.9%',
      'Soporte 24/7',
      'Priority queue',
      'Custom features'
    ]
  }
};

const RESERVED_SUBDOMAINS = [
  'www',
  'capfit',
  'account',
  'app',
  'shop',
  'shpo',
  'blog',
  'api',
  'admin',
  'portal',
  'dashboard',
  'auth',
  'mail',
  'status',
  'principal',
  'root',
  'static',
  'assets'
];

function getCurrentAiPeriod() {
  const now = new Date();
  const year = now.getUTCFullYear();
  const month = String(now.getUTCMonth() + 1).padStart(2, '0');
  return `${year}-${month}`;
}

const getCurrentPeriod = getCurrentAiPeriod;

function getPlanDetails(planId) {
  if (!planId) return PLAN_CONFIG.Starter;
  const raw = String(planId).trim();
  if (PLAN_CONFIG[raw]) return PLAN_CONFIG[raw];

  const lower = raw.toLowerCase();
  const match = Object.values(PLAN_CONFIG).find(
    p => p.id === lower || p.name.toLowerCase() === lower
  );
  return match || PLAN_CONFIG.Starter;
}

const getPlanConfig = getPlanDetails;

function getPlansCatalog() {
  return Object.values(PLAN_CONFIG);
}

function getPlanLimit(planId) {
  const plan = getPlanDetails(planId);
  return plan ? plan.aiMonthlyLimit : 150;
}

/**
 * Sanitiza un objeto de tienda garantizando que NUNCA exponga adminUsername ni adminPassword
 */
function sanitizePublicStore(storeData) {
  if (!storeData) return null;
  const { adminUsername, adminPassword, password, username, secret, ...publicFields } = storeData;
  return publicFields;
}

// Tienda principal predeterminada
const defaultPrincipal = {
  id: 'principal',
  subdomain: 'principal',
  fullDomain: 'capfit.store',
  name: 'CAPFIT',
  tagline: 'Probador Virtual IA de Gorras y Anteojos',
  about: 'Plataforma oficial multi-tienda de CapFit.',
  plan: 'Enterprise',
  aiMonthlyLimit: PLAN_CONFIG.Enterprise.aiMonthlyLimit,
  aiGenerationsUsed: 0,
  aiPeriod: getCurrentAiPeriod(),
  brandColor: '#111111',
  active: true,
  createdAt: new Date().toISOString()
};

module.exports = {
  PLAN_CONFIG,
  RESERVED_SUBDOMAINS,
  defaultPrincipal,
  getCurrentAiPeriod,
  getCurrentPeriod,
  getPlanDetails,
  getPlanConfig,
  getPlansCatalog,
  getPlanLimit,
  sanitizePublicStore
};
