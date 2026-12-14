/**
 * CAPFIT — Suscripciones: Catálogo de Planes (consumido desde /api/plans),
 * Cálculo ARS, Validación de Nivel y Estado Reactivo (SUB-01, SUB-04)
 */

(() => {
  'use strict';

  const TASA_CAMBIO_DEFAULT = 1800; // 1 USD = $1.800 ARS

  const NIVELES_JERARQUIA = {
    free: 0,
    starter: 1,
    growth: 2,
    pro: 3,
    enterprise: 4
  };

  // Respaldo alineado exactamente con src/tenants/plans.js (usado solo antes de cargar /api/plans)
  const CATALOGO_BASE_PLANES = [
    {
      id: 'free',
      name: 'FREE',
      price_monthly_usd: 0,
      price_monthly_ars: 0,
      generations_per_month: 20,
      badge: 'Prueba Inicial',
      badgeColor: '#64748b',
      tagline: 'Ideal para probar el probador virtual con IA en tu tienda sin costo alguno.',
      popular: false,
      features: [
        '20 generaciones de IA por mes',
        'Probador virtual estándar (con marca CapFit)',
        'Catálogo básico de productos',
        'Sin tarjeta de crédito requerida',
        'Activación inmediata'
      ]
    },
    {
      id: 'starter',
      name: 'STARTER',
      price_monthly_usd: 10,
      price_monthly_ars: 18000,
      generations_per_month: 150,
      badge: 'Emprendedores',
      badgeColor: '#0284c7',
      tagline: 'Para tiendas en crecimiento que buscan aumentar su tasa de conversión online.',
      popular: false,
      features: [
        '150 generaciones de IA por mes',
        'Probador virtual estándar (con marca CapFit)',
        'Catálogo completo y cobros directos con Mercado Pago',
        'Soporte estándar por correo electrónico',
        'Cancelación en 1 clic sin penalización'
      ]
    },
    {
      id: 'growth',
      name: 'GROWTH',
      price_monthly_usd: 20,
      price_monthly_ars: 36000,
      generations_per_month: 350,
      badge: 'MÁS POPULAR',
      badgeColor: '#10b981',
      tagline: 'Nuestra opción más elegida: calidad HD y branding propio sin marca de agua CapFit.',
      popular: true,
      features: [
        '350 generaciones de IA por mes (Calidad HD)',
        'Sin marca de agua CapFit (branding personalizado)',
        'Panel de métricas y conversiones',
        'Integración avanzada de catálogo',
        'Soporte prioritario'
      ]
    },
    {
      id: 'pro',
      name: 'PRO',
      price_monthly_usd: 50,
      price_monthly_ars: 90000,
      generations_per_month: 1000,
      badge: 'Marcas Líderes',
      badgeColor: '#8b5cf6',
      tagline: 'Alto volumen HD y herramientas avanzadas para marcas y tiendas consolidadas.',
      popular: false,
      features: [
        '1.000 generaciones de IA por mes (Calidad HD)',
        'Sin branding CapFit + marca de agua propia',
        'Analytics avanzado de engagement con IA',
        'Acceso a API y webhooks',
        'Soporte técnico preferencial'
      ]
    },
    {
      id: 'enterprise',
      name: 'ENTERPRISE',
      price_monthly_usd: 200,
      price_monthly_ars: 360000,
      generations_per_month: 4000,
      badge: 'Gran Escala',
      badgeColor: '#0f172a',
      tagline: 'Infraestructura dedicada, 4.000 generaciones HD/mes y acuerdos de nivel de servicio (SLA).',
      popular: false,
      features: [
        '4.000 generaciones de IA por mes (Calidad HD)',
        'Tarifa mayorista para cupos adicionales',
        'Account Manager dedicado para tu tienda',
        'Integraciones a medida y SLA 99.9%',
        'Soporte prioritario 24/7'
      ]
    }
  ];

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  // Estado reactivo compartido (se muta in-place para mantener la referencia estable)
  const estado = {
    cargando: false,
    error: null,
    storeId: 'principal',
    storeData: null,
    planActualId: 'free',
    estadoSuscripcion: 'active',
    subscriptionExpiresAt: null,
    gracePeriodEndsAt: null,
    pendingPlanId: null,
    subscriptionAccess: null,
    nivelActual: 0,
    cuota: {
      used: 0,
      limit: 20,
      remaining: 20,
      percentage: 0,
      period: ''
    },
    tasaCambioARS: TASA_CAMBIO_DEFAULT,
    planes: []
  };

  const subscriptores = [];

  function notificarSubscriptores() {
    subscriptores.forEach(fn => {
      try {
        fn({ ...estado });
      } catch (err) {
        console.error('[Suscripcion] Error en subscriptor:', err);
      }
    });
  }

  function calcularPrecioEnPesos(precioUSD, tasa = estado.tasaCambioARS || TASA_CAMBIO_DEFAULT) {
    if (!precioUSD || precioUSD <= 0) return 0;
    return Math.round(Number(precioUSD) * Number(tasa));
  }

  function formatearMonedaARS(monto) {
    const num = Number(monto || 0);
    if (num === 0) return '$0';
    return '$' + num.toLocaleString('es-AR');
  }

  function normalizePlanItem(plan, tasa = estado.tasaCambioARS || TASA_CAMBIO_DEFAULT) {
    const id = String(plan.id || 'free').toLowerCase();
    const fallback = CATALOGO_BASE_PLANES.find(p => p.id === id) || CATALOGO_BASE_PLANES[0];
    const usd = plan.price_monthly_usd !== undefined ? Number(plan.price_monthly_usd) : Number(fallback.price_monthly_usd || 0);
    const precioARS = plan.price_monthly_ars !== undefined
      ? Number(plan.price_monthly_ars)
      : calcularPrecioEnPesos(usd, tasa);
    const generations = Number(plan.generations_per_month || plan.aiMonthlyLimit || plan.limit || fallback.generations_per_month || 20);

    return {
      ...fallback,
      ...plan,
      id,
      name: String(plan.name || fallback.name).toUpperCase(),
      price_monthly_usd: usd,
      price_monthly_ars: precioARS,
      price_formatted_ars: precioARS === 0 ? 'Gratis' : formatearMonedaARS(precioARS),
      price_formatted_usd: `US$ ${usd}`,
      generations_per_month: generations,
      aiMonthlyLimit: generations,
      exchange_rate: Number(plan.exchange_rate || tasa),
      tierLevel: plan.tierLevel !== undefined ? Number(plan.tierLevel) : (NIVELES_JERARQUIA[id] ?? 0),
      features: Array.isArray(plan.features) && plan.features.length > 0 ? plan.features : fallback.features
    };
  }

  function calcularPlanesEnPesos(tasa = estado.tasaCambioARS || TASA_CAMBIO_DEFAULT, sourceList = null) {
    const base = Array.isArray(sourceList) && sourceList.length > 0 ? sourceList : CATALOGO_BASE_PLANES;
    return base.map(plan => normalizePlanItem(plan, tasa));
  }

  function obtenerPlanesCalculados() {
    if (!estado.planes || estado.planes.length === 0) {
      estado.planes = calcularPlanesEnPesos(estado.tasaCambioARS);
    }
    return estado.planes;
  }

  function obtenerNivelUsuario(planId) {
    const cleanId = String(planId || 'free').toLowerCase();
    return NIVELES_JERARQUIA[cleanId] ?? 0;
  }

  function validarNivelUsuario(targetPlanId) {
    const currentId = String(estado.planActualId || 'free').toLowerCase();
    const targetId = String(targetPlanId || 'free').toLowerCase();

    const currentLevel = obtenerNivelUsuario(currentId);
    const targetLevel = obtenerNivelUsuario(targetId);

    const isCurrent = currentId === targetId;
    const isUpgrade = targetLevel > currentLevel;
    const isDowngrade = targetLevel < currentLevel;

    let badgeStatus = '';
    let buttonLabel = '';
    let actionType = '';

    if (isCurrent) {
      badgeStatus = 'Tu Plan Actual';
      buttonLabel = '✓ Plan Actual Activo';
      actionType = 'current';
    } else if (isUpgrade) {
      badgeStatus = 'Mejorar Plan';
      buttonLabel = 'Mejorar a este Plan →';
      actionType = 'upgrade';
    } else {
      badgeStatus = 'Cambiar Plan';
      buttonLabel = 'Cambiar a este Plan';
      actionType = 'downgrade';
    }

    return {
      currentPlanId: currentId,
      targetPlanId: targetId,
      currentLevel,
      targetLevel,
      isCurrent,
      isUpgrade,
      isDowngrade,
      canUpgrade: isUpgrade,
      badgeStatus,
      buttonLabel,
      actionType
    };
  }

  function esPlanActivo(planId) {
    return String(planId || '').toLowerCase() === String(estado.planActualId || 'free').toLowerCase();
  }

  function puedeMejorarPlan(targetPlanId) {
    return obtenerNivelUsuario(targetPlanId) > obtenerNivelUsuario(estado.planActualId);
  }

  function obtenerEstadoCuota() {
    const used = Number(estado.cuota.used || 0);
    const limit = Number(estado.cuota.limit || 20);
    const remaining = Math.max(0, limit - used);
    const pct = Math.min(100, Math.round((used / Math.max(1, limit)) * 100));

    let status = 'ok';
    if (pct >= 100) status = 'danger';
    else if (pct >= 80) status = 'warning';

    return {
      used,
      limit,
      remaining,
      percentage: pct,
      status,
      isExhausted: used >= limit
    };
  }

  function getActiveStoreId() {
    const candidates = [
      (window.AdminPanel && typeof window.AdminPanel.getCurrentStoreId === 'function') ? window.AdminPanel.getCurrentStoreId() : null,
      sessionStorage.getItem('capfit_admin_store_id'),
      sessionStorage.getItem('capfit_store_id'),
      localStorage.getItem('capfit_active_store_id'),
      (window.Store && typeof Store.getCurrentStoreId === 'function') ? Store.getCurrentStoreId() : null
    ];
    for (const c of candidates) {
      if (c && typeof c === 'string') {
        const clean = c.trim();
        if (clean && !clean.startsWith('ais-') && clean !== 'admin_portal' && clean !== 'admin' && clean !== 'account') {
          return clean;
        }
      }
    }
    return 'principal';
  }

  function getSubscriptionAuthHeaders(extra = {}) {
    const headers = { ...extra };
    const t1 = sessionStorage.getItem('capfit_admin_auth_token');
    const t2 = sessionStorage.getItem('capfit_session');
    let token = null;
    if (t1 && t1.startsWith('capfit_sess.')) token = t1;
    else if (t2 && t2.startsWith('capfit_sess.')) token = t2;
    else if (t1 && t1.includes('.')) token = t1;
    else if (t2 && t2.includes('.')) token = t2;

    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }
    return headers;
  }

  function obtenerEstado() {
    return { ...estado };
  }

  function actualizarEstado(parcial) {
    Object.assign(estado, parcial);
    if (parcial.tasaCambioARS) {
      estado.planes = calcularPlanesEnPesos(estado.tasaCambioARS, estado.planes);
    }
    if (parcial.planActualId) {
      estado.nivelActual = obtenerNivelUsuario(estado.planActualId);
    }
    notificarSubscriptores();
  }

  function suscribir(callback) {
    if (typeof callback === 'function') {
      subscriptores.push(callback);
      return () => {
        const index = subscriptores.indexOf(callback);
        if (index > -1) subscriptores.splice(index, 1);
      };
    }
    return () => {};
  }

  async function cargarEstadoSuscripcion() {
    estado.cargando = true;
    estado.error = null;

    const storeId = getActiveStoreId();
    estado.storeId = storeId;
    if (!estado.planes || estado.planes.length === 0) {
      estado.planes = calcularPlanesEnPesos(estado.tasaCambioARS);
    }

    try {
      const res = await fetch(`/api/plans?store=${encodeURIComponent(storeId)}`, {
        headers: getSubscriptionAuthHeaders()
      });
      if (res.ok) {
        const data = await res.json();

        // SUB-01: Consumir siempre el catálogo oficial devuelto por el backend (/api/plans)
        if (Array.isArray(data.plans) && data.plans.length > 0) {
          estado.planes = calcularPlanesEnPesos(estado.tasaCambioARS, data.plans);
        }

        const returnedId = String(data.storeId || '').toLowerCase();
        if (storeId !== 'principal' && returnedId === 'principal') {
          const fallbackName = (window.AdminPanel && typeof window.AdminPanel.getCurrentStoreName === 'function' && window.AdminPanel.getCurrentStoreName()) || storeId;
          estado.storeData = { ...data, storeId, storeName: fallbackName };
          estado.planActualId = 'free';
          estado.estadoSuscripcion = 'active';
          estado.subscriptionExpiresAt = null;
          estado.gracePeriodEndsAt = null;
          estado.pendingPlanId = null;
          estado.subscriptionAccess = null;
          estado.nivelActual = 0;
          estado.cuota = {
            used: 0,
            limit: 20,
            remaining: 20,
            percentage: 0,
            period: new Date().toISOString().slice(0, 7)
          };
        } else {
          estado.storeData = data;
          const currentPlan = (data.currentPlanId || (data.quota && data.quota.planId) || (data.quota && data.quota.plan) || 'free').toLowerCase();
          estado.planActualId = currentPlan;
          estado.estadoSuscripcion = data.subscriptionStatus || 'active';
          estado.subscriptionExpiresAt = data.subscriptionExpiresAt || null;
          estado.gracePeriodEndsAt = data.gracePeriodEndsAt || null;
          estado.pendingPlanId = data.pendingPlanId || null;
          estado.subscriptionAccess = data.subscriptionAccess || null;
          estado.nivelActual = obtenerNivelUsuario(currentPlan);

          if (data.quota) {
            const used = Number(data.quota.used || 0);
            const limit = Number(data.quota.limit || 20);
            estado.cuota = {
              used,
              limit,
              remaining: Math.max(0, limit - used),
              percentage: Math.min(100, Math.round((used / Math.max(1, limit)) * 100)),
              period: data.quota.period || ''
            };
          }
        }
      }
    } catch (err) {
      console.warn('[Suscripcion] Nota al consultar estado del plan:', err.message);
      estado.error = err.message;
    } finally {
      estado.cargando = false;
      notificarSubscriptores();
    }

    return obtenerEstado();
  }

  window._CapfitSuscripcion = {
    estado,
    escapeHtml,
    calcularPrecioEnPesos,
    formatearMonedaARS,
    calcularPlanesEnPesos,
    obtenerPlanesCalculados,
    obtenerNivelUsuario,
    validarNivelUsuario,
    esPlanActivo,
    puedeMejorarPlan,
    obtenerEstadoCuota,
    getActiveStoreId,
    getSubscriptionAuthHeaders,
    obtenerEstado,
    actualizarEstado,
    suscribir,
    cargarEstadoSuscripcion
  };
})();
