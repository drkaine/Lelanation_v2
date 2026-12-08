/**
 * Données de l'infographie de fin de patch : réponses brutes de l'API stats → données affichées.
 * Pur (aucune E/S), testé dans `tests/poller/unit/infographic`.
 */

export type InfographicLang = 'fr' | 'en'
export type RoleKey = 'TOP' | 'JUNGLE' | 'MIDDLE' | 'BOTTOM' | 'SUPPORT'
export const ROLE_KEYS: RoleKey[] = ['TOP', 'JUNGLE', 'MIDDLE', 'BOTTOM', 'SUPPORT']

/** championId (clé numérique Riot) → id Data Dragon + noms localisés. */
export type ChampionNameMap = Map<number, { id: string; en: string; fr: string }>

interface RawRoleStats {
  games: number
  winrate: number
}

interface RawChampion {
  championId: number
  games: number
  winrate: number
  banrate: number
  byRole?: Partial<Record<string, RawRoleStats>> | null
}

export interface RawPatchStats {
  champions: { totalMatches: number; champions: RawChampion[] }
  sides: { sideWinrate: { blue: { winrate: number }; red: { winrate: number } } }
  teams: { objectiveFirstWinrateGlobal: Record<string, number> }
  duration: { buckets: Array<{ durationMin: number; matchCount: number }> }
  abandons: { earlySurrenderRate: number; surrenderRate: number }
  /** `champions?otpPlayers=only` : parties jouées par des OTP */
  otpChampions: { champions: Array<{ games: number }> }
}

export interface InfographicChampion {
  id: string
  name: { fr: string; en: string }
  /** % des parties où le champion est joué */
  pop: number
  wr: number
  ban: number
}

export interface InfographicData {
  patch: string
  region: string
  matches: number
  blue: number
  red: number
  /** % de parties finies par surrender (early + normal) */
  surrender: number
  /** % des parties champion jouées par des OTP */
  otp: number
  pop: InfographicChampion[]
  wr: InfographicChampion[]
  ban: InfographicChampion[]
  roles: Array<InfographicChampion & { role: RoleKey }>
  obj: Array<[string, number]>
  dur: Array<{ label: string; pct: number }>
}

const TOP_N = 5
/** Seuil de pick rate pour le classement winrate : évite les champions à 30 parties. */
const MIN_PICK_FOR_WINRATE = 2
/** Parties de moins de 15 min = remakes / FF anticipés, hors histogramme. */
const MIN_DURATION = 15
const DURATION_BUCKETS: Array<[number, number]> = [
  [15, 20],
  [20, 25],
  [25, 30],
  [30, 35],
  [35, 40],
  [40, 45],
  [45, Infinity],
]

const sumGames = (list: Array<{ games: number }>) => list.reduce((s, c) => s + c.games, 0)
const round2 = (x: number) => Math.round(x * 100) / 100

export function buildInfographicData(
  raw: RawPatchStats,
  names: ChampionNameMap,
  patch: string,
  region: string,
): InfographicData {
  const matches = raw.champions.totalMatches
  const known = raw.champions.champions.filter((c) => names.has(c.championId))
  const pickPct = (games: number) => (matches > 0 ? round2((games / matches) * 100) : 0)

  const toItem = (c: RawChampion): InfographicChampion => {
    const n = names.get(c.championId)!
    return { id: n.id, name: { fr: n.fr, en: n.en }, pop: pickPct(c.games), wr: round2(c.winrate), ban: round2(c.banrate) }
  }
  const top = (list: RawChampion[], key: (c: RawChampion) => number) =>
    [...list].sort((a, b) => key(b) - key(a)).slice(0, TOP_N).map(toItem)

  const roles: InfographicData['roles'] = []
  for (const role of ROLE_KEYS) {
    let best: RawChampion | null = null
    for (const c of known) {
      const g = c.byRole?.[role]?.games ?? 0
      if (g > 0 && (!best || g > (best.byRole?.[role]?.games ?? 0))) best = c
    }
    if (!best) continue
    const rs = best.byRole![role]!
    roles.push({ ...toItem(best), role, pop: pickPct(rs.games), wr: round2(rs.winrate) })
  }

  const obj = Object.entries(raw.teams.objectiveFirstWinrateGlobal)
    .map(([k, v]) => [k, round2(v)] as [string, number])
    .sort((a, b) => b[1] - a[1])

  const buckets = raw.duration.buckets.filter((b) => b.durationMin >= MIN_DURATION)
  const total = buckets.reduce((s, b) => s + b.matchCount, 0) || 1
  const dur = DURATION_BUCKETS.map(([a, b]) => ({
    label: b === Infinity ? `${a}+` : `${a}-${b}`,
    pct: round2(
      (buckets.filter((x) => x.durationMin >= a && x.durationMin < b).reduce((s, x) => s + x.matchCount, 0) / total) * 100,
    ),
  }))

  const allGames = sumGames(raw.champions.champions)
  return {
    patch,
    region,
    matches,
    blue: raw.sides.sideWinrate.blue.winrate,
    red: raw.sides.sideWinrate.red.winrate,
    surrender: round2(raw.abandons.earlySurrenderRate + raw.abandons.surrenderRate),
    otp: allGames > 0 ? round2((sumGames(raw.otpChampions.champions) / allGames) * 100) : 0,
    pop: top(known, (c) => c.games),
    wr: top(
      known.filter((c) => pickPct(c.games) >= MIN_PICK_FOR_WINRATE),
      (c) => c.winrate,
    ),
    ban: top(known, (c) => c.banrate),
    roles,
    obj,
    dur,
  }
}

export function compareVersions(a: string, b: string): number {
  const pa = a.split('.').map(Number)
  const pb = b.split('.').map(Number)
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0)
    if (d !== 0) return d
  }
  return 0
}

/**
 * Patch clos à illustrer : celui qui précède le plus récent, dès que le plus récent
 * a assez de parties (le précédent n'en reçoit alors plus). `null` si rien à faire.
 */
export function pickPatchToGenerate(
  versions: Array<{ version: string; matchCount: number }>,
  generated: Set<string>,
  minNextPatchMatches: number,
): string | null {
  const sorted = [...versions].sort((a, b) => compareVersions(b.version, a.version))
  if (sorted.length < 2) return null
  const [newest, closed] = sorted
  if (newest.matchCount < minNextPatchMatches) return null
  return generated.has(closed.version) ? null : closed.version
}
