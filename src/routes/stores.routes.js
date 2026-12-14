/**
 * CAPFIT — Rutas de Tiendas, Secciones, Configuración Analytics y Gestión SaaS SuperAdmin
 */

const StoreManager = require('../store-manager');
const AuthGuard = require('../auth-guard');
const { readBody, sendJson } = require('../http/utils');
const { getStoreShippingConfig } = require('../services/order-builder');

async function handleStoreRoutes({ req, res, reqPath, qs, currentStore }) {
  // 0. GET /api/store/current (Información de la tienda activa y su cuota mensual de IA)
  if (reqPath === '/api/store/current' && req.method === 'GET') {
    const requestedStoreParam = (qs.store || qs.tienda || qs.storeId || req.headers['x-store-id'] || '').toString().trim().toLowerCase();
    const isExplicitCustomStore = Boolean(
      requestedStoreParam &&
      requestedStoreParam !== 'principal' &&
      requestedStoreParam !== 'capfit' &&
      requestedStoreParam !== 'admin_portal' &&
      requestedStoreParam !== 'admin' &&
      requestedStoreParam !== 'account' &&
      !requestedStoreParam.startsWith('ais-')
    );

    let resolvedCurrent = currentStore;
    if (isExplicitCustomStore && (!resolvedCurrent || resolvedCurrent.id === 'principal')) {
      let fromDb = StoreManager.getStoreById(requestedStoreParam) || StoreManager.getStoreBySubdomain(requestedStoreParam);
      if (!fromDb && typeof StoreManager.getStorePublic === 'function') {
        fromDb = await StoreManager.getStorePublic(requestedStoreParam).catch(() => null);
      }
      if (!fromDb && (req.headers['authorization'] || req.headers['Authorization'])) {
        await AuthGuard.authenticateRequest(req).catch(() => null);
        fromDb = StoreManager.getStoreById(requestedStoreParam) || StoreManager.getStoreBySubdomain(requestedStoreParam);
      }
      if (fromDb) {
        resolvedCurrent = fromDb;
      } else {
        // NUNCA devolver 'principal' (CAPFIT Oficial / ENTERPRISE) cuando se pidió explícitamente otra tienda
        sendJson(res, 404, {
          ok: false,
          code: 'STORE_NOT_FOUND',
          error: `La tienda "${requestedStoreParam}" no fue encontrada.`
        });
        return true;
      }
    }

    if (resolvedCurrent && typeof StoreManager.reconcileStoreSubscriptionState === 'function') {
      resolvedCurrent = await StoreManager.reconcileStoreSubscriptionState(resolvedCurrent);
    }

    const quota = StoreManager.getAiQuotaStatus(resolvedCurrent.id);
    const subAccess = StoreManager.getStoreSubscriptionAccess(resolvedCurrent);
    const shippingConfig = getStoreShippingConfig(resolvedCurrent.id);
    sendJson(res, 200, {
      ok: true,
      store: {
        id: resolvedCurrent.id,
        subdomain: resolvedCurrent.subdomain,
        fullDomain: resolvedCurrent.fullDomain || `${resolvedCurrent.subdomain}.capfit.store`,
        name: resolvedCurrent.name,
        tagline: resolvedCurrent.tagline,
        plan: resolvedCurrent.plan || 'Starter',
        brandColor: resolvedCurrent.brandColor || '#111111',
        mpConnected: Boolean(resolvedCurrent.mpConnected),
        mpConnectionMode: resolvedCurrent.mpConnectionMode || null,
        shippingConfig
      },
      aiQuota: quota,
      subscriptionAccess: subAccess
    });
    return true;
  }

  // 0.1 GET /api/stores (Listado público de tiendas disponibles para previsualizar/cambiar)
  if (reqPath === '/api/stores' && req.method === 'GET') {
    const all = StoreManager.getAllStores();
    const publicList = all.map(s => ({
      id: s.id,
      subdomain: s.subdomain,
      fullDomain: s.fullDomain || `${s.subdomain}.capfit.store`,
      name: s.name,
      tagline: s.tagline,
      about: s.about || null,
      plan: s.plan,
      aiQuota: StoreManager.getAiQuotaStatus(s.id),
      mpConnected: Boolean(s.mpConnected),
      active: s.active
    }));
    sendJson(res, 200, publicList);
    return true;
  }

  // 0.15 GET /api/analytics-config (Configuración de Google Analytics 4)
  if (reqPath === '/api/analytics-config' && req.method === 'GET') {
    const measurementId = process.env.GA_MEASUREMENT_ID || 'G-RJFGW1349J';
    sendJson(res, 200, { ok: true, measurementId });
    return true;
  }

  // 0.2 GET & PUT /api/stores/:id/about (Sección Sobre Nosotros sincronizada con Firebase Firestore)
  if (reqPath.startsWith('/api/stores/') && reqPath.endsWith('/about')) {
    const parts = reqPath.split('/');
    const storeTargetId = decodeURIComponent(parts[3] || '');
    const store = StoreManager.getStoreById(storeTargetId);
    if (!store) {
      sendJson(res, 404, { error: 'Tienda no encontrada' });
      return true;
    }

    if (req.method === 'GET') {
      const sections = StoreManager.getStoreSections(store.id);
      sendJson(res, 200, { ok: true, storeId: store.id, about: (sections && sections.about) || store.about || null });
      return true;
    }

    if (req.method === 'PUT' || req.method === 'POST') {
      const auth = await AuthGuard.authenticateRequest(req);
      if (!auth.authenticated) {
        sendJson(res, 401, { ok: false, error: auth.error });
        return true;
      }
      if (!AuthGuard.canManageStore(auth, store.id)) {
        sendJson(res, 403, { ok: false, error: `No tenés permisos para modificar la tienda "${store.id}".` });
        return true;
      }
      try {
        const raw = await readBody(req);
        const body = JSON.parse(raw.toString() || '{}');
        const updatedSections = StoreManager.updateStoreSections(store.id, 'about', body);
        sendJson(res, 200, {
          ok: true,
          storeId: store.id,
          about: updatedSections.about,
          message: 'Sobre Nosotros sincronizado exitosamente con Firebase Firestore'
        });
      } catch (err) {
        sendJson(res, 400, { error: err.message || 'Error al guardar sobre nosotros' });
      }
      return true;
    }
  }

  // 0.3 GET & PUT /api/stores/:id/sections (Todas las secciones informativas)
  if (reqPath.startsWith('/api/stores/') && reqPath.endsWith('/sections')) {
    const parts = reqPath.split('/');
    const storeTargetId = decodeURIComponent(parts[3] || '');
    let store = StoreManager.getStoreById(storeTargetId) || StoreManager.getStoreBySubdomain(storeTargetId);
    if (!store && (storeTargetId.startsWith('ais-') || storeTargetId === 'principal')) {
      store = StoreManager.getStoreById('principal') || StoreManager.getAllStores()[0];
    }
    if (!store) {
      sendJson(res, 404, { error: 'Tienda no encontrada' });
      return true;
    }

    if (req.method === 'GET') {
      const sections = StoreManager.getStoreSections(store.id);
      sendJson(res, 200, { ok: true, storeId: store.id, sections });
      return true;
    }

    if (req.method === 'PUT' || req.method === 'POST') {
      const auth = await AuthGuard.authenticateRequest(req);
      if (!auth.authenticated) {
        sendJson(res, 401, { ok: false, error: auth.error });
        return true;
      }
      if (!AuthGuard.canManageStore(auth, store.id)) {
        sendJson(res, 403, { ok: false, error: `No tenés permisos para modificar las secciones de "${store.id}".` });
        return true;
      }
      try {
        const raw = await readBody(req);
        const body = JSON.parse(raw.toString() || '{}');
        const updatedSections = (body.sectionKey && body.data)
          ? StoreManager.updateStoreSections(store.id, body.sectionKey, body.data)
          : StoreManager.updateStoreSections(store.id, null, body);
        sendJson(res, 200, {
          ok: true,
          storeId: store.id,
          sections: updatedSections,
          message: 'Secciones guardadas y sincronizadas con Firebase Firestore'
        });
      } catch (err) {
        sendJson(res, 400, { error: err.message || 'Error al guardar secciones' });
      }
      return true;
    }
  }

  // 1.0 GET /api/database/status (Estado de la conexión a Firebase Firestore)
  if (reqPath === '/api/database/status' && req.method === 'GET') {
    const dbInfo = StoreManager.getDatabaseInfo ? StoreManager.getDatabaseInfo() : { provider: 'Firebase Firestore', connected: true };
    sendJson(res, 200, { ok: true, database: dbInfo });
    return true;
  }

  // 1.1 GET /api/admin/stores (Listado SaaS de todas las tiendas con cuotas — Solo SuperAdmin)
  if (reqPath === '/api/admin/stores' && req.method === 'GET') {
    const auth = await AuthGuard.authenticateRequest(req);
    if (!auth.authenticated) {
      sendJson(res, 401, { ok: false, error: auth.error });
      return true;
    }
    if (auth.role !== 'superadmin') {
      sendJson(res, 403, { ok: false, error: 'Se requiere rol SuperAdmin para listar todas las tiendas de la plataforma.' });
      return true;
    }
    const stores = StoreManager.getAllStores();
    const detailed = stores.map(s => {
      const quota = StoreManager.getAiQuotaStatus(s.id);
      const prods = StoreManager.readStoreProducts(s.id);
      const ords = StoreManager.readStoreOrders(s.id);
      return {
        ...s,
        productsCount: prods.length,
        ordersCount: ords.length,
        aiQuota: quota
      };
    });
    sendJson(res, 200, detailed);
    return true;
  }

  // 1.2 POST /api/admin/stores (Crear nueva tienda SaaS con subdominio — Solo SuperAdmin)
  if (reqPath === '/api/admin/stores' && req.method === 'POST') {
    const auth = await AuthGuard.authenticateRequest(req);
    if (!auth.authenticated) {
      sendJson(res, 401, { ok: false, error: auth.error });
      return true;
    }
    if (auth.role !== 'superadmin') {
      sendJson(res, 403, { ok: false, error: 'Solo el SuperAdmin puede crear tiendas con configuración personalizada desde esta ruta. Usá el registro de dueño con Firebase Auth.' });
      return true;
    }
    try {
      const raw = await readBody(req);
      const body = JSON.parse(raw.toString() || '{}');
      const newStore = StoreManager.createStore(body);
      if (newStore && newStore.syncPromise) await newStore.syncPromise;
      sendJson(res, 201, {
        ok: true,
        message: `Tienda "${newStore.name}" creada con éxito en ${newStore.subdomain}.capfit.store`,
        store: newStore,
        aiQuota: StoreManager.getAiQuotaStatus(newStore.id)
      });
    } catch (e) {
      sendJson(res, 400, { ok: false, error: e.message });
    }
    return true;
  }

  // 1.3 PUT /api/admin/stores/:id (Actualizar tienda — Plan/Cuotas restringido exclusivamente a SuperAdmin)
  if (reqPath.startsWith('/api/admin/stores/') && req.method === 'PUT') {
    try {
      const auth = await AuthGuard.authenticateRequest(req);
      if (!auth.authenticated) {
        sendJson(res, 401, { ok: false, error: auth.error });
        return true;
      }

      const storeTargetId = decodeURIComponent(reqPath.replace('/api/admin/stores/', ''));
      if (!AuthGuard.canManageStore(auth, storeTargetId)) {
        sendJson(res, 403, { ok: false, error: `No tenés permisos para administrar la tienda "${storeTargetId}".` });
        return true;
      }

      const raw = await readBody(req);
      const updates = JSON.parse(raw.toString() || '{}');

      // Bloquear escalada financiera: un dueño de tienda no puede modificarse plan, límite mensual ni uso de IA
      const privilegedFields = ['plan', 'planId', 'aiMonthlyLimit', 'aiGenerationsUsed', 'resetAiUsage', 'subscriptionStatus', 'subscriptionId', 'preapprovalId', 'active'];
      const attemptsPrivilegedChange = privilegedFields.some(field => updates[field] !== undefined);
      if (attemptsPrivilegedChange && auth.role !== 'superadmin') {
        sendJson(res, 403, {
          ok: false,
          error: 'Solo el SuperAdmin de la plataforma o la pasarela de pagos verificada pueden modificar el plan o el cupo mensual de IA.'
        });
        return true;
      }

      const updated = StoreManager.updateStore(storeTargetId, updates);
      if (updated && updated.syncPromise) await updated.syncPromise;
      sendJson(res, 200, {
        ok: true,
        message: 'Tienda actualizada',
        store: updated,
        aiQuota: StoreManager.getAiQuotaStatus(updated.id)
      });
    } catch (e) {
      sendJson(res, 400, { ok: false, error: e.message });
    }
    return true;
  }

  return false;
}

module.exports = {
  handleStoreRoutes
};
