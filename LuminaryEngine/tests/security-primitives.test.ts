import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { safeEqual } from '../HF/api/middleware/auth'
import { getTierConfig } from '../HF/api/lib/tiers'

describe('API security primitives', () => {
  it('compares API keys consistently without length-based early exits', () => {
    assert.equal(safeEqual('alpha-secret', 'alpha-secret'), true)
    assert.equal(safeEqual('alpha-secret', 'beta-secret'), false)
    assert.equal(safeEqual('short', 'longer-value'), false)
  })

  it('keeps export and event-log privileges tiered', () => {
    assert.deepEqual(getTierConfig('free').datasetExportFormats, [])
    assert.equal(getTierConfig('free').canAccessMetadataEvents, false)
    assert.deepEqual(getTierConfig('pro').datasetExportFormats, ['json'])
    assert.equal(getTierConfig('enterprise').canAccessMetadataEvents, true)
  })
})
