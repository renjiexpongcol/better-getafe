import { createHash } from 'node:crypto'

const incrementScript = "local n=redis.call('INCR',KEYS[1]); if n==1 then redis.call('EXPIRE',KEYS[1],ARGV[1]) end; return n"

export function createSharedRateLimiter({ redis, maxRequests = 60, windowSeconds = 60, namespace = 'getafe-pass:api:v1' }) {
  return async function rateLimit(req, res, next) {
    const fingerprint = createHash('sha256').update(String(req.ip || 'unknown')).digest('hex')
    const key = `${namespace}:${fingerprint}`
    try {
      const count = Number(await redis.eval(incrementScript, { keys: [key], arguments: [String(windowSeconds)] }))
      res.set('RateLimit-Limit', String(maxRequests))
      res.set('RateLimit-Remaining', String(Math.max(0, maxRequests - count)))
      if (count > maxRequests) return res.status(429).json({ code: 'RATE_LIMITED', error: 'Please wait before trying again.' })
      return next()
    } catch {
      return res.status(503).json({ code: 'DEPENDENCY_UNAVAILABLE', error: 'The service is temporarily unavailable.' })
    }
  }
}
