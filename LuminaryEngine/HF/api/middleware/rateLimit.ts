/**
 * Rate Limiting Middleware
 *
 * In-memory rate limiter with three tiers:
 *   1. Total lifetime cap per key (default: 5) — hard cutoff for research preview
 *   2. Per-minute sliding window (default: 60)
 *   3. Per-day sliding window (default: 1000)
 *
 * Set RATE_LIMIT_TOTAL=0 to disable the lifetime cap.
 *
 * Designed for a research preview — not a production-grade limiter.
 * For production, use Redis-backed rate limiting.
 */

import type { Request, Response, NextFunction } from 'express'

interface RateBucket {
  totalRequests: number       // lifetime count (never resets)
  minuteRequests: number[]    // timestamps of requests in current window
  dayRequests: number[]
}

const TOTAL_LIMIT = parseInt(process.env.RATE_LIMIT_TOTAL || '5', 10)
const MINUTE_LIMIT = parseInt(process.env.RATE_LIMIT_PER_MINUTE || '60', 10)
const DAY_LIMIT = parseInt(process.env.RATE_LIMIT_PER_DAY || '1000', 10)
const MINUTE_MS = 60 * 1000
const DAY_MS = 24 * 60 * 60 * 1000

const buckets = new Map<string, RateBucket>()

// Clean up stale sliding-window entries every 10 minutes
// (totalRequests never gets cleaned — it's a lifetime counter)
setInterval(() => {
  const now = Date.now()
  for (const [key, bucket] of buckets) {
    bucket.minuteRequests = bucket.minuteRequests.filter(t => now - t < MINUTE_MS)
    bucket.dayRequests = bucket.dayRequests.filter(t => now - t < DAY_MS)
    // Don't delete buckets that still have a total count — they need to stay blocked
  }
}, 10 * 60 * 1000)

export function rateLimit(req: Request, res: Response, next: NextFunction): void {
  const keyId = (req as any).apiKeyId || 'unknown'
  const tierLimits = (req as any).tierConfig?.rateLimit
  const totalLimit = tierLimits?.total ?? TOTAL_LIMIT
  const minuteLimit = tierLimits?.perMinute ?? MINUTE_LIMIT
  const dayLimit = tierLimits?.perDay ?? DAY_LIMIT
  const now = Date.now()

  if (!buckets.has(keyId)) {
    buckets.set(keyId, { totalRequests: 0, minuteRequests: [], dayRequests: [] })
  }

  const bucket = buckets.get(keyId)!

  // ── Check lifetime total cap (hard cutoff) ──────────────────────
  if (totalLimit > 0 && bucket.totalRequests >= totalLimit) {
    res.status(429).json({
      error: 'Request limit reached for this API key',
      limit: totalLimit,
      used: bucket.totalRequests,
      remaining: 0,
      note: 'This is a research preview with a limited number of requests per key. Contact the API host for more access.',
    })
    return
  }

  // Prune expired sliding-window timestamps
  bucket.minuteRequests = bucket.minuteRequests.filter(t => now - t < MINUTE_MS)
  bucket.dayRequests = bucket.dayRequests.filter(t => now - t < DAY_MS)

  // ── Check per-minute limit ──────────────────────────────────────
  if (bucket.minuteRequests.length >= minuteLimit) {
    const retryAfter = Math.ceil((bucket.minuteRequests[0] + MINUTE_MS - now) / 1000)
    res.status(429).json({
      error: 'Rate limit exceeded (per-minute)',
      limit: minuteLimit,
      window: '1 minute',
      retry_after_seconds: retryAfter,
    })
    return
  }

  // ── Check per-day limit ─────────────────────────────────────────
  if (bucket.dayRequests.length >= dayLimit) {
    const retryAfter = Math.ceil((bucket.dayRequests[0] + DAY_MS - now) / 1000)
    res.status(429).json({
      error: 'Rate limit exceeded (daily)',
      limit: dayLimit,
      window: '24 hours',
      retry_after_seconds: retryAfter,
    })
    return
  }

  // Record the request
  bucket.totalRequests++
  bucket.minuteRequests.push(now)
  bucket.dayRequests.push(now)

  // Set rate limit headers
  const totalRemaining = totalLimit > 0 ? totalLimit - bucket.totalRequests : Infinity
  res.setHeader('X-RateLimit-Limit-Total', totalLimit > 0 ? totalLimit : 'unlimited')
  res.setHeader('X-RateLimit-Remaining-Total', TOTAL_LIMIT > 0 ? totalRemaining : 'unlimited')
  res.setHeader('X-RateLimit-Limit-Minute', minuteLimit)
  res.setHeader('X-RateLimit-Remaining-Minute', minuteLimit - bucket.minuteRequests.length)
  res.setHeader('X-RateLimit-Limit-Day', dayLimit)
  res.setHeader('X-RateLimit-Remaining-Day', dayLimit - bucket.dayRequests.length)

  next()
}
