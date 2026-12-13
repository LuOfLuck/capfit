/**
 * CAPFIT — Utilidades HTTP, CORS, Proxy HTTPS y Lectura Segura de Cuerpos
 */

const https = require('https');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js':   'application/javascript',
  '.css':  'text/css',
  '.json': 'application/json',
  '.png':  'image/png',
  '.jpg':  'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.glb':  'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.ico':  'image/x-icon',
  '.svg':  'image/svg+xml',
};

const MAX_BODY_BYTES = 6 * 1024 * 1024; // 6MB

function readBody(req, maxBytes = MAX_BODY_BYTES) {
  return new Promise((resolve, reject) => {
    const contentLength = parseInt(req.headers['content-length'], 10);
    if (!isNaN(contentLength) && contentLength > maxBytes) {
      const err = new Error('El tamaño de la solicitud excede el límite permitido (6MB).');
      err.statusCode = 413;
      return reject(err);
    }

    const chunks = [];
    let receivedBytes = 0;
    req.on('data', c => {
      receivedBytes += c.length;
      if (receivedBytes > maxBytes) {
        const err = new Error('El tamaño de la solicitud excede el límite permitido (6MB).');
        err.statusCode = 413;
        req.destroy();
        return reject(err);
      }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

async function readJsonBody(req, maxBytes = MAX_BODY_BYTES) {
  const raw = await readBody(req, maxBytes);
  return JSON.parse(raw.toString() || '{}');
}

function corsHeaders(req) {
  const allowed = process.env.ALLOWED_ORIGINS ? process.env.ALLOWED_ORIGINS.split(',').map(s => s.trim()) : null;
  const origin = (req && req.headers && req.headers.origin) ? req.headers.origin : null;
  let allowOrigin = '*';
  if (allowed && allowed.length > 0) {
    if (origin && (allowed.includes(origin) || allowed.includes('*'))) {
      allowOrigin = origin;
    } else if (allowed.includes('*')) {
      allowOrigin = '*';
    } else {
      allowOrigin = allowed[0];
    }
  }
  return {
    'Access-Control-Allow-Origin':  allowOrigin,
    'Access-Control-Allow-Methods': 'GET,POST,PUT,DELETE,OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type,Authorization,X-Store-Id,X-Store-Subdomain,X-Capfit-Client,X-Requested-With,X-Admin-Token,X-Auth-Token',
    'Vary': 'Origin',
  };
}

function sendJson(res, statusCode, data, req) {
  res.writeHead(statusCode, {
    ...corsHeaders(req),
    'Content-Type': 'application/json; charset=utf-8'
  });
  res.end(JSON.stringify(data));
}

function proxyRequest(targetHost, targetPath, method, headers, body, res, onStatus) {
  const proxyReq = https.request({ hostname: targetHost, path: targetPath, method, headers }, proxyRes => {
    if (typeof onStatus === 'function') onStatus(proxyRes.statusCode);
    const outHeaders = { ...corsHeaders() };
    if (proxyRes.headers['content-type']) outHeaders['Content-Type'] = proxyRes.headers['content-type'];
    res.writeHead(proxyRes.statusCode, outHeaders);
    proxyRes.pipe(res);
  });
  proxyReq.on('error', err => {
    if (typeof onStatus === 'function') onStatus(502);
    if (!res.headersSent) {
      res.writeHead(502, corsHeaders());
      res.end(JSON.stringify({ error: 'Proxy error: ' + err.message }));
    }
  });
  if (body && body.length > 0) proxyReq.write(body);
  proxyReq.end();
}

function httpsReq(hostname, targetPath, method, headers, body) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    const req = https.request({ hostname, path: targetPath, method, headers }, res => {
      res.on('data', c => chunks.push(c));
      res.on('end', () => resolve({
        status: res.statusCode,
        headers: res.headers,
        body: Buffer.concat(chunks),
        json() { return JSON.parse(this.body.toString()); }
      }));
    });
    req.on('error', reject);
    if (body && body.length > 0) req.write(body);
    req.end();
  });
}

function getClientIp(req) {
  const forwarded = req.headers['x-forwarded-for'];
  if (forwarded) return forwarded.split(',')[0].trim();
  return req.headers['x-real-ip'] || (req.socket && req.socket.remoteAddress) || '127.0.0.1';
}

function logRequest(endpoint, status, durationMs, storeId, extra = '') {
  const suffix = extra ? ` note="${extra}"` : '';
  console.log(`[REQ] endpoint=${endpoint} status=${status} duration=${durationMs}ms storeId=${storeId}${suffix}`);
}

module.exports = {
  MIME,
  MAX_BODY_BYTES,
  readBody,
  readJsonBody,
  corsHeaders,
  sendJson,
  proxyRequest,
  httpsReq,
  getClientIp,
  logRequest
};
