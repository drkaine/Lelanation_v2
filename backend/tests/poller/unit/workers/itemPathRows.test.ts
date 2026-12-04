import { describe, expect, it } from 'vitest'
import {
  ITEM_PATH_KEY_COLUMNS,
  ITEM_PATH_LANE_COLUMNS,
  ITEM_PATH_MAX_DEPTH,
  ITEM_PATH_SUM_COLUMNS,
  itemPathKey,
  itemPathStatsRows,
} from '../../../../src/workers/itemPathRows.js'

const participant = (over: Record<string, unknown>) =>
  ({
    patch: '16.23',
    role: 'TOP',
    rankTier: 'GOLD',
    region: 'euw1',
    championId: 54,
    championTransform: 0,
    otp: false,
    win: true,
    opponentChampionId: 122,
    items: [],
    ...over,
  }) as never

const slots = [
  { slot: 0, itemId: 3047, timestampMs: 500_000 },
  { slot: 1, itemId: 3068, timestampMs: 700_000 },
  { slot: 2, itemId: 3075, timestampMs: 1_100_000 },
  { slot: 3, itemId: 3143, timestampMs: 1_400_000 },
  { slot: 4, itemId: 3742, timestampMs: 1_700_000 },
]

describe('itemPathStatsRows : chemin d’achat × adversaire direct × profil de lane', () => {
  it('colonnes : clés item_order + adversaire + chemin, sommes game/win/timestamp puis lane', () => {
    expect(ITEM_PATH_KEY_COLUMNS).toEqual([
      'patch', 'role', 'rank_tier', 'region', 'champion_id', 'champion_transform', 'otp',
      'opponent_champion_id', 'path', 'slot', 'item_id',
    ])
    expect(ITEM_PATH_SUM_COLUMNS.slice(0, 3)).toEqual(['count_game', 'count_win', 'sum_timestamp_ms'])
    expect(ITEM_PATH_SUM_COLUMNS.slice(3)).toEqual([...ITEM_PATH_LANE_COLUMNS])
    expect(ITEM_PATH_LANE_COLUMNS).toContain('sum_gold_difference_15min')
    expect(ITEM_PATH_LANE_COLUMNS).toContain('sum_cs_difference_15min')
  })

  it('chemin = items précédents dans l’ordre d’affichage (Item 1, Bottes, Item 2..), plafonné', () => {
    const rows = itemPathStatsRows([participant({})], () => slots, () => 0)
    const pathOf = (slot: number) => rows.find((r) => r.keys[9] === slot)?.keys[8]
    expect(pathOf(1)).toBe('')
    expect(pathOf(0)).toBe('3068.')
    expect(pathOf(2)).toBe('3068.3047.')
    expect(pathOf(3)).toBe('3068.3047.3075.')
    expect(ITEM_PATH_MAX_DEPTH).toBe(3)
    expect(pathOf(4)).toBe('3068.3047.3075.')
  })

  it('clés, adversaire, victoire et métriques de lane de la partie', () => {
    const rows = itemPathStatsRows(
      [participant({ win: false, otp: true })],
      () => [slots[1]!],
      (_p, col) => (col === 'sum_gold_difference_15min' ? 420 : 1),
    )
    expect(rows).toHaveLength(1)
    expect(rows[0]!.keys).toEqual(['16.23', 'TOP', 'GOLD', 'euw1', 54, 0, true, 122, '', 1, 3068])
    const sums = rows[0]!.sums
    expect(sums.slice(0, 3)).toEqual([1, 0, 700_000])
    expect(sums[3 + ITEM_PATH_LANE_COLUMNS.indexOf('sum_gold_difference_15min')]).toBe(420)
  })

  it('sans adversaire direct : opponent 0 ; sans slot : aucune ligne', () => {
    const rows = itemPathStatsRows([participant({ opponentChampionId: 0 })], () => [slots[1]!], () => 0)
    expect(rows[0]!.keys[7]).toBe(0)
    expect(itemPathStatsRows([participant({})], () => [], () => 0)).toEqual([])
  })

  it('itemPathKey : clé de verrou identique au chemin stocké, plafonnée', () => {
    expect(itemPathKey([])).toBe('')
    expect(itemPathKey([3068, 3047])).toBe('3068.3047.')
    expect(itemPathKey([1, 2, 3, 4])).toBe('1.2.3.')
  })
})
