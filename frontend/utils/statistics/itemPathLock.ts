/** Verrou d'items (API /champions/:id/item-path) : colonnes suivantes conditionnelles + profil de lane. */
import type { ItemSlotColumn, ItemSlotItem } from './itemSlotColumns'

export const ITEM_LOCK_MAX = 3

export type LaneSignalLevel =
  | 'bigAdvantage'
  | 'mediumAdvantage'
  | 'smallAdvantage'
  | 'even'
  | 'smallDisadvantage'
  | 'mediumDisadvantage'
  | 'bigDisadvantage'

export type ItemPathLane = Partial<Record<string, LaneSignalLevel>>

export type ItemPathItem = Omit<ItemSlotItem, 'wins'> & {
  wins?: number
  lane?: ItemPathLane
  laneScore?: number
}
export type ItemPathColumn = { slot: number; games: number; items: ItemPathItem[] }
export type ItemPathOpponent = {
  opponentChampionId: number
  games: number
  wins: number
  winrate: number
  pickrate: number
  lane: ItemPathLane
  laneScore: number
}
export type ItemLock = (number | null)[]

export type ItemPathResponse = {
  locked: ItemLock
  opponentChampionId: number | null
  lockedGames: number
  slots: ItemPathColumn[]
  opponents: ItemPathOpponent[]
}

export type LockColumnItem = ItemPathItem & { locked: boolean }
export type LockColumn = { slot: number; index: number; lockable: boolean; items: LockColumnItem[] }

/** Clic sur l'item `itemId` de la colonne `index` : verrouille, remplace ou libère cette colonne seule. */
export function toggleItemLock(
  locked: readonly (number | null)[],
  index: number,
  itemId: number
): ItemLock {
  if (index < 0 || index >= ITEM_LOCK_MAX) return [...locked]
  const next: ItemLock = Array.from(
    { length: Math.max(locked.length, index + 1) },
    (_v, i) => locked[i] ?? null
  )
  next[index] = locked[index] === itemId ? null : itemId
  while (next.length > 0 && next[next.length - 1] === null) next.pop()
  return next
}

export function hasItemLock(locked: readonly (number | null)[]): boolean {
  return locked.some(id => id !== null)
}

export function itemPathQuery(locked: readonly (number | null)[], opponent: number | null): string {
  const p = new URLSearchParams()
  if (hasItemLock(locked))
    p.set('path', locked.map(id => (id === null ? '' : String(id))).join(','))
  if (opponent && opponent > 0) p.set('opponent', String(opponent))
  return p.toString()
}

/** Sans clic : colonnes de base. Verrou/adversaire : verrouillées figées, autres depuis le chemin. */
/** Sans verrou : items de base + profil de lane reçu du chemin (même item, même colonne). */
function withLane(
  items: readonly ItemSlotItem[],
  pathItems: readonly ItemPathItem[] | undefined
): ItemPathItem[] {
  if (!pathItems?.length) return [...items]
  const laneById = new Map(pathItems.map(it => [it.itemId, it]))
  return items.map(it => {
    const p = laneById.get(it.itemId)
    return p?.lane ? { ...it, lane: p.lane, laneScore: p.laneScore } : it
  })
}

export function mergeLockedColumns(
  base: readonly ItemSlotColumn[],
  pathData: ItemPathResponse | null,
  locked: readonly (number | null)[]
): LockColumn[] {
  const conditional =
    pathData !== null &&
    (hasItemLock(locked) || pathData.opponentChampionId !== null) &&
    (pathData.slots.length > 0 || pathData.lockedGames > 0)
  return base.map((col, index) => {
    const lockedId = locked[index] ?? null
    const baseTime = new Map(col.items.map(it => [it.itemId, it.avgTimestampMs]))
    const source: ItemPathItem[] =
      conditional && lockedId === null
        ? (pathData.slots.find(c => c.slot === col.slot)?.items ?? []).map(it =>
            it.avgTimestampMs > 0 ? it : { ...it, avgTimestampMs: baseTime.get(it.itemId) ?? 0 }
          )
        : withLane(col.items, pathData?.slots.find(c => c.slot === col.slot)?.items)
    return {
      slot: col.slot,
      index,
      lockable: index < ITEM_LOCK_MAX,
      items: source.map(it => ({ ...it, locked: it.itemId === lockedId })),
    }
  })
}

const LEVEL_STRENGTH: Record<LaneSignalLevel, number> = {
  bigAdvantage: 3,
  mediumAdvantage: 2,
  smallAdvantage: 1,
  even: 0,
  smallDisadvantage: 1,
  mediumDisadvantage: 2,
  bigDisadvantage: 3,
}

export type LaneBadge = { key: string; level: LaneSignalLevel; tone: 'good' | 'bad' }

/** Signaux non neutres, les plus forts d'abord. */
export function laneBadges(lane: ItemPathLane | undefined, max: number): LaneBadge[] {
  if (!lane) return []
  const out: LaneBadge[] = []
  for (const [key, level] of Object.entries(lane)) {
    if (!level || level === 'even') continue
    out.push({ key, level, tone: level.endsWith('Disadvantage') ? 'bad' : 'good' })
  }
  return out.sort((a, b) => LEVEL_STRENGTH[b.level] - LEVEL_STRENGTH[a.level]).slice(0, max)
}

/** Carte : items les plus joués et les plus gagnants (échantillon ≥ minShare des parties de la colonne). */
export function popularAndWinning<T extends { games: number; winrate: number }>(
  items: readonly T[],
  opts: { limit: number; minShare: number }
): { popular: T[]; winning: T[] } {
  const total = items.reduce((s, i) => s + i.games, 0)
  const popular = [...items].sort((a, b) => b.games - a.games).slice(0, opts.limit)
  const winning = items
    .filter(i => i.games >= total * opts.minShare)
    .sort((a, b) => b.winrate - a.winrate || b.games - a.games)
    .slice(0, opts.limit)
  return { popular, winning }
}

export type AcrossSlotItem = {
  itemId: number
  games: number
  wins: number
  winrate: number
  pickrate: number
}

/** Items tous slots confondus (parties et victoires sommées), pickrate sur `totalGames`. */
export function itemsAcrossSlots(
  columns: readonly {
    slot?: number
    items: readonly { itemId: number; games: number; wins?: number; winrate: number }[]
  }[],
  totalGames: number,
  opts: { excludeIds?: ReadonlySet<number> } = {}
): AcrossSlotItem[] {
  const pct = (n: number, d: number) => (d > 0 ? Math.round((n / d) * 10_000) / 100 : 0)
  const acc = new Map<number, { games: number; wins: number }>()
  for (const col of columns) {
    if (col.slot === 0) continue // bottes
    for (const it of col.items) {
      if (opts.excludeIds?.has(it.itemId)) continue
      const cur = acc.get(it.itemId) ?? { games: 0, wins: 0 }
      cur.games += it.games
      cur.wins += it.wins ?? Math.round((it.winrate * it.games) / 100)
      acc.set(it.itemId, cur)
    }
  }
  return [...acc.entries()].map(([itemId, { games, wins }]) => ({
    itemId,
    games,
    wins,
    winrate: pct(wins, games),
    pickrate: pct(games, totalGames),
  }))
}

/** Dimensions du profil de lane, dans l'ordre d'affichage (matchups, items). */
export const LANE_PROFILE_KEYS = [
  'early',
  'laneEconomy',
  'kills',
  'level',
  'cs',
  'vision',
  'items',
  'gank',
  'dive',
  'roam',
  'objectives',
  'pressure',
] as const
