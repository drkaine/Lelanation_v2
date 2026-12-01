import type { ParsedItemDto } from '../dto/match.dto.js'
import { isBootsTier2Or3ItemId } from './bootItemClassification.js'
import { isLegendaryCompleteItem } from './itemLegendaryClassification.js'
import { isComponentItemId } from './itemOrderSnapshot.js'

/** Slot des bottes (T2/T3) ; les légendaires occupent 1..MAX_ITEM_SLOT. */
export const BOOTS_SLOT = 0
export const MAX_ITEM_SLOT = 5

export type ItemSlot = { slot: number; itemId: number; timestampMs: number }

type SlotDeps = {
  isBoots: (itemId: number) => boolean
  isLegendary: (itemId: number) => boolean
}

const defaultDeps: SlotDeps = {
  isBoots: isBootsTier2Or3ItemId,
  isLegendary: (itemId) => isLegendaryCompleteItem(itemId) && !isComponentItemId(itemId),
}

/**
 * Slots d'achat façon « colonnes » : Item 1..5 = légendaires complets par premier achat,
 * bottes T2/T3 à part (première paire achetée). Starters et composants exclus.
 */
export function buildItemSlots(items: ParsedItemDto[], deps: SlotDeps = defaultDeps): ItemSlot[] {
  const firstTs = new Map<number, number>()
  for (const row of items) {
    const itemId = Number(row.itemId ?? 0)
    if (!Number.isFinite(itemId) || itemId <= 0) continue
    const ts = Math.max(0, Math.trunc(Number(row.timestampMs ?? 0)))
    const prev = firstTs.get(itemId)
    if (prev == null || ts < prev) firstTs.set(itemId, ts)
  }
  const byTime = Array.from(firstTs.entries()).sort((a, b) => a[1] - b[1] || a[0] - b[0])

  const out: ItemSlot[] = []
  let boots: ItemSlot | null = null
  for (const [itemId, timestampMs] of byTime) {
    if (deps.isBoots(itemId)) {
      boots ??= { slot: BOOTS_SLOT, itemId, timestampMs }
    } else if (deps.isLegendary(itemId) && out.length < MAX_ITEM_SLOT) {
      out.push({ slot: out.length + 1, itemId, timestampMs })
    }
  }
  if (boots) out.push(boots)
  return out
}
