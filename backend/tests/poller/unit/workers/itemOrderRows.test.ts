import { describe, expect, it } from 'vitest'
import { chunkRowsForParams, itemOrderStatsRows, ITEM_ORDER_KEY_COLUMNS } from '../../../../src/workers/itemOrderRows.js'

const participant = (over: Record<string, unknown>) =>
  ({
    patch: '16.23',
    role: 'JUNGLE',
    rankTier: 'GOLD',
    region: 'euw1',
    championId: 104,
    championTransform: 0,
    otp: false,
    win: true,
    items: [],
    ...over,
  }) as never

describe('itemOrderStatsRows : lignes champion_item_order_stats', () => {
  it('une ligne par slot, clés dans l’ordre des colonnes, sommes game/win/timestamp', () => {
    const rows = itemOrderStatsRows([participant({ win: false, otp: true })], () => [
      { slot: 1, itemId: 3142, timestampMs: 600_000 },
      { slot: 0, itemId: 3047, timestampMs: 400_000 },
    ])
    expect(ITEM_ORDER_KEY_COLUMNS).toEqual([
      'patch', 'role', 'rank_tier', 'region', 'champion_id', 'champion_transform', 'otp', 'slot', 'item_id',
    ])
    expect(rows).toEqual([
      { keys: ['16.23', 'JUNGLE', 'GOLD', 'euw1', 104, 0, true, 1, 3142], sums: [1, 0, 600_000] },
      { keys: ['16.23', 'JUNGLE', 'GOLD', 'euw1', 104, 0, true, 0, 3047], sums: [1, 0, 400_000] },
    ])
  })

  it('aucun slot → aucune ligne', () => {
    expect(itemOrderStatsRows([participant({})], () => [])).toEqual([])
  })
})

describe('chunkRowsForParams : lots sous la limite de paramètres Postgres', () => {
  it('découpe pour rester sous maxParams', () => {
    const rows = Array.from({ length: 10 }, (_, i) => i)
    const chunks = chunkRowsForParams(rows, 3, 10)
    expect(chunks).toEqual([[0, 1, 2], [3, 4, 5], [6, 7, 8], [9]])
  })
  it('aucune ligne → aucun lot', () => {
    expect(chunkRowsForParams([], 3)).toEqual([])
  })
})
