/**
 * CAPFIT — Rutas de Proxy de IA (Anthropic, GPT Image Edit y fal.ai Queue)
 */

const StoreManager = require('../store-manager');
const { readBody, corsHeaders, proxyRequest, httpsReq, getClientIp, logRequest } = require('../http/utils');
const { aiRateLimiter, isAuthorizedClient } = require('../http/rate-limiter');

// Subir data URI al storage de fal.ai y obtener URL pública
async function uploadDataURItoFal(dataURI, falKey) {
  const match = dataURI.match(/^data:([^;]+);base64,(.+)$/);
  if (!match) throw new Error('Formato imagen inválido');
  const mimeType = match[1];
  const buffer   = Buffer.from(match[2], 'base64');
  const ext = mimeType.includes('png') ? '.png' : mimeType.includes('webp') ? '.webp' : '.jpg';
  const fileName = 'upload_' + Date.now() + '_' + Math.random().toString(36).substring(2, 8) + ext;
  const initBody = Buffer.from(JSON.stringify({
    file_name: fileName,
    content_type: mimeType,
    file_size: buffer.length
  }));
  const init = await httpsReq('rest.alpha.fal.ai', '/storage/upload/initiate', 'POST', {
    'Authorization': 'Key ' + falKey,
    'Content-Type':  'application/json',
    'Content-Length': initBody.length,
  }, initBody);
  if (init.status !== 200) {
    const errText = init.body ? init.body.toString() : String(init.status);
    throw new Error('Fal storage upload initiate falló: ' + errText);
  }
  const { upload_url, file_url } = init.json();
  const u = new URL(upload_url);
  const putRes = await httpsReq(u.hostname, u.pathname + u.search, 'PUT', {
    'Content-Type': mimeType,
    'Content-Length': buffer.length,
  }, buffer);
  if (putRes.status < 200 || putRes.status >= 300) {
    throw new Error('Fal storage upload PUT falló: ' + putRes.status);
  }
  return file_url;
}

function enforceAiClientAndRateLimit(req, res, endpoint, startTime, currentStore) {
  if (!isAuthorizedClient(req)) {
    logRequest(endpoint, 403, Date.now() - startTime, currentStore.id, 'unauthorized-client-call');
    res.writeHead(403, { ...corsHeaders(req), 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ error: 'Acceso no autorizado. Las solicitudes deben originarse desde la aplicación.' }));
    return false;
  }

  const clientIp = getClientIp(req);
  const rl = aiRateLimiter.check(clientIp);
  if (!rl.allowed) {
    const retrySec = Math.ceil(rl.resetInMs / 1000);
    logRequest(endpoint, 429, Date.now() - startTime, currentStore.id, 'rate-limit');
    res.writeHead(429, {
      ...corsHeaders(req),
      'Content-Type': 'application/json; charset=utf-8',
      'Retry-After': String(retrySec)
    });
    res.end(JSON.stringify({
      error: 'Demasiadas solicitudes. Por favor esperá un momento antes de volver a intentar.',
      retryAfterSeconds: retrySec
    }));
    return false;
  }

  return true;
}

async function handleAiRoutes({ req, res, reqPath, qs, currentStore }) {
  // ── /api/anthropic ──────────────────────────────────────
  if (reqPath === '/api/anthropic') {
    const startTime = Date.now();
    if (!enforceAiClientAndRateLimit(req, res, '/api/anthropic', startTime, currentStore)) return true;

    const apiKey = process.env.ANTHROPIC_KEY || '';
    if (!apiKey) {
      logRequest('/api/anthropic', 500, Date.now() - startTime, currentStore.id, 'missing-anthropic-key');
      res.writeHead(500, corsHeaders(req));
      res.end(JSON.stringify({ error: 'ANTHROPIC_KEY no configurada en .env' }));
      return true;
    }

    try {
      const body = await readBody(req);
      proxyRequest('api.anthropic.com', '/v1/messages', 'POST', {
        'Content-Type':      'application/json',
        'anthropic-version': '2023-06-01',
        'x-api-key':         apiKey,
        'Content-Length':    Buffer.byteLength(body),
      }, body, res, (statusCode) => {
        logRequest('/api/anthropic', statusCode, Date.now() - startTime, currentStore.id);
      });
    } catch (e) {
      const status = e.statusCode === 413 ? 413 : 500;
      logRequest('/api/anthropic', status, Date.now() - startTime, currentStore.id, e.message);
      res.writeHead(status, corsHeaders(req));
      res.end(JSON.stringify({ error: e.message }));
    }
    return true;
  }

  // ── /api/gpt/edit → fal.ai con modelo openai/gpt-image-2.5 y fallback a gpt-image-2 ────
  if (reqPath === '/api/gpt/edit') {
    const startTime = Date.now();
    if (!enforceAiClientAndRateLimit(req, res, '/api/gpt/edit', startTime, currentStore)) return true;

    const falKey = process.env.FAL_KEY || '';
    if (!falKey) {
      logRequest('/api/gpt/edit', 500, Date.now() - startTime, currentStore.id, 'missing-fal-key');
      res.writeHead(500, corsHeaders(req));
      res.end(JSON.stringify({ error: 'FAL_KEY no configurada en variables de entorno' }));
      return true;
    }

    // Lectura y validación de body (máximo 6MB)
    let payload;
    try {
      const rawBody = await readBody(req);
      try {
        payload = JSON.parse(rawBody.toString());
      } catch (parseErr) {
        logRequest('/api/gpt/edit', 400, Date.now() - startTime, currentStore.id, 'invalid-json');
        res.writeHead(400, corsHeaders(req));
        res.end(JSON.stringify({ error: 'JSON inválido en el cuerpo de la solicitud: ' + parseErr.message }));
        return true;
      }
    } catch (bodyErr) {
      const status = bodyErr.statusCode === 413 ? 413 : 400;
      logRequest('/api/gpt/edit', status, Date.now() - startTime, currentStore.id, 'body-size-error');
      res.writeHead(status, { ...corsHeaders(req), 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: bodyErr.message || 'Error al procesar el cuerpo de la solicitud' }));
      return true;
    }

    // Validación de campos requeridos (sin descontar cuota si es inválido)
    if (!payload.image_urls || !Array.isArray(payload.image_urls) || payload.image_urls.length === 0 || payload.image_urls.some(img => !img || typeof img !== 'string')) {
      logRequest('/api/gpt/edit', 400, Date.now() - startTime, currentStore.id, 'missing-images');
      res.writeHead(400, corsHeaders(req));
      res.end(JSON.stringify({ error: 'image_urls es requerido y debe ser un arreglo de imágenes válido' }));
      return true;
    }

    // Convertir imágenes base64 a URLs públicas de fal storage
    let publicImageUrls;
    try {
      publicImageUrls = await Promise.all(
        payload.image_urls.map(async (img) => {
          if (typeof img === 'string' && img.startsWith('data:')) {
            return await uploadDataURItoFal(img, falKey);
          }
          return img;
        })
      );
    } catch (uploadErr) {
      logRequest('/api/gpt/edit', 400, Date.now() - startTime, currentStore.id, 'storage-upload-failed');
      res.writeHead(400, corsHeaders(req));
      res.end(JSON.stringify({ error: 'Error al subir imágenes al almacenamiento de IA: ' + uploadErr.message }));
      return true;
    }

    // Verificación y descuento previo de cuota
    const quotaCheck = StoreManager.checkAndDeductAiCredit(currentStore.id);
    if (!quotaCheck.ok) {
      logRequest('/api/gpt/edit', 429, Date.now() - startTime, currentStore.id, 'quota-exceeded');
      res.writeHead(429, { ...corsHeaders(req), 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({
        error: quotaCheck.message,
        code: 'MONTHLY_AI_LIMIT_REACHED',
        store: currentStore.name,
        subdomain: currentStore.subdomain,
        limit: quotaCheck.limit,
        used: quotaCheck.used,
        remaining: 0
      }));
      return true;
    }

    let creditDeducted = true;

    try {
      const primaryRoute = (payload.model_route || 'openai/gpt-image-2.5/sunburst/edit').replace(/^\//, '');
      const fallbackRoute = (payload.fallback_route || 'openai/gpt-image-2/edit').replace(/^\//, '');

      const primaryPayload = {
        prompt: payload.prompt,
        image_urls: publicImageUrls,
        quality: payload.quality || 'medium',
        image_size: payload.image_size || 'auto',
        output_compression: payload.output_compression !== undefined ? payload.output_compression : 80,
        output_format: payload.output_format || 'jpeg',
      };
      const primaryBuffer = Buffer.from(JSON.stringify(primaryPayload));

      let falRes = await httpsReq('fal.run', '/' + primaryRoute, 'POST', {
        'Content-Type':   'application/json',
        'Authorization':  'Key ' + falKey,
        'Content-Length': primaryBuffer.length,
      }, primaryBuffer);

      const bodyStr = falRes.body ? falRes.body.toString() : '';
      const is404 = falRes.status === 404;
      const isModelNotFound = falRes.status === 400 && /model[_\s-]?not[_\s-]?found|invalid[_\s-]?model|unknown[_\s-]?model/i.test(bodyStr);
      const isAvailabilityError = (falRes.status === 503 || falRes.status === 422 || falRes.status === 502) &&
        /model|unavailable|not found|does not exist/i.test(bodyStr);

      if (is404 || isModelNotFound || isAvailabilityError) {
        const fallbackPayload = {
          prompt: payload.prompt,
          image_urls: publicImageUrls,
          quality: 'low',
          image_size: 'square',
          output_format: payload.output_format || 'jpeg',
        };
        const fallbackBuffer = Buffer.from(JSON.stringify(fallbackPayload));

        falRes = await httpsReq('fal.run', '/' + fallbackRoute, 'POST', {
          'Content-Type':   'application/json',
          'Authorization':  'Key ' + falKey,
          'Content-Length': fallbackBuffer.length,
        }, fallbackBuffer);
      }

      // Regla de cuota: descontar SOLO si fal.ai respondió status 200 (éxito).
      if (falRes.status === 200) {
        logRequest('/api/gpt/edit', 200, Date.now() - startTime, currentStore.id);
      } else {
        if (creditDeducted && typeof StoreManager.refundAiCredit === 'function') {
          StoreManager.refundAiCredit(currentStore.id);
          creditDeducted = false;
        }
        logRequest('/api/gpt/edit', falRes.status, Date.now() - startTime, currentStore.id, 'quota-refunded');
      }

      const outHeaders = { ...corsHeaders(req) };
      if (falRes.headers && falRes.headers['content-type']) {
        outHeaders['Content-Type'] = falRes.headers['content-type'];
      } else {
        outHeaders['Content-Type'] = 'application/json';
      }

      res.writeHead(falRes.status, outHeaders);
      res.end(falRes.body);
    } catch (e) {
      if (creditDeducted && typeof StoreManager.refundAiCredit === 'function') {
        StoreManager.refundAiCredit(currentStore.id);
        creditDeducted = false;
      }
      logRequest('/api/gpt/edit', 500, Date.now() - startTime, currentStore.id, 'network-or-execution-error');
      res.writeHead(500, corsHeaders(req));
      res.end(JSON.stringify({ error: e.message }));
    }
    return true;
  }

  // ── /api/fal/submit ─────────────────────────────────────
  if (reqPath === '/api/fal/submit') {
    const startTime = Date.now();
    if (!enforceAiClientAndRateLimit(req, res, '/api/fal/submit', startTime, currentStore)) return true;

    const falKey = process.env.FAL_KEY || '';
    const model = qs.model || 'fal-ai/fashn/tryon/v1.5';

    if (!falKey) {
      logRequest('/api/fal/submit', 500, Date.now() - startTime, currentStore.id, 'missing-fal-key');
      res.writeHead(500, corsHeaders(req));
      res.end(JSON.stringify({ error: 'FAL_KEY no configurada en variables de entorno' }));
      return true;
    }

    let payload;
    try {
      const rawBody = await readBody(req);
      try {
        payload = JSON.parse(rawBody.toString());
      } catch (parseErr) {
        logRequest('/api/fal/submit', 400, Date.now() - startTime, currentStore.id, 'invalid-json');
        res.writeHead(400, corsHeaders(req));
        res.end(JSON.stringify({ error: 'JSON inválido en el cuerpo de la solicitud: ' + parseErr.message }));
        return true;
      }
    } catch (bodyErr) {
      const status = bodyErr.statusCode === 413 ? 413 : 400;
      logRequest('/api/fal/submit', status, Date.now() - startTime, currentStore.id, 'body-size-error');
      res.writeHead(status, { ...corsHeaders(req), 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: bodyErr.message || 'Error al procesar el cuerpo de la solicitud' }));
      return true;
    }

    if (!payload.model_image || !payload.garment_image) {
      logRequest('/api/fal/submit', 400, Date.now() - startTime, currentStore.id, 'missing-images');
      res.writeHead(400, corsHeaders(req));
      res.end(JSON.stringify({ error: 'model_image y garment_image son requeridos' }));
      return true;
    }

    try {
      const [personURL, garmentURL] = await Promise.all([
        (typeof payload.model_image === 'string' && payload.model_image.startsWith('data:'))
          ? uploadDataURItoFal(payload.model_image, falKey)
          : payload.model_image,
        (typeof payload.garment_image === 'string' && payload.garment_image.startsWith('data:'))
          ? uploadDataURItoFal(payload.garment_image, falKey)
          : payload.garment_image,
      ]);
      payload.model_image = personURL;
      payload.garment_image = garmentURL;
    } catch (uploadErr) {
      logRequest('/api/fal/submit', 400, Date.now() - startTime, currentStore.id, 'storage-upload-failed');
      res.writeHead(400, corsHeaders(req));
      res.end(JSON.stringify({ error: 'Error al subir imágenes al almacenamiento de IA: ' + uploadErr.message }));
      return true;
    }

    const quotaCheck = StoreManager.checkAndDeductAiCredit(currentStore.id);
    if (!quotaCheck.ok) {
      logRequest('/api/fal/submit', 429, Date.now() - startTime, currentStore.id, 'quota-exceeded');
      res.writeHead(429, { ...corsHeaders(req), 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({
        error: quotaCheck.message,
        code: 'MONTHLY_AI_LIMIT_REACHED',
        store: currentStore.name,
        subdomain: currentStore.subdomain,
        limit: quotaCheck.limit,
        used: quotaCheck.used,
        remaining: 0
      }));
      return true;
    }

    let creditDeducted = true;

    try {
      const newBody = Buffer.from(JSON.stringify(payload));
      const falRes = await httpsReq('queue.fal.run', '/' + model, 'POST', {
        'Content-Type':   'application/json',
        'Content-Length': newBody.length,
        'Authorization':  'Key ' + falKey,
      }, newBody);

      if (falRes.status === 200 || falRes.status === 201) {
        logRequest('/api/fal/submit', falRes.status, Date.now() - startTime, currentStore.id);
      } else {
        if (creditDeducted && typeof StoreManager.refundAiCredit === 'function') {
          StoreManager.refundAiCredit(currentStore.id);
          creditDeducted = false;
        }
        logRequest('/api/fal/submit', falRes.status, Date.now() - startTime, currentStore.id, 'quota-refunded');
      }

      const outHeaders = { ...corsHeaders(req) };
      if (falRes.headers && falRes.headers['content-type']) {
        outHeaders['Content-Type'] = falRes.headers['content-type'];
      } else {
        outHeaders['Content-Type'] = 'application/json';
      }

      res.writeHead(falRes.status, outHeaders);
      res.end(falRes.body);
    } catch (e) {
      if (creditDeducted && typeof StoreManager.refundAiCredit === 'function') {
        StoreManager.refundAiCredit(currentStore.id);
        creditDeducted = false;
      }
      logRequest('/api/fal/submit', 500, Date.now() - startTime, currentStore.id, 'network-or-execution-error');
      res.writeHead(500, corsHeaders(req));
      res.end(JSON.stringify({ error: e.message }));
    }
    return true;
  }

  // ── /api/fal/status ─────────────────────────────────────
  if (reqPath === '/api/fal/status') {
    const startTime = Date.now();
    const falKey = process.env.FAL_KEY || '';
    const model  = qs.model  || 'fal-ai/fashn/tryon/v1.5';
    const reqId  = qs.reqId  || '';
    try {
      proxyRequest('queue.fal.run', '/' + model + '/requests/' + reqId + '/status', 'GET', {
        'Authorization': 'Key ' + falKey,
      }, null, res, (status) => {
        logRequest('/api/fal/status', status, Date.now() - startTime, currentStore.id);
      });
    } catch (e) {
      logRequest('/api/fal/status', 500, Date.now() - startTime, currentStore.id);
      res.writeHead(500, corsHeaders(req));
      res.end(JSON.stringify({ error: e.message }));
    }
    return true;
  }

  // ── /api/fal/result ─────────────────────────────────────
  if (reqPath === '/api/fal/result') {
    const startTime = Date.now();
    const falKey = process.env.FAL_KEY || '';
    const model  = qs.model || 'fal-ai/fashn/tryon/v1.5';
    const reqId  = qs.reqId || '';
    try {
      proxyRequest('queue.fal.run', '/' + model + '/requests/' + reqId, 'GET', {
        'Authorization': 'Key ' + falKey,
      }, null, res, (status) => {
        logRequest('/api/fal/result', status, Date.now() - startTime, currentStore.id);
      });
    } catch (e) {
      logRequest('/api/fal/result', 500, Date.now() - startTime, currentStore.id);
      res.writeHead(500, corsHeaders(req));
      res.end(JSON.stringify({ error: e.message }));
    }
    return true;
  }

  return false;
}

module.exports = {
  handleAiRoutes,
  uploadDataURItoFal
};
