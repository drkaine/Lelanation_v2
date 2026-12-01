import { describe, expect, it } from 'vitest'
import { buildItemSlots, BOOTS_SLOT } from '../../../../src/parsers/itemSlots.js'

const item = (itemId: number, timestampMs: number) => ({
  itemId,
  timestampMs,
  phase: 'core' as const,
  win: true,
})

// Classifieurs injectés : 9xxx = légendaire, 8xxx = bottes, reste = composant/starter.
const deps = {
  isBoots: (id: number) => id >= 8000 && id < 9000,
  isLegendary: (id: number) => id >= 9000,
}

describe('buildItemSlots : colonnes par slot (Item 1, Bottes, Item 2..5)', () => {
  it('légendaires 1..5 par premier achat, bottes à part', () => {
    const slots = buildItemSlots(
      [item(9002, 900_000), item(1055, 0), item(8001, 400_000), item(9001, 600_000), item(1038, 300_000)],
      deps,
    )
    expect(slots).toEqual([
      { slot: 1, itemId: 9001, timestampMs: 600_000 },
      { slot: 2, itemId: 9002, timestampMs: 900_000 },
      { slot: BOOTS_SLOT, itemId: 8001, timestampMs: 400_000 },
    ])
  })

  it('premier achat seulement, au plus 5 légendaires, première paire de bottes', () => {
    const items = [
      item(9001, 100), item(9001, 50), item(9002, 200), item(9003, 300), item(9004, 400),
      item(9005, 500), item(9006, 600), item(8001, 700), item(8002, 800),
    ]
    const slots = buildItemSlots(items, deps)
    expect(slots.filter((s) => s.slot !== BOOTS_SLOT).map((s) => [s.slot, s.itemId, s.timestampMs])).toEqual([
      [1, 9001, 50], [2, 9002, 200], [3, 9003, 300], [4, 9004, 400], [5, 9005, 500],
    ])
    expect(slots.find((s) => s.slot === BOOTS_SLOT)?.itemId).toBe(8001)
  })

  it('aucun item éligible → aucun slot', () => {
    expect(buildItemSlots([item(1055, 0), item(0, 10)], deps)).toEqual([])
  })
})
