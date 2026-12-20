import type { Request, Response, NextFunction } from 'express'
import { getTierConfig, type Tier } from '../lib/tiers'

type Gate = 'dataset:export' | 'dataset:jsonl' | 'metadata:events'
export function tierGate(gate: Gate) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const tier = ((req as any).tier || 'free') as Tier
    const config = getTierConfig(tier)
    const allowed =
      gate === 'dataset:export' ? config.datasetExportFormats.length > 0 :
      gate === 'dataset:jsonl' ? config.datasetExportFormats.includes('jsonl') :
      gate === 'metadata:events' ? config.canAccessMetadataEvents : false
    if (!allowed) {
      const requiredTier = gate === 'metadata:events' || gate === 'dataset:jsonl' ? 'enterprise' : 'pro'
      res.status(403).json({ error: 'Upgrade required', current_tier: tier, required_tier: requiredTier, feature: gate })
      return
    }
    next()
  }
}
