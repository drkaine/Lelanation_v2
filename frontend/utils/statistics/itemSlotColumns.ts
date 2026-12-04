/** Colonne d'items par slot d'achat (API /champions/:id/item-slots). slot 0 = bottes. */
export type ItemSlotItem = {
  itemId: number
  games: number
  wins: number
  winrate: number
  pickrate: number
  avgTimestampMs: number
}
export type ItemSlotColumn = { slot: number; games: number; items: ItemSlotItem[] }
/** Combinaison d'items (starter, core) dans l'ordre d'achat. */
export type ItemSetEntry = {
  items: number[]
  games: number
  wins: number
  winrate: number
  pickrate: number
}
export type ItemSlotsResponse = {
  totalGames: number
  slots: ItemSlotColumn[]
  starters?: ItemSetEntry[]
  cores?: ItemSetEntry[]
}

/** Slots montrés après le core (alternatives « OU »). */
const LATER_SLOTS = [4, 5]
const LATER_ALTERNATIVES = 3

export type ItemPath = {
  starter: ItemSetEntry | null
  core: ItemSetEntry | null
  later: ItemSlotColumn[]
}

/** Parcours type façon build : starter, core (3 items ordonnés), puis Item 4 / Item 5 en alternatives. */
/** Sets de départ pour la grille « par ordre d'achat », les plus joués d'abord. */
export function starterRows(data: ItemSlotsResponse): ItemSetEntry[] {
  return [...(data.starters ?? [])].sort((a, b) => b.games - a.games)
}

export function buildItemPath(data: ItemSlotsResponse): ItemPath {
  const later = LATER_SLOTS.flatMap(slot => {
    const col = data.slots.find(c => c.slot === slot)
    return col && col.items.length > 0
      ? [{ ...col, items: col.items.slice(0, LATER_ALTERNATIVES) }]
      : []
  })
  return { starter: data.starters?.[0] ?? null, core: data.cores?.[0] ?? null, later }
}

/** Temps moyen d'achat en m:ss ; « — » si inconnu. */
export function formatBuyTime(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '—'
  const totalSec = Math.round(ms / 1000)
  const m = Math.floor(totalSec / 60)
  const s = totalSec % 60
  return `${m}:${String(s).padStart(2, '0')}`
}

/** Clé i18n de l'en-tête de colonne. */
export function itemSlotLabel(slot: number): { key: string; n: number } {
  return slot === 0
    ? { key: 'statisticsPage.itemSlotBoots', n: 0 }
    : { key: 'statisticsPage.itemSlotN', n: slot }
}
