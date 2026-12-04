import { describe, expect, it } from 'vitest'
import { buildItemPath, formatBuyTime, itemSlotLabel, starterRows } from './itemSlotColumns'
import { championTabGroupOf, championTabsInGroup } from './championTabGroups'

describe('colonnes items par slot', () => {
  it('temps moyen d’achat en m:ss', () => {
    expect(formatBuyTime(540_000)).toBe('9:00')
    expect(formatBuyTime(605_400)).toBe('10:05')
    expect(formatBuyTime(0)).toBe('—')
  })

  it('libellé : bottes pour le slot 0, sinon Item N', () => {
    expect(itemSlotLabel(0)).toEqual({ key: 'statisticsPage.itemSlotBoots', n: 0 })
    expect(itemSlotLabel(3)).toEqual({ key: 'statisticsPage.itemSlotN', n: 3 })
  })

  it('onglet items en tête du groupe build', () => {
    expect(championTabsInGroup('build')[0]).toBe('items')
    expect(championTabGroupOf('items')).toBe('build')
  })
})

describe('buildItemPath : Starting / Core / Item 4-5 (OU)', () => {
  const it3 = (itemId: number, games: number) => ({
    itemId,
    games,
    wins: games / 2,
    winrate: 50,
    pickrate: 10,
    avgTimestampMs: 0,
  })
  const set = (items: number[], games: number) => ({
    items,
    games,
    wins: games / 2,
    winrate: 50,
    pickrate: 5,
  })

  it('premier starter et core, alternatives des slots 4 et 5 (3 max), sans slot vide', () => {
    const path = buildItemPath({
      totalGames: 100,
      slots: [
        { slot: 4, games: 40, items: [it3(1, 20), it3(2, 10), it3(3, 5), it3(4, 5)] },
        { slot: 1, games: 90, items: [it3(9, 90)] },
      ],
      starters: [set([1056], 60), set([1054], 30)],
      cores: [set([3068, 3075, 3110], 40)],
    })
    expect(path.starter?.items).toEqual([1056])
    expect(path.core?.items).toEqual([3068, 3075, 3110])
    expect(path.later.map(c => c.slot)).toEqual([4])
    expect(path.later[0]?.items.map(i => i.itemId)).toEqual([1, 2, 3])
  })

  it('réponse ancienne (sans starters/cores) : blocs absents', () => {
    const path = buildItemPath({ totalGames: 10, slots: [] })
    expect(path).toEqual({ starter: null, core: null, later: [] })
  })
})

describe('colonne items de départ', () => {
  const set = (items: number[], games: number) => ({
    items,
    games,
    wins: 0,
    winrate: 50,
    pickrate: 10,
  })
  it('sets de départ triés par parties, vide sans données', () => {
    const rows = starterRows({
      totalGames: 100,
      slots: [],
      starters: [set([1055], 10), set([1056, 2003], 40)],
    })
    expect(rows.map(r => r.items)).toEqual([[1056, 2003], [1055]])
    expect(starterRows({ totalGames: 0, slots: [] })).toEqual([])
  })
})
