import { describe, expect, it, vi } from 'vitest'

vi.mock('../../../../src/db/query.js', () => ({ queryRawUnsafe: vi.fn(), isDatabaseConfigured: () => false }))

import { shapeItemSlots } from '../../../../src/services/StatsItemSlotsService.js'

const row = (slot: number, itemId: number, countGame: number, countWin: number, sumTimestampMs: number) => ({
  slot, itemId, countGame, countWin, sumTimestampMs,
})

describe('shapeItemSlots : colonnes Item 1 / Bottes / Item 2..5', () => {
  it('groupe par slot, trie par parties, WR / PR / temps moyen', () => {
    const out = shapeItemSlots(
      [row(1, 3031, 40, 22, 40 * 600_000), row(1, 6672, 60, 30, 60 * 540_000), row(0, 3006, 80, 44, 80 * 420_000)],
      100,
      { minGames: 1, perSlot: 10 },
    )
    expect(out.map((s) => s.slot)).toEqual([1, 0])
    expect(out[0]).toEqual({
      slot: 1,
      games: 100,
      items: [
        { itemId: 6672, games: 60, wins: 30, winrate: 50, pickrate: 60, avgTimestampMs: 540_000 },
        { itemId: 3031, games: 40, wins: 22, winrate: 55, pickrate: 40, avgTimestampMs: 600_000 },
      ],
    })
    expect(out[1].items[0]).toMatchObject({ itemId: 3006, pickrate: 80, winrate: 55 })
  })

  it('filtre minGames, borne perSlot, ordre d’affichage Item 1, Bottes, Item 2..5', () => {
    const out = shapeItemSlots(
      [row(3, 1, 5, 1, 0), row(2, 2, 5, 1, 0), row(0, 3, 5, 1, 0), row(1, 4, 5, 1, 0), row(1, 5, 5, 1, 0), row(2, 6, 1, 1, 0)],
      10,
      { minGames: 2, perSlot: 1 },
    )
    expect(out.map((s) => s.slot)).toEqual([1, 0, 2, 3])
    expect(out[0].items).toHaveLength(1)
    expect(out[2].items.map((i) => i.itemId)).toEqual([2])
    expect(out[2].games).toBe(6)
  })

  it('aucune partie → vide', () => {
    expect(shapeItemSlots([row(1, 1, 3, 1, 0)], 0, { minGames: 1, perSlot: 5 })).toEqual([])
  })
})
