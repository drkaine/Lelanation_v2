import { describe, expect, it } from 'vitest'
import { DEFAULT_TIER_DISTRIBUTION } from '../../../../src/services/TierDistributionService.js'
import { DUO_TYPES, duoPairsForRoles, parseDuoRoles, parseDuoType, resolveDuoRoles, scoreDuoCells } from '../../../../src/services/duoTierScoring.js'

const d = DEFAULT_TIER_DISTRIBUTION

describe('parseDuoType', () => {
  it('dpm-style keys → role pair; default bot + support', () => {
    expect(parseDuoType('TOP_JUNGLE')).toEqual({ key: 'TOP_JUNGLE', roleA: 'TOP', roleB: 'JUNGLE' })
    expect(parseDuoType('jungle_utility')).toEqual({ key: 'JUNGLE_UTILITY', roleA: 'JUNGLE', roleB: 'UTILITY' })
    expect(parseDuoType(undefined).key).toBe('BOTTOM_UTILITY')
    expect(parseDuoType('NOPE_X').key).toBe('BOTTOM_UTILITY')
  })
  it('covers the 10 role pairs', () => {
    expect(DUO_TYPES).toHaveLength(10)
  })
})

describe('scoreDuoCells', () => {
  const wr = new Map<string, number>([
    ['1|TOP', 0.5],
    ['2|JUNGLE', 0.5],
    ['3|TOP', 0.53],
    ['4|JUNGLE', 0.52],
  ])
  const opts = { roleA: 'TOP', roleB: 'JUNGLE', wrByChampionRole: wr, distribution: d }

  it('synergy = duo WR − (WR A + WR B − 50), in pp', () => {
    const [row] = scoreDuoCells([{ aId: 3, bId: 4, games: 1000, wins: 560 }], opts)
    expect(row!.synergyPp).toBeCloseTo(56 - (53 + 52 - 50), 5)
  })

  it('unknown solo winrate → 50 %', () => {
    const [row] = scoreDuoCells([{ aId: 9, bId: 8, games: 100, wins: 55 }], opts)
    expect(row!.synergyPp).toBeCloseTo(5, 5)
  })

  it('small lucky sample does not outrank a large solid duo; a losing duo never beats a winning one', () => {
    const rows = scoreDuoCells(
      [
        { aId: 1, bId: 2, games: 20, wins: 14 }, // 70 % on 20 games
        { aId: 3, bId: 4, games: 2000, wins: 1080 }, // 54 % on 2000 games
        { aId: 1, bId: 4, games: 30000, wins: 14400 }, // 48 %, huge sample
        { aId: 3, bId: 2, games: 300, wins: 159 }, // 53 %
      ],
      opts,
    )
    const order = rows.map((r) => `${r.aId}-${r.bId}`)
    expect(order[0]).toBe('3-4')
    expect(order.indexOf('3-2')).toBeLessThan(order.indexOf('1-4'))
    expect(rows.map((r) => r.rank)).toEqual([1, 2, 3, 4])
  })

  it('ranks follow tiers: tier never improves when rank gets worse', () => {
    const cells = Array.from({ length: 30 }, (_, i) => ({ aId: i, bId: 100 + i, games: 3000, wins: 1350 + i * 10 }))
    const rows = scoreDuoCells(cells, opts)
    const order = ['S+', 'S', 'A', 'B', 'C', 'D']
    for (let i = 1; i < rows.length; i++) {
      expect(order.indexOf(rows[i]!.tier)).toBeGreaterThanOrEqual(order.indexOf(rows[i - 1]!.tier))
    }
    expect(rows[0]!.tier).not.toBe('B')
    expect(rows.at(-1)!.tier).not.toBe('B')
  })

  it('delta = duo WR − cohort WR in pp', () => {
    const rows = scoreDuoCells(
      [
        { aId: 1, bId: 2, games: 100, wins: 60 },
        { aId: 3, bId: 4, games: 100, wins: 40 },
      ],
      opts,
    )
    expect(rows[0]!.deltaVsPeersPp).toBeCloseTo(10, 5)
    expect(rows[1]!.deltaVsPeersPp).toBeCloseTo(-10, 5)
  })

  it('empty → empty', () => {
    expect(scoreDuoCells([], opts)).toEqual([])
  })
})

describe('parseDuoRoles / duoPairsForRoles', () => {
  it('roles list: csv or array, valid roles only, max 2, dedup', () => {
    expect(parseDuoRoles(undefined)).toEqual([])
    expect(parseDuoRoles('top,jungle')).toEqual(['TOP', 'JUNGLE'])
    expect(parseDuoRoles(['UTILITY', 'X', 'UTILITY'])).toEqual(['UTILITY'])
    expect(parseDuoRoles('TOP,JUNGLE,MIDDLE')).toEqual(['TOP', 'JUNGLE'])
  })
  it('no role → 10 pairs; one role → its 4 pairs; two roles → that pair', () => {
    expect(duoPairsForRoles([])).toHaveLength(10)
    const withTop = duoPairsForRoles(['TOP'])
    expect(withTop).toHaveLength(4)
    expect(withTop.every((p) => p.roleA === 'TOP' || p.roleB === 'TOP')).toBe(true)
    expect(duoPairsForRoles(['UTILITY', 'BOTTOM'])).toEqual([{ key: 'BOTTOM_UTILITY', roleA: 'BOTTOM', roleB: 'UTILITY' }])
  })
})

describe('scoreDuoCells, mixed role pairs', () => {
  const wr = new Map<string, number>([
    ['1|TOP', 0.55],
    ['2|JUNGLE', 0.5],
  ])
  it('uses each cell roles for synergy; ranks 1..N over all pairs', () => {
    const rows = scoreDuoCells(
      [
        { aId: 1, bId: 2, roleA: 'TOP', roleB: 'JUNGLE', games: 1000, wins: 560 },
        { aId: 3, bId: 4, roleA: 'BOTTOM', roleB: 'UTILITY', games: 1000, wins: 500 },
      ],
      { roleA: 'X', roleB: 'Y', wrByChampionRole: wr, distribution: d },
    )
    expect(rows.map((r) => r.rank)).toEqual([1, 2])
    expect(rows[0]!.roleA).toBe('TOP')
    expect(rows[0]!.synergyPp).toBeCloseTo(56 - 55, 5)
  })
  it('shrinks toward the cohort of its own role pair', () => {
    const rows = scoreDuoCells(
      [
        { aId: 1, bId: 2, roleA: 'TOP', roleB: 'JUNGLE', games: 1000, wins: 500 },
        { aId: 3, bId: 4, roleA: 'TOP', roleB: 'JUNGLE', games: 1000, wins: 500 },
        { aId: 5, bId: 6, roleA: 'BOTTOM', roleB: 'UTILITY', games: 1000, wins: 600 },
        { aId: 7, bId: 8, roleA: 'BOTTOM', roleB: 'UTILITY', games: 1000, wins: 600 },
      ],
      { roleA: 'X', roleB: 'Y', wrByChampionRole: wr, distribution: d },
    )
    for (const r of rows) expect(r.note).toBeCloseTo(0, 5)
  })
})

describe('resolveDuoRoles', () => {
  it('roles first, else legacy duoType, else all', () => {
    expect(resolveDuoRoles('TOP', 'BOTTOM_UTILITY')).toEqual(['TOP'])
    expect(resolveDuoRoles(undefined, 'TOP_JUNGLE')).toEqual(['TOP', 'JUNGLE'])
    expect(resolveDuoRoles(undefined, undefined)).toEqual([])
  })
})
