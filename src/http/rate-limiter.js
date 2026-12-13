/**
 * CAPFIT — Rate Limiter en Memoria y Validación de Cliente para Endpoints de IA
 *
 * LIMITACIÓN CONOCIDA: En funciones serverless efímeras se resetea ante cold starts.
 * Para multi-instancia en escala, la interfaz está lista para migrar a Upstash/Redis:
 *   const count = await redis.incr(`ratelimit:${ip}`);
 *   if (count === 1) await redis.expire(`ratelimit:${ip}`, 60);
 */

const aiRateLimiter = {
  windowMs: 60 * 1000,
  maxRequests: 10,
  hits: new Map(),

  check(ip) {
    const now = Date.now();
    const entry = this.hits.get(ip);
    if (this.hits.size > 2000) {
      for (const [k, v] of this.hits.entries()) {
        if (now > v.resetTime) this.hits.delete(k);
      }
    }
    if (!entry || now > entry.resetTime) {
      this.hits.set(ip, { count: 1, resetTime: now + this.windowMs });
      return { allowed: true, remaining: this.maxRequests - 1, resetInMs: this.windowMs };
    }
    if (entry.count >= this.maxRequests) {
      return { allowed: false, remaining: 0, resetInMs: Math.max(0, entry.resetTime - now) };
    }
    entry.count += 1;
    return { allowed: true, remaining: this.maxRequests - entry.count, resetInMs: Math.max(0, entry.resetTime - now) };
  }
};

function isAuthorizedClient(req) {
  const capfitClient = req.headers['x-capfit-client'];
  const requestedWith = req.headers['x-requested-with'];
  return capfitClient === 'capfit-web-v1' || requestedWith === 'XMLHttpRequest';
}

module.exports = {
  aiRateLimiter,
  isAuthorizedClient
};
