const ISO_COUNTRY = /^[A-Z]{2}$/
const ISO_SUBDIVISION = /^[A-Z]{2}-[A-Z0-9]{1,3}$/

function parseIPv4(value) {
  const parts = value.split('.')
  if (parts.length !== 4) throw new Error('Invalid IPv4 address')
  const nums = parts.map(part => {
    if (!/^\d{1,3}$/.test(part)) throw new Error('Invalid IPv4 address')
    const n = Number(part)
    if (n < 0 || n > 255) throw new Error('Invalid IPv4 address')
    return n
  })
  return { family: 4, bits: 32, value: nums.reduce((n, part) => (n << 8n) | BigInt(part), 0n) }
}

export function parseIpAddress(raw) {
  const value = String(raw || '').trim().toLowerCase().split('%')[0]
  if (!value || value.length > 64) throw new Error('Invalid IP address')
  if (value.startsWith('::ffff:') && value.slice(7).includes('.')) return parseIPv4(value.slice(7))
  if (!value.includes(':')) return parseIPv4(value)

  let source = value
  if (source.includes('.')) {
    const splitAt = source.lastIndexOf(':')
    if (splitAt < 0) throw new Error('Invalid IPv6 address')
    const v4 = parseIPv4(source.slice(splitAt + 1)).value
    const high = Number((v4 >> 16n) & 0xffffn).toString(16)
    const low = Number(v4 & 0xffffn).toString(16)
    source = source.slice(0, splitAt + 1) + high + ':' + low
  }
  if ((source.match(/::/g) || []).length > 1) throw new Error('Invalid IPv6 address')
  const halves = source.split('::')
  const parseHalf = text => text ? text.split(':').map(part => {
    if (!/^[0-9a-f]{1,4}$/.test(part)) throw new Error('Invalid IPv6 address')
    return Number.parseInt(part, 16)
  }) : []
  const left = parseHalf(halves[0])
  const right = halves.length === 2 ? parseHalf(halves[1]) : []
  let groups
  if (halves.length === 2) {
    const zeros = 8 - left.length - right.length
    if (zeros < 1) throw new Error('Invalid IPv6 address')
    groups = [...left, ...Array(zeros).fill(0), ...right]
  } else {
    groups = left
    if (groups.length !== 8) throw new Error('Invalid IPv6 address')
  }
  if (groups.length !== 8) throw new Error('Invalid IPv6 address')
  const result = groups.reduce((n, part) => (n << 16n) | BigInt(part), 0n)
  return { family: 6, bits: 128, value: result }
}

export function parseCidr(raw) {
  const input = String(raw || '').trim()
  const pieces = input.split('/')
  if (pieces.length > 2) throw new Error('Invalid CIDR')
  const address = parseIpAddress(pieces[0])
  const prefix = pieces.length === 2 ? Number(pieces[1]) : address.bits
  if (!Number.isInteger(prefix) || prefix < 0 || prefix > address.bits) throw new Error('Invalid CIDR prefix')
  return { family: address.family, bits: address.bits, prefix, network: address.value >> BigInt(address.bits - prefix) }
}

export function cidrContains(cidr, ip) {
  try {
    const net = parseCidr(cidr)
    const address = parseIpAddress(ip)
    return net.family === address.family &&
      (address.value >> BigInt(address.bits - net.prefix)) === net.network
  } catch {
    return false
  }
}

function validDate(value, field) {
  if (value == null || value === '') return null
  const date = new Date(value)
  if (!Number.isFinite(date.getTime())) throw new Error('Invalid ' + field)
  return date.toISOString()
}

function normalizeCodes(values, pattern, max, field) {
  if (!Array.isArray(values) || values.length > max) throw new Error('Invalid ' + field)
  const result = [...new Set(values.map(value => String(value).trim().toUpperCase()))]
  if (result.some(value => !pattern.test(value))) throw new Error('Invalid ' + field)
  return result
}

export function normalizeAiEnginePolicy(input, previous = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Policy must be an object')
  const scope = input.maintenance_scope ?? previous.maintenance_scope ?? 'all'
  const geoMode = input.geo_mode ?? previous.geo_mode ?? 'disabled'
  if (!['website', 'api', 'all'].includes(scope)) throw new Error('Invalid maintenance scope')
  if (!['disabled', 'blocklist', 'allowlist'].includes(geoMode)) throw new Error('Invalid regional access mode')
  const startsAt = validDate(Object.prototype.hasOwnProperty.call(input, 'starts_at') ? input.starts_at : previous.starts_at, 'maintenance start time')
  const endsAt = validDate(Object.prototype.hasOwnProperty.call(input, 'ends_at') ? input.ends_at : previous.ends_at, 'maintenance end time')
  if (startsAt && endsAt && new Date(endsAt) <= new Date(startsAt)) throw new Error('Maintenance end must be after its start')
  const message = String(input.maintenance_message ?? previous.maintenance_message ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 500)
  if (message.length < 3) throw new Error('Maintenance message must be at least 3 characters')
  const blockedCountries = normalizeCodes(input.blocked_countries ?? previous.blocked_countries ?? [], ISO_COUNTRY, 250, 'blocked countries')
  const allowedCountries = normalizeCodes(input.allowed_countries ?? previous.allowed_countries ?? [], ISO_COUNTRY, 250, 'allowed countries')
  const blockedSubdivisions = normalizeCodes(input.blocked_subdivisions ?? previous.blocked_subdivisions ?? [], ISO_SUBDIVISION, 500, 'blocked subdivisions')
  const allowedSubdivisions = normalizeCodes(input.allowed_subdivisions ?? previous.allowed_subdivisions ?? [], ISO_SUBDIVISION, 500, 'allowed subdivisions')
  const rawRules = input.ip_rules ?? previous.ip_rules ?? []
  if (!Array.isArray(rawRules) || rawRules.length > 300) throw new Error('Too many IP rules')
  const ipRules = rawRules.map(rule => {
    if (!rule || typeof rule !== 'object' || !['block', 'allow'].includes(rule.action)) throw new Error('Invalid IP rule')
    const cidr = String(rule.cidr || '').trim()
    parseCidr(cidr)
    return { cidr, action: rule.action, expires_at: validDate(rule.expires_at, 'IP rule expiry') }
  })
  const bypass = previous.operator_bypass_cidrs ?? []
  if (!Array.isArray(bypass) || bypass.some(item => { try { parseCidr(item); return false } catch { return true } })) throw new Error('Existing operator bypass policy is invalid')
  const revision = Number(previous.revision || 0)
  return {
    maintenance_enabled: input.maintenance_enabled === undefined ? previous.maintenance_enabled === true : input.maintenance_enabled === true,
    maintenance_scope: scope,
    maintenance_message: message,
    starts_at: startsAt,
    ends_at: endsAt,
    geo_mode: geoMode,
    blocked_countries: blockedCountries,
    allowed_countries: allowedCountries,
    blocked_subdivisions: blockedSubdivisions,
    allowed_subdivisions: allowedSubdivisions,
    ip_rules: ipRules,
    operator_bypass_cidrs: bypass,
    preview_only: input.preview_only === undefined ? previous.preview_only === true : input.preview_only === true,
    revision
  }
}

export function evaluateAiEnginePolicy(policy, sample, now = Date.now(), options = {}) {
  if (policy?.preview_only === true && options.simulation !== true) {
    return { decision: 'allow', reason: 'preview_only' }
  }
  const country = String(sample?.country || '').trim().toUpperCase()
  const subdivision = String(sample?.subdivision || '').trim().toUpperCase()
  const ip = String(sample?.ip || '').trim()
  const notExpired = value => !value || new Date(value).getTime() > now
  const bypass = (policy.operator_bypass_cidrs || []).some(cidr => ip && cidrContains(cidr, ip))
  if (bypass) return { decision: 'allow', reason: 'operator_bypass' }

  const ipRules = (policy.ip_rules || []).filter(rule => notExpired(rule.expires_at) && ip && cidrContains(rule.cidr, ip))
  if (ipRules.some(rule => rule.action === 'block')) return { decision: 'block', reason: 'ip_rule' }
  const ipAllowed = ipRules.some(rule => rule.action === 'allow')

  const countryBlocked = (policy.blocked_countries || []).includes(country)
  const subdivisionBlocked = (policy.blocked_subdivisions || []).includes(subdivision)
  const countryAllowed = (policy.allowed_countries || []).includes(country)
  const subdivisionAllowed = (policy.allowed_subdivisions || []).includes(subdivision)

  const geoAvailable = sample?.geoAvailable !== false
  if (!ipAllowed && geoAvailable && policy.geo_mode === 'blocklist' && (countryBlocked || subdivisionBlocked)) {
    return { decision: 'block', reason: countryBlocked ? 'country_blocklist' : 'subdivision_blocklist' }
  }
  if (!ipAllowed && policy.geo_mode === 'allowlist' && !geoAvailable) return { decision: 'block', reason: 'geo_unavailable' }
  if (!ipAllowed && geoAvailable && policy.geo_mode === 'allowlist' && !(countryAllowed || subdivisionAllowed)) {
    return { decision: 'block', reason: 'not_in_allowlist' }
  }
  const requestedScope = sample?.scope === 'api' ? 'api' : 'website'
  const scopeMatches = policy.maintenance_scope === 'all' || policy.maintenance_scope === requestedScope
  const hasStarted = !policy.starts_at || new Date(policy.starts_at).getTime() <= now
  const hasNotEnded = !policy.ends_at || new Date(policy.ends_at).getTime() > now
  if (policy.maintenance_enabled && scopeMatches && hasStarted && hasNotEnded) {
    return { decision: 'maintenance', reason: 'maintenance', message: policy.maintenance_message, scope: policy.maintenance_scope }
  }
  if (ipAllowed) return { decision: 'allow', reason: 'ip_allow_rule' }
  return { decision: 'allow', reason: 'policy_permitted' }
}
