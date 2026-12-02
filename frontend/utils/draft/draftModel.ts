/**
 * Modèle de draft (style draftgap), pur : winrate champion/rôle, synergies alliées et
 * affrontements croisés, additionnés en espace logit. Données : GET /api/stats/draft.
 */

/** [championId, roleIdx, games, wins] */
export type DraftChampionTuple = [number, number, number, number]
/** [championId, roleIdx, otherId, otherRoleIdx, games, wins] — wins du premier champion. */
export type DraftPairTuple = [number, number, number, number, number, number]

export interface DraftPayload {
  version: string | null
  roles: readonly string[]
  totalGames: number
  champions: DraftChampionTuple[]
  allies: DraftPairTuple[]
  enemies: DraftPairTuple[]
}

export type DraftTeam = 'ally' | 'enemy'
/** Un slot par rôle (index = rôle) ; valeur = championId. */
export interface DraftState {
  ally: (number | null)[]
  enemy: (number | null)[]
}

export interface DraftContribution {
  kind: 'champion' | 'synergy' | 'matchup'
  team: DraftTeam
  /** Champions concernés, avec leur rôle ; pour un affrontement : [allié, ennemi]. */
  picks: { championId: number; role: number }[]
  /** Effet sur la victoire de l'équipe alliée, en points de winrate (−0,5…0,5). */
  delta: number
  /** Winrate observé (lissé) du champion ou de la paire. */
  winrate: number
  games: number
}

export interface DraftEvaluation {
  /** Probabilité de victoire de l'équipe alliée. */
  winProbability: number
  contributions: DraftContribution[]
}

export interface DraftSuggestion {
  championId: number
  /** Probabilité de victoire de l'équipe qui pick. */
  winProbability: number
  /** Gain par rapport au slot vide, pour l'équipe qui pick. */
  delta: number
  games: number
  winrate: number
}

export const DRAFT_ROLE_COUNT = 5
const K_CHAMPION = 50
const K_PAIR = 50

export const logit = (p: number): number => Math.log(p / (1 - p))
export const sigmoid = (x: number): number => 1 / (1 + Math.exp(-x))

/** Moyenne bayésienne : `k` parties fictives au taux `prior`. */
export function smoothRate(wins: number, games: number, prior: number, k: number): number {
  return (wins + prior * k) / (games + k)
}

type Stat = { games: number; wins: number }

export interface DraftIndex {
  payload: DraftPayload
  champion: Map<string, Stat>
  ally: Map<string, Stat>
  enemy: Map<string, Stat>
  /** Champions joués par rôle, triés par parties décroissantes. */
  byRole: { championId: number; games: number; wins: number }[][]
}

const ck = (c: number, r: number): string => `${c}:${r}`
const pk = (a: number, ra: number, b: number, rb: number): string => `${a}:${ra}:${b}:${rb}`

export function buildDraftIndex(payload: DraftPayload): DraftIndex {
  const champion = new Map<string, Stat>()
  const byRole: DraftIndex['byRole'] = Array.from({ length: DRAFT_ROLE_COUNT }, () => [])
  for (const [c, r, games, wins] of payload.champions) {
    champion.set(ck(c, r), { games, wins })
    byRole[r]?.push({ championId: c, games, wins })
  }
  for (const list of byRole) list.sort((a, b) => b.games - a.games)
  const pairs = (rows: DraftPairTuple[]) => {
    const m = new Map<string, Stat>()
    for (const [a, ra, b, rb, games, wins] of rows) m.set(pk(a, ra, b, rb), { games, wins })
    return m
  }
  return { payload, champion, ally: pairs(payload.allies), enemy: pairs(payload.enemies), byRole }
}

export function championWinrate(idx: DraftIndex, championId: number, role: number): number {
  const s = idx.champion.get(ck(championId, role))
  return smoothRate(s?.wins ?? 0, s?.games ?? 0, 0.5, K_CHAMPION)
}

export function championGames(idx: DraftIndex, championId: number, role: number): number {
  return idx.champion.get(ck(championId, role))?.games ?? 0
}

function allyStat(idx: DraftIndex, a: number, ra: number, b: number, rb: number): Stat | null {
  return idx.ally.get(pk(a, ra, b, rb)) ?? idx.ally.get(pk(b, rb, a, ra)) ?? null
}

/** Stat de `a` contre `b`, du point de vue de `a`. */
function enemyStat(idx: DraftIndex, a: number, ra: number, b: number, rb: number): Stat | null {
  const direct = idx.enemy.get(pk(a, ra, b, rb))
  if (direct) return direct
  const rev = idx.enemy.get(pk(b, rb, a, ra))
  return rev ? { games: rev.games, wins: rev.games - rev.wins } : null
}

type Pick = { championId: number; role: number }

const picksOf = (slots: (number | null)[]): Pick[] =>
  slots.flatMap((c, role) => (c != null ? [{ championId: c, role }] : []))

export function emptyDraft(): DraftState {
  return {
    ally: Array<number | null>(DRAFT_ROLE_COUNT).fill(null),
    enemy: Array<number | null>(DRAFT_ROLE_COUNT).fill(null),
  }
}

/** Écart en logit entre le winrate lissé de la paire et le winrate attendu. */
function pairLogit(
  stat: Stat | null,
  expected: number
): { x: number; winrate: number; games: number } {
  if (!stat || stat.games === 0) return { x: 0, winrate: expected, games: 0 }
  const winrate = smoothRate(stat.wins, stat.games, expected, K_PAIR)
  return { x: logit(winrate) - logit(expected), winrate, games: stat.games }
}

export function evaluateDraft(idx: DraftIndex, draft: DraftState): DraftEvaluation {
  const allies = picksOf(draft.ally)
  const enemies = picksOf(draft.enemy)
  const wr = (p: Pick) => championWinrate(idx, p.championId, p.role)
  const contributions: (DraftContribution & { x: number })[] = []
  const push = (c: Omit<DraftContribution, 'delta'> & { x: number }) =>
    contributions.push({ ...c, delta: sigmoid(c.x) - 0.5 })

  for (const [team, list, sign] of [
    ['ally', allies, 1],
    ['enemy', enemies, -1],
  ] as const) {
    for (const p of list) {
      const w = wr(p)
      push({
        kind: 'champion',
        team,
        picks: [p],
        x: sign * logit(w),
        winrate: w,
        games: championGames(idx, p.championId, p.role),
      })
    }
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const a = list[i]!
        const b = list[j]!
        const expected = sigmoid(logit(wr(a)) + logit(wr(b)))
        const r = pairLogit(allyStat(idx, a.championId, a.role, b.championId, b.role), expected)
        if (r.games > 0)
          push({
            kind: 'synergy',
            team,
            picks: [a, b],
            x: sign * r.x,
            winrate: r.winrate,
            games: r.games,
          })
      }
    }
  }
  for (const a of allies) {
    for (const e of enemies) {
      const expected = sigmoid(logit(wr(a)) - logit(wr(e)))
      const r = pairLogit(enemyStat(idx, a.championId, a.role, e.championId, e.role), expected)
      if (r.games > 0)
        push({
          kind: 'matchup',
          team: 'ally',
          picks: [a, e],
          x: r.x,
          winrate: r.winrate,
          games: r.games,
        })
    }
  }

  const total = contributions.reduce((s, c) => s + c.x, 0)
  contributions.sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta))
  return {
    winProbability: sigmoid(total),
    contributions: contributions.map(({ x: _x, ...c }) => c),
  }
}

/** Meilleurs picks pour un slot libre, du point de vue de l'équipe qui pick. */
export function suggestPicks(
  idx: DraftIndex,
  draft: DraftState,
  team: DraftTeam,
  role: number,
  opts: { minGames?: number; limit?: number; exclude?: Iterable<number> } = {}
): DraftSuggestion[] {
  const minGames = opts.minGames ?? 100
  const taken = new Set<number>([
    ...picksOf(draft.ally).map(p => p.championId),
    ...picksOf(draft.enemy).map(p => p.championId),
    ...(opts.exclude ?? []),
  ])
  const persp = (p: number) => (team === 'ally' ? p : 1 - p)
  const base = { ally: [...draft.ally], enemy: [...draft.enemy] }
  base[team][role] = null
  const baseP = persp(evaluateDraft(idx, base).winProbability)
  const out: DraftSuggestion[] = []
  for (const c of idx.byRole[role] ?? []) {
    if (c.games < minGames || taken.has(c.championId)) continue
    const next = { ally: [...base.ally], enemy: [...base.enemy] }
    next[team][role] = c.championId
    const p = persp(evaluateDraft(idx, next).winProbability)
    out.push({
      championId: c.championId,
      winProbability: p,
      delta: p - baseP,
      games: c.games,
      winrate: championWinrate(idx, c.championId, role),
    })
  }
  out.sort((a, b) => b.winProbability - a.winProbability)
  return opts.limit != null ? out.slice(0, opts.limit) : out
}

export interface DraftCrossCell {
  games: number
  /** Winrate brut du premier champion (ligne) ; null sans partie. */
  winrate: number | null
}

export interface DraftCross {
  /** [rôle allié][rôle ennemi] : allié contre ennemi. */
  matchups: (DraftCrossCell | null)[][]
  /** [rôle allié][rôle allié] : duo allié (symétrique). */
  synergies: (DraftCrossCell | null)[][]
  /** [rôle ennemi][rôle ennemi] : duo ennemi. */
  enemySynergies: (DraftCrossCell | null)[][]
}

const cell = (s: Stat | null): DraftCrossCell =>
  s && s.games > 0 ? { games: s.games, winrate: s.wins / s.games } : { games: 0, winrate: null }

/** Winrates croisés des picks posés ; null quand un des deux slots est vide. */
export function crossWinrates(idx: DraftIndex, draft: DraftState): DraftCross {
  const grid = (f: (i: number, j: number) => DraftCrossCell | null) =>
    Array.from({ length: DRAFT_ROLE_COUNT }, (_, i) =>
      Array.from({ length: DRAFT_ROLE_COUNT }, (_, j) => f(i, j))
    )
  const duo = (team: (number | null)[]) =>
    grid((i, j) => {
      const a = team[i]
      const b = team[j]
      return a == null || b == null || i === j ? null : cell(allyStat(idx, a, i, b, j))
    })
  return {
    matchups: grid((i, j) => {
      const a = draft.ally[i]
      const e = draft.enemy[j]
      return a == null || e == null ? null : cell(enemyStat(idx, a, i, e, j))
    }),
    synergies: duo(draft.ally),
    enemySynergies: duo(draft.enemy),
  }
}
