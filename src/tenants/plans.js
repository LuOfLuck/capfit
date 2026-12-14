/**
 * CAPFIT — Configuración Oficial de Planes SaaS (Fuente Única de Verdad Backend + Frontend),
 * Subdominios Reservados y Helpers de Sanitización (SUB-01).
 *
 * Cuotas oficiales acordadas:
 *   FREE: 20 | STARTER: 150 | GROWTH: 350 | PRO: 1.000 | ENTERPRISE: 4.000
 * Conversión fija: 1 USD = $1.800 ARS
 */

const EXCHANGE_RATE_ARS = 1800;

const PLAN_CONFIG = {
  Free: {
    id: 'free',
    name: 'FREE',
    tierLevel: 0,
    priceUsd: 0,
    price_monthly_usd: 0,
    price_monthly_ars: 0,
    price_formatted_ars: 'Gratis',
    price_formatted_usd: 'US$ 0',
    aiMonthlyLimit: 20,
    generations_per_month: 20,
    limit: 20,
    popular: false,
    badge: 'Prueba Inicial',
    badgeColor: '#64748b',
    tagline: 'Ideal para probar el probador virtual con IA en tu tienda sin costo alguno.',
    modelTier: 'standard',
    primaryModel: 'openai/gpt-image-2/edit',
    fallbackModel: 'openai/gpt-image-2/edit',
    unitCostUsd: 0.020,
    showCapfitBranding: true,
    features: [
      '20 generaciones de IA por mes',
      'Probador virtual estándar (con marca CapFit)',
      'Catálogo básico de productos',
      'Sin tarjeta de crédito requerida',
      'Activación inmediata'
    ]
  },
  Starter: {
    id: 'starter',
    name: 'STARTER',
    tierLevel: 1,
    priceUsd: 10,
    price_monthly_usd: 10,
    price_monthly_ars: 10 * EXCHANGE_RATE_ARS,
    price_formatted_ars: '$18.000',
    price_formatted_usd: 'US$ 10',
    aiMonthlyLimit: 150,
    generations_per_month: 150,
    limit: 150,
    popular: false,
    badge: 'Emprendedores',
    badgeColor: '#0284c7',
    tagline: 'Para tiendas en crecimiento que buscan aumentar su tasa de conversión online.',
    modelTier: 'standard',
    primaryModel: 'openai/gpt-image-2/edit',
    fallbackModel: 'openai/gpt-image-2/edit',
    unitCostUsd: 0.020,
    showCapfitBranding: true,
    features: [
      '150 generaciones de IA por mes',
      'Probador virtual estándar (con marca CapFit)',
      'Catálogo completo y cobros directos con Mercado Pago',
      'Soporte estándar por correo electrónico',
      'Cancelación en 1 clic sin penalización'
    ]
  },
  Growth: {
    id: 'growth',
    name: 'GROWTH',
    tierLevel: 2,
    priceUsd: 20,
    price_monthly_usd: 20,
    price_monthly_ars: 20 * EXCHANGE_RATE_ARS,
    price_formatted_ars: '$36.000',
    price_formatted_usd: 'US$ 20',
    aiMonthlyLimit: 350,
    generations_per_month: 350,
    limit: 350,
    popular: true,
    badge: 'MÁS POPULAR',
    badgeColor: '#10b981',
    tagline: 'Nuestra opción más elegida: calidad HD y branding propio sin marca de agua CapFit.',
    modelTier: 'hd',
    primaryModel: 'openai/gpt-image-2.5/sunburst/edit',
    fallbackModel: 'openai/gpt-image-2/edit',
    unitCostUsd: 0.024,
    showCapfitBranding: false,
    features: [
      '350 generaciones de IA por mes (Calidad HD)',
      'Sin marca de agua CapFit (branding personalizado)',
      'Panel de métricas y conversiones',
      'Integración avanzada de catálogo',
      'Soporte prioritario'
    ]
  },
  Pro: {
    id: 'pro',
    name: 'PRO',
    tierLevel: 3,
    priceUsd: 50,
    price_monthly_usd: 50,
    price_monthly_ars: 50 * EXCHANGE_RATE_ARS,
    price_formatted_ars: '$90.000',
    price_formatted_usd: 'US$ 50',
    aiMonthlyLimit: 1000,
    generations_per_month: 1000,
    limit: 1000,
    popular: false,
    badge: 'Marcas Líderes',
    badgeColor: '#8b5cf6',
    tagline: 'Alto volumen HD y herramientas avanzadas para marcas y tiendas consolidadas.',
    modelTier: 'hd',
    primaryModel: 'openai/gpt-image-2.5/sunburst/edit',
    fallbackModel: 'openai/gpt-image-2/edit',
    unitCostUsd: 0.024,
    showCapfitBranding: false,
    features: [
      '1.000 generaciones de IA por mes (Calidad HD)',
      'Sin branding CapFit + marca de agua propia',
      'Analytics avanzado de engagement con IA',
      'Acceso a API y webhooks',
      'Soporte técnico preferencial'
    ]
  },
  Enterprise: {
    id: 'enterprise',
    name: 'ENTERPRISE',
    tierLevel: 4,
    priceUsd: 200,
    price_monthly_usd: 200,
    price_monthly_ars: 200 * EXCHANGE_RATE_ARS,
    price_formatted_ars: '$360.000',
    price_formatted_usd: 'US$ 200',
    aiMonthlyLimit: 4000,
    generations_per_month: 4000,
    limit: 4000,
    popular: false,
    badge: 'Gran Escala',
    badgeColor: '#0f172a',
    tagline: 'Infraestructura dedicada, 4.000 generaciones HD/mes y acuerdos de nivel de servicio (SLA).',
    modelTier: 'hd',
    primaryModel: 'openai/gpt-image-2.5/sunburst/edit',
    fallbackModel: 'openai/gpt-image-2/edit',
    unitCostUsd: 0.024,
    showCapfitBranding: false,
    features: [
      '4.000 generaciones de IA por mes (Calidad HD)',
      'Tarifa mayorista para cupos adicionales',
      'Account Manager dedicado para tu tienda',
      'Integraciones a medida y SLA 99.9%',
      'Soporte prioritario 24/7'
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

/**
 * Busca un plan de forma estricta; devuelve `null` si el ID/nombre no existe en PLAN_CONFIG (SUB-01).
 */
function getPlanDetailsStrict(planId) {
  if (!planId || typeof planId !== 'string') return null;
  const raw = planId.trim();
  if (!raw) return null;
  if (PLAN_CONFIG[raw]) return PLAN_CONFIG[raw];

  const lower = raw.toLowerCase();
  const match = Object.values(PLAN_CONFIG).find(
    p => p.id === lower || p.name.toLowerCase() === lower
  );
  return match || null;
}

/**
 * Busca un plan con fallback seguro a Starter para operaciones de visualización/cuota.
 */
function getPlanDetails(planId) {
  return getPlanDetailsStrict(planId ? String(planId) : '') || PLAN_CONFIG.Starter;
}

const getPlanConfig = getPlanDetails;

function getPlansCatalog() {
  return Object.values(PLAN_CONFIG).map(plan => ({
    ...plan,
    exchange_rate: EXCHANGE_RATE_ARS
  }));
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
  planId: 'enterprise',
  aiMonthlyLimit: PLAN_CONFIG.Enterprise.aiMonthlyLimit,
  aiGenerationsUsed: 0,
  aiPeriod: getCurrentAiPeriod(),
  brandColor: '#111111',
  active: true,
  subscriptionStatus: 'active',
  createdAt: new Date().toISOString()
};

module.exports = {
  EXCHANGE_RATE_ARS,
  PLAN_CONFIG,
  RESERVED_SUBDOMAINS,
  defaultPrincipal,
  getCurrentAiPeriod,
  getCurrentPeriod,
  getPlanDetailsStrict,
  getPlanDetails,
  getPlanConfig,
  getPlansCatalog,
  getPlanLimit,
  sanitizePublicStore
};
