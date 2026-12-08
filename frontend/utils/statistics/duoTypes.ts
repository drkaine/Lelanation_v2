/** Role filter of the duo tier list: 0 role = all duos, 1 = duos with it, 2 = that pair. */
export const DUO_ROLES = ['TOP', 'JUNGLE', 'MIDDLE', 'BOTTOM', 'UTILITY'] as const

export type DuoRole = (typeof DUO_ROLES)[number]

const ALIASES: Record<string, DuoRole> = { SUPPORT: 'UTILITY', MID: 'MIDDLE', ADC: 'BOTTOM' }

function toDuoRole(v: string): DuoRole | null {
  const up = v.trim().toUpperCase()
  if ((DUO_ROLES as readonly string[]).includes(up)) return up as DuoRole
  return ALIASES[up] ?? null
}

function asList(raw: unknown): string[] {
  return (Array.isArray(raw) ? raw : [raw]).flatMap(v =>
    typeof v === 'string' ? v.split(',') : []
  )
}

/** `?duoRoles=TOP,JUNGLE` (or a legacy `?duoType=TOP_JUNGLE`) → 0 to 2 distinct roles. */
export function parseDuoRolesQuery(query: Record<string, unknown>): DuoRole[] {
  const out: DuoRole[] = []
  for (const v of asList(query.duoRoles)) {
    const r = toDuoRole(v)
    if (r && !out.includes(r)) out.push(r)
  }
  if (out.length > 0) return out.slice(0, 2)
  const legacy = asList(query.duoType)[0]?.split('_') ?? []
  const pair = legacy.map(toDuoRole)
  return pair.length === 2 && pair[0] && pair[1] && pair[0] !== pair[1] ? [pair[0], pair[1]] : []
}

/** Click on a role: toggles it; a third role replaces the oldest one. */
export function toggleDuoRole(current: readonly DuoRole[], role: DuoRole): DuoRole[] {
  if (current.includes(role)) return current.filter(r => r !== role)
  return [...current, role].slice(-2)
}
