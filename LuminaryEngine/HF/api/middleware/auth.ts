/**
 * API Key Authentication Middleware (Hugging Face deployment).
 * Production fails closed when keys are missing. Anonymous access is only
 * available when explicitly enabled outside production.
 */
import type { Request, Response, NextFunction } from 'express'
import { createHash, timingSafeEqual } from 'crypto'
import { getTierConfig, resolveTier } from '../lib/tiers'

function getValidKeys(): string[] | null {
  const multi = process.env.GODMODE_API_KEYS
  if (multi) {
    const keys = multi.split(',').map(k => k.trim()).filter(Boolean)
    if (keys.length > 0) return keys
  }
  const single = process.env.GODMODE_API_KEY
  return single ? [single.trim()].filter(Boolean) : null
}

export function safeEqual(a: string, b: string): boolean {
  const left = createHash('sha256').update(a).digest()
  const right = createHash('sha256').update(b).digest()
  return timingSafeEqual(left, right)
}

function keyId(key: string): string {
  return createHash('sha256').update(key).digest('hex').slice(0, 24)
}

export function apiKeyAuth(req: Request, res: Response, next: NextFunction): void {
  const validKeys = getValidKeys()
  if (!validKeys) {
    if (process.env.NODE_ENV === 'production' || process.env.ALLOW_ANONYMOUS_API !== 'true') {
      res.status(503).json({ error: 'API authentication is not configured.' })
      return
    }
    ;(req as any).apiKeyId = 'anonymous'
    ;(req as any).tier = 'free'
    ;(req as any).tierConfig = getTierConfig('free')
    next()
    return
  }

  const authHeader = req.headers.authorization || ''
  if (!authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Missing or invalid Authorization header. Use: Bearer <your-api-key>' })
    return
  }
  const key = authHeader.slice(7).trim()
  if (!key || !validKeys.some(valid => safeEqual(key, valid))) {
    res.status(403).json({ error: 'Invalid API key' })
    return
  }

  ;(req as any).apiKeyId = keyId(key)
  const tier = resolveTier(key)
  ;(req as any).tier = tier
  ;(req as any).tierConfig = getTierConfig(tier)
  next()
}
