export type AiEngineDecision = { decision: 'allow'|'block'|'maintenance'; reason: string; message?: string; scope?: string }
export function parseIpAddress(value: string): { family: 4|6; bits: number; value: bigint }
export function parseCidr(value: string): { family: 4|6; bits: number; prefix: number; network: bigint }
export function cidrContains(cidr: string, ip: string): boolean
export function normalizeAiEnginePolicy(input: Record<string, unknown>, previous?: Record<string, unknown>): Record<string, any>
export function evaluateAiEnginePolicy(policy: Record<string, any>, sample: { country?: string; subdivision?: string; ip?: string; scope?: 'website'|'api'; geoAvailable?: boolean }, now?: number, options?: { simulation?: boolean }): AiEngineDecision
