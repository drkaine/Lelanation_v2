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
export type ItemSlotsResponse = { totalGames: number; slots: ItemSlotColumn[] }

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
