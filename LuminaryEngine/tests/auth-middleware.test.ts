import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { apiKeyAuth, safeEqual } from '../HF/api/middleware/auth'
import { tierGate } from '../HF/api/middleware/tierGate'

function responseHarness() {
  const state: { status?: number; body?: unknown; continued?: boolean } = {}
  const res = {
    status(code: number) { state.status = code; return this },
    json(body: unknown) { state.body = body; return this },
  }
  return { state, res }
}

describe('HF API auth and tier gates', () => {
  it('fails closed in production when no API keys are configured', () => {
    const original = {
      NODE_ENV: (process.env as Record<string, string | undefined>)['NODE_ENV'],
      GODMODE_API_KEY: process.env.GODMODE_API_KEY,
      GODMODE_API_KEYS: process.env.GODMODE_API_KEYS,
      ALLOW_ANONYMOUS_API: process.env.ALLOW_ANONYMOUS_API,
    }
    try {
      (process.env as Record<string, string | undefined>)['NODE_ENV'] = 'production'
      delete process.env.GODMODE_API_KEY
      delete process.env.GODMODE_API_KEYS
      process.env.ALLOW_ANONYMOUS_API = 'true'
      const req: any = { headers: {} }
      const { state, res } = responseHarness()
      apiKeyAuth(req, res as any, () => { state.continued = true })
      assert.equal(state.status, 503)
      assert.equal(state.continued, undefined)
    } finally {
      for (const [key, value] of Object.entries(original)) {
        if (value === undefined) delete process.env[key]
        else process.env[key] = value
      }
    }
  })

  it('allows explicitly enabled anonymous mode only in development', () => {
    const original = {
      NODE_ENV: (process.env as Record<string, string | undefined>)['NODE_ENV'],
      GODMODE_API_KEY: process.env.GODMODE_API_KEY,
      GODMODE_API_KEYS: process.env.GODMODE_API_KEYS,
      ALLOW_ANONYMOUS_API: process.env.ALLOW_ANONYMOUS_API,
    }
    try {
      (process.env as Record<string, string | undefined>)['NODE_ENV'] = 'development'
      delete process.env.GODMODE_API_KEY
      delete process.env.GODMODE_API_KEYS
      process.env.ALLOW_ANONYMOUS_API = 'true'
      const req: any = { headers: {} }
      const { state, res } = responseHarness()
      apiKeyAuth(req, res as any, () => { state.continued = true })
      assert.equal(state.continued, true)
      assert.equal(req.apiKeyId, 'anonymous')
      assert.equal(req.tier, 'free')
    } finally {
      for (const [key, value] of Object.entries(original)) {
        if (value === undefined) delete process.env[key]
        else process.env[key] = value
      }
    }
  })

  it('uses fixed-length comparison for different secret lengths', () => {
    assert.equal(safeEqual('same-key', 'same-key'), true)
    assert.equal(safeEqual('same-key', 'other-key'), false)
    assert.equal(safeEqual('a', 'a much longer key'), false)
  })

  it('gates dataset exports and metadata events by tier', () => {
    const { state: denied, res: deniedRes } = responseHarness()
    tierGate('dataset:export')({ tier:'free' } as any, deniedRes as any, () => { denied.continued = true })
    assert.equal(denied.status, 403)
    const { state: allowed, res: allowedRes } = responseHarness()
    tierGate('dataset:export')({ tier:'pro' } as any, allowedRes as any, () => { allowed.continued = true })
    assert.equal(allowed.continued, true)
    const { state: enterprise, res: enterpriseRes } = responseHarness()
    tierGate('metadata:events')({ tier:'enterprise' } as any, enterpriseRes as any, () => { enterprise.continued = true })
    assert.equal(enterprise.continued, true)
  })
})
