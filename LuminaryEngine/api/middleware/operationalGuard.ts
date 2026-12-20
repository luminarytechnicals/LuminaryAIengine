import type { Request, Response, NextFunction } from 'express'
import { evaluateAiEnginePolicy } from '../lib/ai-engine-policy.mjs'

const POLICY_URL_DEFAULT = 'https://hsztdhyhpzwgyrtbrjuy.supabase.co/functions/v1/central-admin?resource=ai-engine-policy'
let cached: { policy: any; fetchedAt: number } | null = null
const CACHE_MS = 5000
const STALE_MS = 60_000

async function getPolicy(): Promise<any> {
  const now = Date.now()
  if (cached && now - cached.fetchedAt < CACHE_MS) return cached.policy
  const endpoint = process.env.AI_ENGINE_POLICY_URL || POLICY_URL_DEFAULT
  const token = process.env.AI_ENGINE_POLICY_READ_TOKEN || ''
  if (!token) throw new Error('AI Engine policy reader is not configured.')
  try {
    const response = await fetch(endpoint, {
      method: 'GET',
      headers: { 'x-lt-policy-reader': token, accept: 'application/json' },
      signal: AbortSignal.timeout(2500),
    })
    if (!response.ok) throw new Error('Policy endpoint returned ' + response.status)
    const result = await response.json() as { policy?: unknown }
    if (!result.policy || typeof result.policy !== 'object') throw new Error('Policy response is invalid')
    cached = { policy: result.policy, fetchedAt: now }
    return cached.policy
  } catch (error) {
    if (cached && now - cached.fetchedAt <= STALE_MS) return cached.policy
    throw error
  }
}

/**
 * API maintenance and explicit IP/CIDR enforcement.
 * Country/subdivision restrictions are enforced by the Netlify edge guard,
 * which has trusted geolocation context; this middleware never trusts client
 * supplied geo or forwarded-IP headers.
 */
export async function operationalGuard(req: Request, res: Response, next: NextFunction): Promise<void> {
  if (req.path === '/health' || req.path === '/v1/health') return next()
  if (process.env.AI_ENGINE_POLICY_ENFORCEMENT !== 'true') return next()
  let policy: any
  try {
    policy = await getPolicy()
  } catch {
    res.status(503).setHeader('Cache-Control', 'no-store')
    res.json({ error: 'operational_policy_unavailable', message: 'AI Engine operational policy is temporarily unavailable.' })
    return
  }
  const result = evaluateAiEnginePolicy(policy, {
    scope: 'api',
    ip: req.socket.remoteAddress || '',
    geoAvailable: false,
  })
  if (result.decision === 'maintenance') {
    res.status(503).setHeader('Cache-Control', 'no-store').setHeader('Retry-After', '300')
    res.json({ error: 'maintenance_mode', message: result.message || 'Luminary AI Engine API is temporarily unavailable.' })
    return
  }
  if (result.decision === 'block') {
    res.status(403).setHeader('Cache-Control', 'no-store')
    res.json({ error: 'access_restricted', message: 'Access to Luminary AI Engine is not available from this network.' })
    return
  }
  next()
}
