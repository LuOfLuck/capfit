/**
 * CAPFIT — Suscripciones: Catálogo de Planes, Cálculo ARS, Validación de Nivel y Estado Reactivo
 */

(() => {
  'use strict';

  const TASA_CAMBIO_DEFAULT = 1800; // 1 USD = $1.800 ARS redondeado

  const NIVELES_JERARQUIA = {
    free: 0,
    starter: 1,
    growth: 2,
    pro: 3,
    enterprise: 4
  };

  const CATALOGO_BASE_PLANES = [
    {
      id: 'free',
      name: 'FREE',
      price_monthly_usd: 0,
      generations_per_month: 20,
      badge: 'Prueba Inicial',
      badgeColor: '#64748b',
      tagline: 'Ideal para probar el probador virtual con IA en tu tienda sin costo alguno.',
      popular: false,
      features: [
        '20 generaciones de IA por mes',
        'Probador virtual de gorras y accesorios',
        'Sin tarjeta de crédito requerida',
        'Catálogo de productos activo',
        'Activación inmediata'
      ]
    },
    {
      id: 'starter',
      name: 'STARTER',
      price_monthly_usd: 10,
      generations_per_month: 150,
      badge: 'Emprendedores',
      badgeColor: '#0284c7',
      tagline: 'Para tiendas en crecimiento que buscan aumentar su tasa de conversión online.',
      popular: false,
      features: [
        '150 generaciones de IA por mes',
        'Probador virtual interactivo HD',
        'Sin marca de agua CapFit en fotos',
        'Soporte estándar por correo y WhatsApp',
        'Cancelación con 1 clic en Mercado Pago'
      ]
    },
    {
      id: 'growth',
      name: 'GROWTH',
      price_monthly_usd: 20,
      generations_per_month: 400,
      badge: 'MÁS POPULAR',
      badgeColor: '#10b981',
      tagline: 'Nuestra opción más elegida: potencia tu marca con branding propio e integraciones.',
      popular: true,
      features: [
        '400 generaciones de IA por mes',
        'Personalización de colores y marca',
        'Panel de métricas y conversiones',
        'Integración con catálogo TiendaNube',
        'Soporte prioritario por WhatsApp'
      ]
    },
    {
      id: 'pro',
      name: 'PRO',
      price_monthly_usd: 50,
      generations_per_month: 1500,
      badge: 'Marcas Líderes',
      badgeColor: '#8b5cf6',
      tagline: 'Alto volumen y herramientas avanzadas para marcas y tiendas consolidadas.',
      popular: false,
      features: [
        '1.500 generaciones de IA por mes',
        'Marca de agua personalizada de tu marca',
        'Analytics avanzado de engagement con IA',
        'Acceso a API de probador y webhooks',
        'Soporte técnico preferencial 24/7'
      ]
    },
    {
      id: 'enterprise',
      name: 'ENTERPRISE',
      price_monthly_usd: 200,
      generations_per_month: 6000,
      badge: 'Gran Escala',
      badgeColor: '#0f172a',
      tagline: 'Infraestructura dedicada, máxima prioridad y acuerdos de nivel de servicio (SLA).',
      popular: false,
      features: [
        '6.000 generaciones de IA por mes',
        'Generaciones adicionales a tarifa mayorista',
        'Account Manager asignado para tu tienda',
        'Integraciones a medida y soporte de ingeniería',
        'SLA 99.9% de disponibilidad garantizada'
      ]
    }
  ];

  // Estado reactivo compartido (se muta in-place para mantener la referencia estable)
  const estado = {
    cargando: false,
    error: null,
    storeId: 'principal',
    storeData: null,
    planActualId: 'free',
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

  // ── Cálculo de planes en ARS ──
  function calcularPrecioEnPesos(precioUSD, tasa = estado.tasaCambioARS || TASA_CAMBIO_DEFAULT) {
    if (!precioUSD || precioUSD <= 0) return 0;
    return Math.round(Number(precioUSD) * Number(tasa));
  }

  function formatearMonedaARS(monto) {
    const num = Number(monto || 0);
    if (num === 0) return '$0';
    return '$' + num.toLocaleString('es-AR');
  }

  function calcularPlanesEnPesos(tasa = estado.tasaCambioARS || TASA_CAMBIO_DEFAULT) {
    return CATALOGO_BASE_PLANES.map(plan => {
      const precioARS = calcularPrecioEnPesos(plan.price_monthly_usd, tasa);
      return {
        ...plan,
        price_monthly_ars: precioARS,
        price_formatted_ars: precioARS === 0 ? 'Gratis' : formatearMonedaARS(precioARS),
        price_formatted_usd: `US$ ${plan.price_monthly_usd}`,
        exchange_rate: tasa,
        tierLevel: NIVELES_JERARQUIA[plan.id] ?? 0
      };
    });
  }

  function obtenerPlanesCalculados() {
    if (!estado.planes || estado.planes.length === 0) {
      estado.planes = calcularPlanesEnPesos(estado.tasaCambioARS);
    }
    return estado.planes;
  }

  // ── Validación del nivel del usuario ──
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

    let status = 'ok'; // ok | warning | danger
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

  // ── Gestión de estado y comunicación con el servidor ──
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
      estado.planes = calcularPlanesEnPesos(estado.tasaCambioARS);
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
    estado.planes = calcularPlanesEnPesos(estado.tasaCambioARS);

    try {
      const res = await fetch(`/api/plans?store=${encodeURIComponent(storeId)}`, {
        headers: getSubscriptionAuthHeaders()
      });
      if (res.ok) {
        const data = await res.json();
        const returnedId = String(data.storeId || '').toLowerCase();
        if (storeId !== 'principal' && returnedId === 'principal') {
          const fallbackName = (window.AdminPanel && typeof window.AdminPanel.getCurrentStoreName === 'function' && window.AdminPanel.getCurrentStoreName()) || storeId;
          estado.storeData = { ...data, storeId, storeName: fallbackName };
          estado.planActualId = 'free';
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
