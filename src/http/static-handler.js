/**
 * CAPFIT — Servidor de Archivos Estáticos (Landing Comercial vs SPA Principal + Fallback SDK Firebase)
 */

const fs = require('fs');
const path = require('path');
const { MIME, corsHeaders } = require('./utils');

const ROOT_DIR = path.resolve(__dirname, '..', '..');

function serveHtmlFile(res, filePath, fallbackReqPath) {
  fs.readFile(filePath, (err, htmlData) => {
    if (!err) {
      res.writeHead(200, { ...corsHeaders(), 'Content-Type': 'text/html; charset=utf-8' });
      res.end(htmlData);
      return;
    }
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('404: ' + fallbackReqPath);
  });
}

function handleStaticRequest({ req, res, reqPath, hostHdr, isAdminDomain }) {
  if (reqPath === '/favicon.ico') {
    res.writeHead(204, corsHeaders());
    res.end();
    return;
  }

  // Fallback local del SDK de Firebase Auth compat para entornos de preview/dev donde gstatic.com o ESM fallan
  if (reqPath === '/vendor/firebase/firebase-app-compat.js' || reqPath === '/vendor/firebase/firebase-auth-compat.js') {
    const fileName = path.basename(reqPath);
    const bundledPath = path.join(ROOT_DIR, 'js', 'vendor', fileName);
    const nodeModPath = path.join(ROOT_DIR, 'node_modules', 'firebase', fileName);
    const localSdkPath = fs.existsSync(bundledPath) ? bundledPath : nodeModPath;
    if (fs.existsSync(localSdkPath)) {
      fs.readFile(localSdkPath, (err, data) => {
        if (err) {
          res.writeHead(500, { 'Content-Type': 'text/plain' });
          res.end('Error reading Firebase SDK');
          return;
        }
        res.writeHead(200, {
          ...corsHeaders(req),
          'Content-Type': 'application/javascript; charset=utf-8',
          'Cache-Control': 'public, max-age=86400'
        });
        res.end(data);
      });
      return;
    }
  }

  // Identificar si la solicitud corresponde a la landing comercial (capfit.store, www.capfit.store o ruta /landing)
  const isLandingRequest = hostHdr === 'capfit.store' || hostHdr === 'www.capfit.store' || reqPath === '/landing' || reqPath.startsWith('/landing/');

  if (isLandingRequest) {
    let landingSubPath = reqPath;
    if (landingSubPath.startsWith('/landing')) {
      landingSubPath = landingSubPath.slice('/landing'.length);
    }
    if (landingSubPath === '' || landingSubPath === '/') {
      landingSubPath = '/index.html';
    }

    const landingDir = path.join(ROOT_DIR, 'landing');
    const landingFilePath = path.join(landingDir, landingSubPath);
    if (!landingFilePath.startsWith(landingDir)) { res.writeHead(403); res.end('Forbidden'); return; }

    fs.readFile(landingFilePath, (err, data) => {
      if (err) {
        const ext = path.extname(landingSubPath);
        if (!ext) {
          const tryHtml = landingFilePath + '.html';
          if (fs.existsSync(tryHtml)) {
            const htmlData = fs.readFileSync(tryHtml);
            res.writeHead(200, { ...corsHeaders(), 'Content-Type': 'text/html; charset=utf-8' });
            res.end(htmlData);
            return;
          }
          serveHtmlFile(res, path.join(landingDir, 'index.html'), reqPath);
          return;
        }

        // Si es un asset que no está en landing/, fallback a la raíz
        const fallbackRootPath = path.join(ROOT_DIR, landingSubPath);
        if (fallbackRootPath.startsWith(ROOT_DIR) && fs.existsSync(fallbackRootPath) && !fs.statSync(fallbackRootPath).isDirectory()) {
          const fallbackData = fs.readFileSync(fallbackRootPath);
          const mime = MIME[path.extname(fallbackRootPath)] || 'application/octet-stream';
          res.writeHead(200, { ...corsHeaders(), 'Content-Type': mime });
          res.end(fallbackData);
          return;
        }

        res.writeHead(404, { 'Content-Type': 'text/plain' });
        res.end('404: ' + reqPath);
        return;
      }
      const mime = MIME[path.extname(landingFilePath)] || 'application/octet-stream';
      res.writeHead(200, { ...corsHeaders(), 'Content-Type': mime });
      res.end(data);
    });
    return;
  }

  // Normalizar barra final en rutas de admin (/admin/ -> /admin) para que assets relativos resuelvan siempre desde la raíz
  if (reqPath === '/admin/' || reqPath === '/account/' || reqPath === '/suscripcion/' || reqPath === '/suscripciones/') {
    const qIdx = (req.url || '').indexOf('?');
    const rawSearch = qIdx >= 0 ? req.url.slice(qIdx) : '';
    const cleanTarget = reqPath.slice(0, -1) + rawSearch;
    res.writeHead(302, { ...corsHeaders(), Location: cleanTarget });
    res.end();
    return;
  }

  // ── Panel de Administración independiente (admin.html) ──
  const ext = path.extname(reqPath);
  const isAdminHtmlRoute =
    reqPath === '/admin' ||
    reqPath === '/admin.html' ||
    reqPath === '/account' ||
    reqPath === '/suscripcion' ||
    reqPath === '/suscripciones' ||
    (isAdminDomain && (reqPath === '/' || !ext));

  if (isAdminHtmlRoute) {
    serveHtmlFile(res, path.join(ROOT_DIR, 'admin.html'), reqPath);
    return;
  }

  // ── Aplicación de tienda (app.capfit.store, dominios de tiendas y subdominios) ──
  const filePath = path.join(ROOT_DIR, reqPath === '/' ? 'index.html' : reqPath);
  if (!filePath.startsWith(ROOT_DIR)) { res.writeHead(403); res.end('Forbidden'); return; }

  fs.readFile(filePath, (err, data) => {
    if (err) {
      // Si la ruta no tiene extensión (o es /404, /app, /shop, /shpo, /blog), servimos index.html para que el router de la tienda muestre la vista
      if (!ext || reqPath === '/404' || reqPath === '/app' || reqPath === '/shop' || reqPath === '/shpo' || reqPath === '/blog') {
        serveHtmlFile(res, path.join(ROOT_DIR, 'index.html'), reqPath);
        return;
      }

      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end('404: ' + reqPath);
      return;
    }
    const mime = MIME[path.extname(filePath)] || 'application/octet-stream';
    res.writeHead(200, { ...corsHeaders(), 'Content-Type': mime });
    res.end(data);
  });
}

module.exports = {
  handleStaticRequest
};
