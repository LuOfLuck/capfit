/**
 * CAPFIT — Rutas de Catálogo, CRUD de Productos y Subida de Imágenes Multi-Tenant
 */

const fs = require('fs');
const path = require('path');
const StoreManager = require('../store-manager');
const FirebaseDb = require('../firebase-db');
const AuthGuard = require('../auth-guard');
const { readBody, sendJson } = require('../http/utils');

const ROOT_DIR = path.resolve(__dirname, '..', '..');

async function handleCatalogRoutes({ req, res, reqPath, qs, currentStore, isDedicatedTenantSubdomain }) {
  // 2. GET /api/products (Público y Backoffice para la tienda actual)
  if (reqPath === '/api/products' && req.method === 'GET') {
    const requestedStoreParam = qs.store || qs.storeId || null;
    if (isDedicatedTenantSubdomain && requestedStoreParam && String(requestedStoreParam).toLowerCase() !== String(currentStore.id).toLowerCase()) {
      sendJson(res, 403, { ok: false, error: `No se permite consultar productos de otra tienda desde el subdominio ${currentStore.subdomain}.capfit.store.` });
      return true;
    }
    const targetStoreId = isDedicatedTenantSubdomain ? currentStore.id : (requestedStoreParam || currentStore.id);
    const products = await StoreManager.fetchStoreProductsFromDb(targetStoreId);
    sendJson(res, 200, products);
    return true;
  }

  // 3. POST /api/admin/products (Crear nuevo producto en la tienda actual)
  if (reqPath === '/api/admin/products' && req.method === 'POST') {
    try {
      const auth = await AuthGuard.authenticateRequest(req);
      if (!auth.authenticated) {
        sendJson(res, 401, { ok: false, error: auth.error });
        return true;
      }

      const raw = await readBody(req);
      const p = JSON.parse(raw.toString() || '{}');
      const targetStoreId = p.storeId || qs.store || currentStore.id;

      if (!AuthGuard.canManageStore(auth, targetStoreId)) {
        sendJson(res, 403, { ok: false, error: `No tenés permisos para agregar productos en la tienda "${targetStoreId}".` });
        return true;
      }

      if (!p.nombre || p.precio === undefined) {
        sendJson(res, 400, { ok: false, error: 'El nombre y precio son obligatorios.' });
        return true;
      }
      const products = [...(await StoreManager.fetchStoreProductsFromDb(targetStoreId))];
      let baseId = (p.id || p.nombre)
        .toLowerCase()
        .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '');
      if (!baseId) baseId = 'producto-' + Date.now();

      let finalId = baseId;
      let counter = 1;
      while (products.some(item => item.id === finalId)) {
        finalId = `${baseId}-${counter++}`;
      }

      const isAnteojos = p.tipo === 'anteojos' || p.tipo === 'anteojo';
      const defaultImg = isAnteojos ? 'assets/anteojos/ant_arg.png' : 'assets/gorras/Gorra_negra_frente.webp';
      const defaultDetails = isAnteojos
        ? ['Protección UV400', 'Marco resistente y liviano', 'Cristales polarizados', 'Incluye estuche']
        : ['Algodón premium', 'Ajuste regulable', 'Unisex'];

      const targetStoreObj = StoreManager.getStoreById(targetStoreId) || currentStore;
      const newProduct = {
        id: finalId,
        storeId: targetStoreId,
        tipo: p.tipo || 'gorra',
        categoria: p.categoria || p.tipo || 'gorra',
        nombre: p.nombre.trim(),
        marca: p.marca ? p.marca.trim() : ((targetStoreObj && targetStoreObj.name) || 'CAPFIT'),
        coleccion: p.coleccion ? p.coleccion.trim() : 'Urbana',
        precio: Number(p.precio) || 0,
        precioAnterior: p.precioAnterior ? Number(p.precioAnterior) : null,
        badge: p.badge && p.badge.trim() ? p.badge.trim() : null,
        rating: p.rating ? Number(p.rating) : 4.9,
        reviews: p.reviews ? Number(p.reviews) : 1,
        stock: p.stock !== undefined ? Math.max(0, parseInt(p.stock, 10)) : 10,
        colores: Array.isArray(p.colores) && p.colores.length > 0
          ? p.colores
          : [{ name: 'Negro', hex: '#111111' }],
        imgPreview: p.imgPreview || defaultImg,
        imgFrontal: p.imgFrontal || p.imgPreview || defaultImg,
        detalles: Array.isArray(p.detalles) && p.detalles.length > 0
          ? p.detalles
          : defaultDetails
      };

      products.unshift(newProduct);
      await StoreManager.writeStoreProducts(targetStoreId, products);
      sendJson(res, 201, { ok: true, product: newProduct, message: 'Producto guardado en la base de datos de la tienda' });
    } catch (e) {
      sendJson(res, 500, { ok: false, error: e.message });
    }
    return true;
  }

  // 4.1 POST /api/admin/products/sync (Sincronización forzada con Firestore para la tienda)
  if (reqPath === '/api/admin/products/sync' && req.method === 'POST') {
    try {
      const auth = await AuthGuard.authenticateRequest(req);
      if (!auth.authenticated) {
        sendJson(res, 401, { ok: false, error: auth.error });
        return true;
      }
      const targetStoreId = qs.store || currentStore.id;
      if (!AuthGuard.canManageStore(auth, targetStoreId)) {
        sendJson(res, 403, { ok: false, error: `No tenés permisos para sincronizar el catálogo de "${targetStoreId}".` });
        return true;
      }
      await StoreManager.fetchStoreProductsFromDb(targetStoreId);
      const resSync = await StoreManager.syncStoreProductsToFirestore(targetStoreId);
      sendJson(res, 200, { ok: true, ...resSync, message: `Catálogo de "${targetStoreId}" sincronizado en Firestore` });
    } catch (e) {
      sendJson(res, 500, { ok: false, error: e.message });
    }
    return true;
  }

  // 4. PUT /api/admin/products/:id (Modificar precio, stock, detalles en la tienda)
  if (reqPath.startsWith('/api/admin/products/') && req.method === 'PUT') {
    try {
      const auth = await AuthGuard.authenticateRequest(req);
      if (!auth.authenticated) {
        sendJson(res, 401, { ok: false, error: auth.error });
        return true;
      }

      const targetId = decodeURIComponent(reqPath.replace('/api/admin/products/', ''));
      const raw = await readBody(req);
      const updates = JSON.parse(raw.toString() || '{}');
      const targetStoreId = updates.storeId || qs.store || currentStore.id;

      if (!AuthGuard.canManageStore(auth, targetStoreId)) {
        sendJson(res, 403, { ok: false, error: `No tenés permisos para modificar productos de la tienda "${targetStoreId}".` });
        return true;
      }

      const products = [...(await StoreManager.fetchStoreProductsFromDb(targetStoreId))];
      const idx = products.findIndex(p => p.id === targetId);
      if (idx === -1) {
        sendJson(res, 404, { ok: false, error: 'Producto no encontrado en esta tienda' });
        return true;
      }

      const p = products[idx];
      p.storeId = targetStoreId;
      if (updates.nombre !== undefined) p.nombre = updates.nombre.trim();
      if (updates.marca !== undefined) p.marca = updates.marca.trim();
      if (updates.coleccion !== undefined) p.coleccion = updates.coleccion.trim();
      if (updates.tipo !== undefined) {
        p.tipo = updates.tipo;
        p.categoria = updates.tipo;
      }
      if (updates.precio !== undefined) p.precio = Number(updates.precio);
      if (updates.precioAnterior !== undefined) {
        p.precioAnterior = updates.precioAnterior ? Number(updates.precioAnterior) : null;
      }
      if (updates.stock !== undefined) p.stock = Math.max(0, parseInt(updates.stock, 10));
      if (updates.badge !== undefined) p.badge = updates.badge && updates.badge.trim() ? updates.badge.trim() : null;
      if (updates.colores !== undefined && Array.isArray(updates.colores)) p.colores = updates.colores;
      if (updates.imgPreview !== undefined) p.imgPreview = updates.imgPreview;
      if (updates.imgFrontal !== undefined) p.imgFrontal = updates.imgFrontal;
      if (updates.detalles !== undefined && Array.isArray(updates.detalles)) p.detalles = updates.detalles;

      products[idx] = p;
      await StoreManager.writeStoreProducts(targetStoreId, products);
      sendJson(res, 200, { ok: true, product: p, message: 'Producto actualizado en la base de datos de la tienda' });
    } catch (e) {
      sendJson(res, 500, { ok: false, error: e.message });
    }
    return true;
  }

  // 5. DELETE /api/admin/products/:id (Eliminar producto de la tienda y de Firestore)
  if (reqPath.startsWith('/api/admin/products/') && req.method === 'DELETE') {
    try {
      const auth = await AuthGuard.authenticateRequest(req);
      if (!auth.authenticated) {
        sendJson(res, 401, { ok: false, error: auth.error });
        return true;
      }

      const targetId = decodeURIComponent(reqPath.replace('/api/admin/products/', ''));
      const targetStoreId = qs.store || currentStore.id;
      if (!AuthGuard.canManageStore(auth, targetStoreId)) {
        sendJson(res, 403, { ok: false, error: `No tenés permisos para eliminar productos de la tienda "${targetStoreId}".` });
        return true;
      }

      await StoreManager.fetchStoreProductsFromDb(targetStoreId);
      const ok = StoreManager.deleteStoreProduct(targetStoreId, targetId);
      if (FirebaseDb && typeof FirebaseDb.deleteProduct === 'function') {
        await FirebaseDb.deleteProduct(targetId, targetStoreId).catch(() => {});
      }
      if (!ok) {
        sendJson(res, 404, { ok: false, error: 'Producto no encontrado' });
        return true;
      }
      sendJson(res, 200, { ok: true, message: 'Producto eliminado con éxito de la base de datos de la tienda' });
    } catch (e) {
      sendJson(res, 500, { ok: false, error: e.message });
    }
    return true;
  }

  // 6. POST /api/admin/upload (Subida persistente multi-tenant a Firebase Storage)
  if (reqPath === '/api/admin/upload' && req.method === 'POST') {
    try {
      const auth = await AuthGuard.authenticateRequest(req);
      if (!auth.authenticated) {
        sendJson(res, 401, { ok: false, error: auth.error });
        return true;
      }
      if (auth.role !== 'superadmin' && auth.role !== 'store_owner') {
        sendJson(res, 403, { ok: false, error: 'Se requieren permisos de administrador de tienda para subir imágenes de catálogo.' });
        return true;
      }

      const raw = await readBody(req);
      const { filename, base64, storeId } = JSON.parse(raw.toString() || '{}');
      const targetStoreId = storeId || qs.store || auth.storeId || currentStore.id;
      if (!AuthGuard.canManageStore(auth, targetStoreId)) {
        sendJson(res, 403, { ok: false, error: `No tenés permisos para subir archivos en la tienda "${targetStoreId}".` });
        return true;
      }

      if (!base64 || typeof base64 !== 'string') {
        sendJson(res, 400, { ok: false, error: 'No se envió la imagen base64' });
        return true;
      }

      const mimeMatch = base64.match(/^data:(image\/(?:webp|png|jpeg|jpg));base64,/i);
      const contentType = mimeMatch ? mimeMatch[1].toLowerCase() : 'image/webp';
      const cleanBase64 = base64.replace(/^data:[^;]+;base64,/, '');
      const buffer = Buffer.from(cleanBase64, 'base64');

      if (buffer.length === 0 || buffer.length > 2 * 1024 * 1024) {
        sendJson(res, 400, { ok: false, error: 'El archivo de imagen debe ser válido y pesar menos de 2MB.' });
        return true;
      }

      const cleanStoreSlug = String(targetStoreId || 'principal').replace(/[^a-zA-Z0-9_-]/g, '_');
      const origExt = path.extname(filename || '');
      const safeBase = path.basename(filename || 'gorra', origExt).replace(/[^a-zA-Z0-9_-]/g, '_');
      const safeFilename = `${cleanStoreSlug}_${safeBase}_${Date.now()}.webp`;

      // 1. Subir a Firebase Storage bajo stores/{storeId}/products/{safeFilename}
      let storageResult = null;
      if (FirebaseDb && typeof FirebaseDb.uploadStoreProductImage === 'function') {
        storageResult = await FirebaseDb.uploadStoreProductImage({
          storeId: cleanStoreSlug,
          filename: safeFilename,
          buffer,
          contentType
        });
      }

      if (storageResult && storageResult.ok && storageResult.url) {
        sendJson(res, 200, {
          ok: true,
          storeId: cleanStoreSlug,
          storage: 'firebase_storage',
          path: storageResult.path,
          url: storageResult.url
        });
        return true;
      }

      // 2. Fallback seguro si el entorno actual no permite escritura directa al bucket público
      if (!process.env.VERCEL) {
        try {
          const uploadDir = path.join(ROOT_DIR, 'assets', 'gorras');
          if (!fs.existsSync(uploadDir)) {
            fs.mkdirSync(uploadDir, { recursive: true });
          }
          fs.writeFileSync(path.join(uploadDir, safeFilename), buffer);
          sendJson(res, 200, {
            ok: true,
            storeId: cleanStoreSlug,
            storage: 'local_assets',
            path: `stores/${cleanStoreSlug}/products/${safeFilename}`,
            url: `assets/gorras/${safeFilename}`
          });
          return true;
        } catch (_) {}
      }

      // 3. Fallback sin escritura en disco para entornos read-only (EROFS-safe)
      sendJson(res, 200, {
        ok: true,
        storeId: cleanStoreSlug,
        storage: 'inline_webp',
        path: `stores/${cleanStoreSlug}/products/${safeFilename}`,
        url: `data:${contentType};base64,${cleanBase64}`
      });
    } catch (e) {
      sendJson(res, 500, { ok: false, error: e.message });
    }
    return true;
  }

  return false;
}

module.exports = {
  handleCatalogRoutes
};
