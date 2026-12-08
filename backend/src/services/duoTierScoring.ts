/**
 * Duo tier list for any role pair (dpm.lol style `duoType`): synergy and logical ranking.
 * Rank = shrunk winrate delta vs the cohort (a small lucky sample does not top the list),
 * tier comes from that same score, so rank and tier always agree.
 */
import { assignTiersFromNotes, type LolalyticsTier } from './tierListAssign.js'
import type { TierDistribution } from './TierDistributionService.js'

export const DUO_TYPES = [
  'TOP_JUNGLE',
  'MIDDLE_JUNGLE',
  'JUNGLE_BOTTOM',
  'JUNGLE_UTILITY',
  'BOTTOM_UTILITY',
  'MIDDLE_UTILITY',
  'TOP_MIDDLE',
  'TOP_UTILITY',
  'TOP_BOTTOM',
  'MIDDLE_BOTTOM',
] as const

export type DuoTypeKey = (typeof DUO_TYPES)[number]

export interface DuoType {
  key: DuoTypeKey
  roleA: string
  roleB: string
}

export const DEFAULT_DUO_TYPE: DuoTypeKey = 'BOTTOM_UTILITY'

export function parseDuoType(raw: unknown): DuoType {
  const up = typeof raw === 'string' ? raw.trim().toUpperCase() : ''
  const key = (DUO_TYPES as readonly string[]).includes(up) ? (up as DuoTypeKey) : DEFAULT_DUO_TYPE
  const [roleA, roleB] = key.split('_') as [string, string]
  return { key, roleA, roleB }
}

const DUO_ROLES = ['TOP', 'JUNGLE', 'MIDDLE', 'BOTTOM', 'UTILITY'] as const

/** `roles` query (csv or array) → 0 to 2 distinct valid roles. */
export function parseDuoRoles(raw: unknown): string[] {
  const parts = (Array.isArray(raw) ? raw : [raw])
    .flatMap((v) => (typeof v === 'string' ? v.split(',') : []))
    .map((v) => v.trim().toUpperCase())
  const out: string[] = []
  for (const r of parts) {
    if ((DUO_ROLES as readonly string[]).includes(r) && !out.includes(r)) out.push(r)
  }
  return out.slice(0, 2)
}

/** `roles` wins; an old `duoType` link (e.g. TOP_JUNGLE) still selects its two roles. */
export function resolveDuoRoles(rolesRaw: unknown, duoTypeRaw: unknown): string[] {
  const roles = parseDuoRoles(rolesRaw)
  if (roles.length > 0 || typeof duoTypeRaw !== 'string' || duoTypeRaw === '') return roles
  const { roleA, roleB } = parseDuoType(duoTypeRaw)
  return [roleA, roleB]
}

/** Role pairs kept by the filter: none → all, one → pairs with it, two → that pair. */
export function duoPairsForRoles(roles: readonly string[]): DuoType[] {
  return DUO_TYPES.map((key) => parseDuoType(key)).filter((p) =>
    roles.every((r) => p.roleA === r || p.roleB === r),
  )
}

/** Games of "prior" at the cohort winrate added to each duo before ranking. */
export const DUO_PRIOR_GAMES = 100

/** Score shown = note × 100 ; 1 pp of shrunk delta = 25 points (B ±1.4 pp, S ≥ 2.8 pp by default). */
const NOTE_PER_PP = 0.25

export interface DuoCell {
  aId: number
  bId: number
  /** Roles of A and B; default to the options' roles. */
  roleA?: string
  roleB?: string
  games: number
  wins: number
}

export interface ScoredDuoRow extends DuoCell {
  roleA: string
  roleB: string
  rank: number
  winrate: number
  deltaVsPeersPp: number
  synergyPp: number
  note: number
  tier: LolalyticsTier
}

export interface ScoreDuoOptions {
  roleA: string
  roleB: string
  /** `${championId}|${ROLE}` → winrate 0..1 of the champion alone in that role */
  wrByChampionRole: Map<string, number>
  distribution?: TierDistribution
  priorGames?: number
}

export function scoreDuoCells(cells: DuoCell[], opts: ScoreDuoOptions): ScoredDuoRow[] {
  if (cells.length === 0) return []
  const k = opts.priorGames ?? DUO_PRIOR_GAMES
  const withRoles = cells.map((c) => ({ ...c, roleA: c.roleA ?? opts.roleA, roleB: c.roleB ?? opts.roleB }))
  // Cohort winrate per role pair: each duo is compared with duos of its own pair.
  const cohort = new Map<string, { games: number; wins: number }>()
  for (const c of withRoles) {
    const k2 = `${c.roleA}_${c.roleB}`
    const acc = cohort.get(k2) ?? { games: 0, wins: 0 }
    acc.games += c.games
    acc.wins += c.wins
    cohort.set(k2, acc)
  }
  const cohortWrOf = (c: { roleA: string; roleB: string }) => {
    const acc = cohort.get(`${c.roleA}_${c.roleB}`)
    return acc && acc.games > 0 ? acc.wins / acc.games : 0.5
  }
  const soloWr = (id: number, role: string) => opts.wrByChampionRole.get(`${id}|${role}`) ?? 0.5

  const scored = withRoles.map((c) => {
    const cohortWr = cohortWrOf(c)
    const winrate = c.games > 0 ? c.wins / c.games : 0
    const shrunk = (c.wins + k * cohortWr) / (c.games + k)
    const expected = soloWr(c.aId, c.roleA) + soloWr(c.bId, c.roleB) - 0.5
    return {
      ...c,
      winrate,
      deltaVsPeersPp: (winrate - cohortWr) * 100,
      synergyPp: (winrate - expected) * 100,
      note: Number(((shrunk - cohortWr) * 100 * NOTE_PER_PP).toFixed(4)),
    }
  })

  scored.sort((a, b) => b.note - a.note || b.games - a.games)
  const tiers = assignTiersFromNotes(
    scored.map((r) => r.note),
    opts.distribution,
  )
  return scored.map((r, i) => ({ ...r, rank: i + 1, tier: tiers[i] ?? 'D' }))
}
