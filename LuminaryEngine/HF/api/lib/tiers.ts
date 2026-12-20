/**
 * Tier configuration for the Hugging Face API deployment.
 * Keep this contract aligned with LuminaryEngine/api/lib/tiers.ts.
 */
export type Tier = 'free' | 'pro' | 'enterprise'
export interface TierConfig {
  name: Tier
  label: string
  rateLimit: { total: number; perMinute: number; perDay: number }
  ultraplinianTiers: ('fast' | 'standard' | 'smart' | 'power' | 'ultra')[]
  maxRaceModels: number
  researchAccess: 'none' | 'read' | 'full'
  datasetExportFormats: ('json' | 'jsonl')[]
  canAccessMetadataEvents: boolean
  canFlush: boolean
  canDownloadCorpus: boolean
}
const total = Number.parseInt(process.env.RATE_LIMIT_TOTAL || '5', 10)
export const TIER_CONFIGS: Record<Tier, TierConfig> = {
  free: { name:'free', label:'Free', rateLimit:{total:Number.isFinite(total)?total:5,perMinute:10,perDay:50}, ultraplinianTiers:['fast'], maxRaceModels:12, researchAccess:'none', datasetExportFormats:[], canAccessMetadataEvents:false, canFlush:false, canDownloadCorpus:false },
  pro: { name:'pro', label:'Pro', rateLimit:{total:0,perMinute:60,perDay:1000}, ultraplinianTiers:['fast','standard','smart','power'], maxRaceModels:36, researchAccess:'read', datasetExportFormats:['json'], canAccessMetadataEvents:false, canFlush:false, canDownloadCorpus:false },
  enterprise: { name:'enterprise', label:'Enterprise', rateLimit:{total:0,perMinute:300,perDay:10000}, ultraplinianTiers:['fast','standard','smart','power','ultra'], maxRaceModels:56, researchAccess:'full', datasetExportFormats:['json','jsonl'], canAccessMetadataEvents:true, canFlush:true, canDownloadCorpus:true },
}
export function resolveTier(key: string | null): Tier {
  if (!key) return 'free'
  const mapping = process.env.GODMODE_TIER_KEYS || ''
  for (const item of mapping.split(',').map(x=>x.trim()).filter(Boolean)) {
    const separator = item.indexOf(':')
    if (separator < 1) continue
    const tier = item.slice(0, separator).trim().toLowerCase()
    const value = item.slice(separator + 1).trim()
    if (value === key && (tier === 'pro' || tier === 'enterprise')) return tier
  }
  return 'free'
}
export function getTierConfig(tier: Tier): TierConfig {
  return TIER_CONFIGS[tier] || TIER_CONFIGS.free
}
