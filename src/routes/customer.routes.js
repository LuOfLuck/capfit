/**
 * CAPFIT — Rutas de Clientes (CapFit ID: Perfil, Selfies, Direcciones, Wishlist, Pedidos y Try-On)
 */

const CustomerService = require('../customer-service');
const AuthGuard = require('../auth-guard');
const { readBody, sendJson } = require('../http/utils');

async function handleCustomerRoutes({ req, res, reqPath, qs, currentStore }) {
  // POST /api/customer/sync-session (Sincronización CapFit ID + Reconocimiento Dueño de Tienda Opción A)
  if (reqPath === '/api/customer/sync-session' && req.method === 'POST') {
    try {
      const raw = await readBody(req);
      const body = JSON.parse(raw.toString() || '{}');
      const idToken = AuthGuard.extractTokenFromRequest(req) || body.idToken || '';

      const auth = idToken && idToken.startsWith('capfit_sess.')
        ? await AuthGuard.authenticateRequest(req)
        : (idToken ? await AuthGuard.verifyFirebaseIdToken(idToken) : { verified: false });

      const isVerified = Boolean(auth && (auth.authenticated || auth.verified));
      if (!isVerified) {
        sendJson(res, 401, { ok: false, error: 'Token de identidad Firebase requerido para sincronizar sesión de comprador.' });
        return true;
      }

      const verifiedUid = auth.uid;
      const verifiedEmail = auth.email || (body.email || '').toLowerCase().trim();
      if (body.uid && String(body.uid) !== String(verifiedUid) && auth.role !== 'superadmin') {
        sendJson(res, 403, { ok: false, error: 'No tenés permisos para sincronizar la sesión de otro usuario.' });
        return true;
      }

      const { displayName, phone, dni, photoURL, currentStoreId } = body;
      const effectiveStoreId = currentStoreId || req.headers['x-store-id'] || currentStore.id || 'principal';
      const result = await CustomerService.syncSession({
        uid: verifiedUid,
        email: verifiedEmail,
        displayName: displayName || auth.name || '',
        phone,
        dni,
        photoURL: photoURL || auth.picture || '',
        currentStoreId: effectiveStoreId
      });

      sendJson(res, 200, result);
    } catch (e) {
      sendJson(res, 500, { ok: false, error: e.message });
    }
    return true;
  }

  // GET /api/customer/profile?uid=...
  if (reqPath === '/api/customer/profile' && req.method === 'GET') {
    try {
      const auth = await AuthGuard.authenticateRequest(req);
      if (!auth.authenticated) {
        sendJson(res, 401, { ok: false, error: auth.error });
        return true;
      }
      const uid = qs.uid || auth.uid;
      const storeId = qs.storeId || currentStore.id || 'principal';
      if (!uid) {
        sendJson(res, 400, { ok: false, error: 'uid requerido' });
        return true;
      }
      if (String(auth.uid) !== String(uid) && auth.role !== 'superadmin') {
        sendJson(res, 403, { ok: false, error: 'No tenés permisos para consultar el perfil de otro usuario.' });
        return true;
      }
      const user = await CustomerService.getUser(uid);
      if (!user) {
        sendJson(res, 404, { ok: false, error: 'Usuario no encontrado' });
        return true;
      }
      const storeCustomer = await CustomerService.getStoreCustomer(storeId, uid);
      sendJson(res, 200, { ok: true, user, storeCustomer });
    } catch (e) {
      sendJson(res, 500, { ok: false, error: e.message });
    }
    return true;
  }

  // PUT /api/customer/profile
  if (reqPath === '/api/customer/profile' && req.method === 'PUT') {
    try {
      const auth = await AuthGuard.authenticateRequest(req);
      if (!auth.authenticated) {
        sendJson(res, 401, { ok: false, error: auth.error });
        return true;
      }
      const raw = await readBody(req);
      const { uid: bodyUid, displayName, phone, dni, fitProfile } = JSON.parse(raw.toString() || '{}');
      const uid = bodyUid || auth.uid;
      if (!uid) {
        sendJson(res, 400, { ok: false, error: 'uid requerido' });
        return true;
      }
      if (String(auth.uid) !== String(uid) && auth.role !== 'superadmin') {
        sendJson(res, 403, { ok: false, error: 'No tenés permisos para modificar el perfil de otro usuario.' });
        return true;
      }
      const updates = {};
      if (displayName !== undefined) updates.displayName = displayName;
      if (phone !== undefined) updates.phone = phone;
      if (dni !== undefined) updates.dni = dni;
      if (fitProfile !== undefined) {
        updates.fitProfile = {
          headCircumferenceCm: fitProfile.headCircumferenceCm !== undefined ? Number(fitProfile.headCircumferenceCm) : null,
          preferredStyles: Array.isArray(fitProfile.preferredStyles) ? fitProfile.preferredStyles : [],
          fittedSize: fitProfile.fittedSize || ''
        };
      }
      await CustomerService.saveUser(uid, updates);
      const updatedUser = await CustomerService.getUser(uid);
      sendJson(res, 200, { ok: true, user: updatedUser });
    } catch (e) {
      sendJson(res, 500, { ok: false, error: e.message });
    }
    return true;
  }

  // POST /api/customer/selfies (Guardar selfie validada para el probador en CapFit ID)
  if (reqPath === '/api/customer/selfies' && req.method === 'POST') {
    try {
      const auth = await AuthGuard.authenticateRequest(req);
      if (!auth.authenticated) {
        sendJson(res, 401, { ok: false, error: auth.error });
        return true;
      }
      const raw = await readBody(req);
      const { uid: bodyUid, selfie } = JSON.parse(raw.toString() || '{}');
      const uid = bodyUid || auth.uid;
      if (!uid || !selfie || !selfie.imageUrl) {
        sendJson(res, 400, { ok: false, error: 'uid y selfie con imageUrl son requeridos' });
        return true;
      }
      if (String(auth.uid) !== String(uid) && auth.role !== 'superadmin') {
        sendJson(res, 403, { ok: false, error: 'No tenés permisos para modificar las selfies de otro usuario.' });
        return true;
      }
      const user = (await CustomerService.getUser(uid)) || { baseSelfies: [] };
      let selfies = Array.isArray(user.baseSelfies) ? [...user.baseSelfies] : [];
      const selfieId = selfie.id || `selfie_${Date.now()}`;
      const isDefault = selfie.isDefault !== false;

      if (isDefault) {
        selfies = selfies.map(s => ({ ...s, isDefault: false }));
      }

      const newSelfie = {
        id: selfieId,
        imageUrl: selfie.imageUrl,
        isDefault,
        uploadedAt: new Date().toISOString()
      };

      const existingIdx = selfies.findIndex(s => s.id === selfieId);
      if (existingIdx >= 0) {
        selfies[existingIdx] = newSelfie;
      } else {
        selfies.unshift(newSelfie);
      }

      await CustomerService.saveUser(uid, { baseSelfies: selfies });
      sendJson(res, 200, { ok: true, baseSelfies: selfies, newSelfie });
    } catch (e) {
      sendJson(res, 500, { ok: false, error: e.message });
    }
    return true;
  }

  // DELETE /api/customer/selfies
  if (reqPath === '/api/customer/selfies' && req.method === 'DELETE') {
    try {
      const auth = await AuthGuard.authenticateRequest(req);
      if (!auth.authenticated) {
        sendJson(res, 401, { ok: false, error: auth.error });
        return true;
      }
      const raw = await readBody(req);
      const body = JSON.parse(raw.toString() || '{}');
      const uid = body.uid || qs.uid || auth.uid;
      const selfieId = body.selfieId || qs.selfieId;

      if (!uid || !selfieId) {
        sendJson(res, 400, { ok: false, error: 'uid y selfieId son requeridos' });
        return true;
      }
      if (String(auth.uid) !== String(uid) && auth.role !== 'superadmin') {
        sendJson(res, 403, { ok: false, error: 'No tenés permisos para eliminar selfies de otro usuario.' });
        return true;
      }

      const user = await CustomerService.getUser(uid);
      if (!user) {
        sendJson(res, 404, { ok: false, error: 'Usuario no encontrado' });
        return true;
      }

      const selfies = Array.isArray(user.baseSelfies) ? user.baseSelfies.filter(s => s.id !== selfieId) : [];
      if (selfies.length > 0 && !selfies.some(s => s.isDefault)) {
        selfies[0].isDefault = true;
      }

      await CustomerService.saveUser(uid, { baseSelfies: selfies });
      sendJson(res, 200, { ok: true, baseSelfies: selfies });
    } catch (e) {
      sendJson(res, 500, { ok: false, error: e.message });
    }
    return true;
  }

  // POST /api/customer/addresses (Guardar o actualizar dirección de entrega)
  if (reqPath === '/api/customer/addresses' && req.method === 'POST') {
    try {
      const auth = await AuthGuard.authenticateRequest(req);
      if (!auth.authenticated) {
        sendJson(res, 401, { ok: false, error: auth.error });
        return true;
      }
      const raw = await readBody(req);
      const { uid: bodyUid, address } = JSON.parse(raw.toString() || '{}');
      const uid = bodyUid || auth.uid;
      if (!uid || !address || !address.street) {
        sendJson(res, 400, { ok: false, error: 'uid y datos de dirección son requeridos' });
        return true;
      }
      if (String(auth.uid) !== String(uid) && auth.role !== 'superadmin') {
        sendJson(res, 403, { ok: false, error: 'No tenés permisos para modificar las direcciones de otro usuario.' });
        return true;
      }

      const user = (await CustomerService.getUser(uid)) || { addresses: [] };
      let addresses = Array.isArray(user.addresses) ? [...user.addresses] : [];
      const addrId = address.id || `addr_${Date.now()}`;
      const isDefault = address.isDefault || addresses.length === 0;

      if (isDefault) {
        addresses = addresses.map(a => ({ ...a, isDefault: false }));
      }

      const newAddress = {
        id: addrId,
        alias: address.alias || 'Mi Dirección',
        recipientName: address.recipientName || user.displayName || '',
        street: address.street,
        number: address.number || '',
        floorApt: address.floorApt || '',
        city: address.city || '',
        province: address.province || '',
        postalCode: address.postalCode || '',
        isDefault
      };

      const existingIdx = addresses.findIndex(a => a.id === addrId);
      if (existingIdx >= 0) {
        addresses[existingIdx] = newAddress;
      } else {
        addresses.push(newAddress);
      }

      await CustomerService.saveUser(uid, { addresses });
      sendJson(res, 200, { ok: true, addresses, newAddress });
    } catch (e) {
      sendJson(res, 500, { ok: false, error: e.message });
    }
    return true;
  }

  // DELETE /api/customer/addresses
  if (reqPath === '/api/customer/addresses' && req.method === 'DELETE') {
    try {
      const auth = await AuthGuard.authenticateRequest(req);
      if (!auth.authenticated) {
        sendJson(res, 401, { ok: false, error: auth.error });
        return true;
      }
      const raw = await readBody(req);
      const body = JSON.parse(raw.toString() || '{}');
      const uid = body.uid || qs.uid || auth.uid;
      const addressId = body.addressId || qs.addressId;

      if (!uid || !addressId) {
        sendJson(res, 400, { ok: false, error: 'uid y addressId son requeridos' });
        return true;
      }
      if (String(auth.uid) !== String(uid) && auth.role !== 'superadmin') {
        sendJson(res, 403, { ok: false, error: 'No tenés permisos para eliminar direcciones de otro usuario.' });
        return true;
      }

      const user = await CustomerService.getUser(uid);
      if (!user) {
        sendJson(res, 404, { ok: false, error: 'Usuario no encontrado' });
        return true;
      }

      const addresses = Array.isArray(user.addresses) ? user.addresses.filter(a => a.id !== addressId) : [];
      if (addresses.length > 0 && !addresses.some(a => a.isDefault)) {
        addresses[0].isDefault = true;
      }

      await CustomerService.saveUser(uid, { addresses });
      sendJson(res, 200, { ok: true, addresses });
    } catch (e) {
      sendJson(res, 500, { ok: false, error: e.message });
    }
    return true;
  }

  // POST /api/customer/wishlist (Alternar producto en lista de deseos del tenant)
  if (reqPath === '/api/customer/wishlist' && req.method === 'POST') {
    try {
      const auth = await AuthGuard.authenticateRequest(req);
      if (!auth.authenticated) {
        sendJson(res, 401, { ok: false, error: auth.error });
        return true;
      }
      const raw = await readBody(req);
      const { uid: bodyUid, storeId, productId, action } = JSON.parse(raw.toString() || '{}');
      const uid = bodyUid || auth.uid;
      const targetStoreId = storeId || currentStore.id || 'principal';

      if (!uid || !productId) {
        sendJson(res, 400, { ok: false, error: 'uid y productId son requeridos' });
        return true;
      }
      if (String(auth.uid) !== String(uid) && auth.role !== 'superadmin') {
        sendJson(res, 403, { ok: false, error: 'No tenés permisos para modificar la lista de deseos de otro usuario.' });
        return true;
      }

      const storeCustomer = (await CustomerService.getStoreCustomer(targetStoreId, uid)) || {
        storeId: targetStoreId,
        userId: uid,
        wishlistProductIds: []
      };

      let wishlist = Array.isArray(storeCustomer.wishlistProductIds) ? [...storeCustomer.wishlistProductIds] : [];
      const prodIdStr = String(productId);
      const hasItem = wishlist.includes(prodIdStr);

      if (action === 'add' || (!action && !hasItem)) {
        if (!hasItem) wishlist.push(prodIdStr);
      } else if (action === 'remove' || (!action && hasItem)) {
        wishlist = wishlist.filter(id => id !== prodIdStr);
      }

      storeCustomer.wishlistProductIds = wishlist;
      await CustomerService.saveStoreCustomer(targetStoreId, uid, { wishlistProductIds: wishlist });
      sendJson(res, 200, { ok: true, wishlistProductIds: wishlist, isWishlisted: wishlist.includes(prodIdStr) });
    } catch (e) {
      sendJson(res, 500, { ok: false, error: e.message });
    }
    return true;
  }

  // GET /api/customer/orders (Listado de órdenes del cliente autenticado)
  if (reqPath === '/api/customer/orders' && req.method === 'GET') {
    try {
      const auth = await AuthGuard.authenticateRequest(req);
      if (!auth.authenticated) {
        sendJson(res, 401, { ok: false, error: auth.error });
        return true;
      }
      const requestedUid = qs.uid || auth.uid;
      const requestedEmail = (qs.email || auth.email || '').toLowerCase().trim();
      if (auth.role !== 'superadmin') {
        if (qs.uid && String(qs.uid) !== String(auth.uid)) {
          sendJson(res, 403, { ok: false, error: 'No tenés permisos para consultar pedidos de otro usuario.' });
          return true;
        }
        if (qs.email && auth.email && qs.email.toLowerCase().trim() !== auth.email.toLowerCase().trim()) {
          sendJson(res, 403, { ok: false, error: 'No tenés permisos para consultar pedidos de otro correo.' });
          return true;
        }
      }
      const orders = await CustomerService.getUserOrders(requestedUid, requestedEmail);
      sendJson(res, 200, { ok: true, orders });
    } catch (e) {
      sendJson(res, 500, { ok: false, error: e.message });
    }
    return true;
  }

  // POST /api/tryon/record-generation (Guardar en try_on_generations/{genId})
  if (reqPath === '/api/tryon/record-generation' && req.method === 'POST') {
    try {
      const raw = await readBody(req);
      const data = JSON.parse(raw.toString() || '{}');
      const targetStoreId = data.storeId || currentStore.id || 'principal';

      const auth = await AuthGuard.authenticateRequest(req);
      const verifiedUserId = auth.authenticated ? auth.uid : null;
      let isOwnerTest = false;
      if (auth.authenticated && AuthGuard.canManageStore(auth, targetStoreId)) {
        isOwnerTest = Boolean(data.isOwnerTest !== false);
      }

      const recordRes = await CustomerService.recordTryOnGeneration({
        storeId: targetStoreId,
        userId: verifiedUserId,
        isOwnerTest,
        productId: data.productId || null,
        productSnapshot: data.productSnapshot || null,
        resultImageUrl: data.resultImageUrl
      });

      sendJson(res, 200, recordRes);
    } catch (e) {
      sendJson(res, 500, { ok: false, error: e.message });
    }
    return true;
  }

  // GET /api/tryon/generations (Historial de generaciones del usuario autenticado)
  if (reqPath === '/api/tryon/generations' && req.method === 'GET') {
    try {
      const auth = await AuthGuard.authenticateRequest(req);
      if (!auth.authenticated) {
        sendJson(res, 401, { ok: false, error: auth.error });
        return true;
      }
      const uid = qs.uid || auth.uid;
      const storeId = qs.storeId || currentStore.id;
      if (!uid) {
        sendJson(res, 400, { ok: false, error: 'uid requerido' });
        return true;
      }
      if (String(auth.uid) !== String(uid) && auth.role !== 'superadmin') {
        sendJson(res, 403, { ok: false, error: 'No tenés permisos para consultar generaciones de otro usuario.' });
        return true;
      }
      const generations = await CustomerService.getUserTryOns(uid, storeId);
      sendJson(res, 200, { ok: true, generations });
    } catch (e) {
      sendJson(res, 500, { ok: false, error: e.message });
    }
    return true;
  }

  return false;
}

module.exports = {
  handleCustomerRoutes
};
