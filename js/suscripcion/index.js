/**
 * CAPFIT — Suscripciones: Public API (window.SuscripcionManager)
 */

(() => {
  'use strict';

  const S = window._CapfitSuscripcion;

  const SuscripcionManager = {
    // Cálculo de planes en pesos
    calcularPrecioEnPesos: S.calcularPrecioEnPesos,
    calcularPlanesEnPesos: S.calcularPlanesEnPesos,
    formatearMonedaARS: S.formatearMonedaARS,
    obtenerPlanesCalculados: S.obtenerPlanesCalculados,
    getPlans: S.obtenerPlanesCalculados,
    obtenerPlanes: S.obtenerPlanesCalculados,

    // Validación de niveles
    obtenerNivelUsuario: S.obtenerNivelUsuario,
    validarNivelUsuario: S.validarNivelUsuario,
    esPlanActivo: S.esPlanActivo,
    puedeMejorarPlan: S.puedeMejorarPlan,
    obtenerEstadoCuota: S.obtenerEstadoCuota,

    // Gestión del estado
    obtenerEstado: S.obtenerEstado,
    actualizarEstado: S.actualizarEstado,
    cargarEstadoSuscripcion: S.cargarEstadoSuscripcion,
    suscribir: S.suscribir,

    // Renderizado
    renderizarPlanes: S.renderizarPlanes,
    renderizarTarjetaPlan: S.renderizarTarjetaPlan,
    renderizarBannerEstado: S.renderizarBannerEstado,
    renderizarFaq: S.renderizarFaq,
    renderInto: S.renderInto,
    render: S.render,

    // Navegación en nueva pestaña
    abrirEnNuevaPestana: S.abrirEnNuevaPestana,

    // Acciones de usuario y Mercado Pago
    handleSelectPlan: S.handleSelectPlan,
    handleCancelSubscription: S.handleCancelSubscription,
    openMercadoPagoSubscriptionPopup: S.openMercadoPagoSubscriptionPopup
  };

  window.SuscripcionManager = SuscripcionManager;
})();
