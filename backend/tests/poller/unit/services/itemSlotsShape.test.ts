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

import { shapeItemSets } from '../../../../src/services/StatsItemSlotsService.js'

describe('shapeItemSets : Starting Items / Core Build', () => {
  const slots = shapeItemSlots(
    [row(1, 3068, 80, 40, 0), row(2, 3075, 70, 35, 0), row(3, 3110, 60, 30, 0), row(1, 3075, 5, 2, 0)],
    100,
    { minGames: 1, perSlot: 10 },
  )

  it('core : items rangés par ordre d’achat (slot moyen), clés vides ignorées, tri par parties', () => {
    const out = shapeItemSets(
      [
        { key: '3068_3075_3110', countGame: 50, countWin: 30 },
        { key: '', countGame: 90, countWin: 30 },
        { key: '3075_3068', countGame: 20, countWin: 10 },
      ],
      100,
      slots,
      { minGames: 1, limit: 3 },
    )
    expect(out).toEqual([
      { items: [3068, 3075, 3110], games: 50, wins: 30, winrate: 60, pickrate: 50 },
      { items: [3068, 3075], games: 20, wins: 10, winrate: 50, pickrate: 20 },
    ])
  })

  it('starter : ordre de la clé gardé hors slots, minGames et limite', () => {
    const out = shapeItemSets(
      [
        { key: '1056_2003', countGame: 40, countWin: 20 },
        { key: '1054', countGame: 30, countWin: 15 },
        { key: '1102', countGame: 2, countWin: 1 },
      ],
      100,
      [],
      { minGames: 5, limit: 1 },
    )
    expect(out).toEqual([{ items: [1056, 2003], games: 40, wins: 20, winrate: 50, pickrate: 40 }])
  })
})
