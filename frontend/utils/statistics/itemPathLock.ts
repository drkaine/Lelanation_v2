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
export type ItemPathResponse = {
  locked: number[]
  opponentChampionId: number | null
  lockedGames: number
  slots: ItemPathColumn[]
  opponents: ItemPathOpponent[]
}

export type LockColumnItem = ItemPathItem & { locked: boolean }
export type LockColumn = { slot: number; index: number; lockable: boolean; items: LockColumnItem[] }

/** Clic sur l'item `itemId` de la colonne `index` (ordre d'affichage). */
export function toggleItemLock(locked: readonly number[], index: number, itemId: number): number[] {
  if (index < locked.length) {
    const head = locked.slice(0, index)
    return locked[index] === itemId ? head : [...head, itemId]
  }
  if (index === locked.length && index < ITEM_LOCK_MAX) return [...locked, itemId]
  return [...locked]
}

export function itemPathQuery(locked: readonly number[], opponent: number | null): string {
  const p = new URLSearchParams()
  if (locked.length) p.set('path', locked.join(','))
  if (opponent && opponent > 0) p.set('opponent', String(opponent))
  return p.toString()
}

/** Sans clic : colonnes de base. Verrou/adversaire : verrouillées figées, suivantes depuis le chemin. */
export function mergeLockedColumns(
  base: readonly ItemSlotColumn[],
  pathData: ItemPathResponse | null,
  locked: readonly number[]
): LockColumn[] {
  const conditional =
    pathData !== null &&
    (locked.length > 0 || pathData.opponentChampionId !== null) &&
    (pathData.slots.length > 0 || pathData.lockedGames > 0)
  return base.map((col, index) => {
    const lockable = index <= locked.length && index < ITEM_LOCK_MAX
    const lockedId = index < locked.length ? locked[index] : undefined
    const source: ItemPathItem[] =
      conditional && index >= locked.length
        ? (pathData.slots.find(c => c.slot === col.slot)?.items ?? [])
        : col.items
    return {
      slot: col.slot,
      index,
      lockable,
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
