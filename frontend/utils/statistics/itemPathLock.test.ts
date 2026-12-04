import { describe, expect, it } from 'vitest'
import {
  ITEM_LOCK_MAX,
  itemPathQuery,
  laneBadges,
  mergeLockedColumns,
  toggleItemLock,
  type ItemPathResponse,
} from './itemPathLock'
import type { ItemSlotColumn } from './itemSlotColumns'

const item = (itemId: number, games = 10) => ({
  itemId,
  games,
  wins: 5,
  winrate: 50,
  pickrate: 10,
  avgTimestampMs: 600_000,
})
const base: ItemSlotColumn[] = [
  { slot: 1, games: 100, items: [item(3068), item(6662)] },
  { slot: 0, games: 100, items: [item(3047), item(3111)] },
  { slot: 2, games: 80, items: [item(3075)] },
  { slot: 3, games: 50, items: [item(3143)] },
]

describe('toggleItemLock : verrou séquentiel par colonne', () => {
  it('ajoute dans la 1re colonne libre seulement', () => {
    expect(toggleItemLock([], 0, 3068)).toEqual([3068])
    expect(toggleItemLock([3068], 1, 3047)).toEqual([3068, 3047])
    expect(toggleItemLock([], 2, 3075)).toEqual([])
  })
  it('re-clic sur un item verrouillé : déverrouille lui et la suite', () => {
    expect(toggleItemLock([3068, 3047], 0, 3068)).toEqual([])
    expect(toggleItemLock([3068, 3047], 1, 3047)).toEqual([3068])
  })
  it('autre item dans une colonne verrouillée : remplace et coupe la suite', () => {
    expect(toggleItemLock([3068, 3047], 0, 6662)).toEqual([6662])
  })
  it('plafonné', () => {
    expect(ITEM_LOCK_MAX).toBe(3)
    expect(toggleItemLock([1, 2, 3], 3, 4)).toEqual([1, 2, 3])
  })
})

describe('itemPathQuery', () => {
  it('path et adversaire en query', () => {
    expect(itemPathQuery([], null)).toBe('')
    expect(itemPathQuery([3068, 3047], null)).toBe('path=3068%2C3047')
    expect(itemPathQuery([3068], 122)).toBe('path=3068&opponent=122')
    expect(itemPathQuery([], 122)).toBe('opponent=122')
  })
})

describe('mergeLockedColumns : colonnes verrouillées figées, suivantes conditionnelles', () => {
  const pathData: ItemPathResponse = {
    locked: [3068],
    opponentChampionId: null,
    lockedGames: 60,
    slots: [
      {
        slot: 0,
        games: 60,
        items: [{ ...item(3111, 40), lane: { laneEconomy: 'smallAdvantage' }, laneScore: 30 }],
      },
      { slot: 2, games: 50, items: [{ ...item(3075, 50), lane: {}, laneScore: 0 }] },
    ],
    opponents: [],
  }
  it('sans verrou : colonnes de base, 1re colonne verrouillable', () => {
    const out = mergeLockedColumns(base, null, [])
    expect(out.map(c => c.slot)).toEqual([1, 0, 2, 3])
    expect(out[0]!.lockable).toBe(true)
    expect(out[1]!.lockable).toBe(false)
  })
  it('verrou : colonne verrouillée = base marquée, suivantes = données du chemin', () => {
    const out = mergeLockedColumns(base, pathData, [3068])
    expect(out[0]!.items.find(i => i.itemId === 3068)!.locked).toBe(true)
    expect(out[0]!.items.find(i => i.itemId === 6662)!.locked).toBe(false)
    expect(out[0]!.lockable).toBe(true)
    expect(out[1]!.items.map(i => i.itemId)).toEqual([3111])
    expect(out[1]!.items[0]!.lane).toEqual({ laneEconomy: 'smallAdvantage' })
    expect(out[1]!.lockable).toBe(true)
    expect(out[2]!.lockable).toBe(false)
  })
  it('données reçues sans verrou ni adversaire : tous les items de base, comme avant', () => {
    const out = mergeLockedColumns(base, { ...pathData, locked: [] }, [])
    expect(out.map(c => c.items.map(i => i.itemId))).toEqual([
      [3068, 6662],
      [3047, 3111],
      [3075],
      [3143],
    ])
  })
  it('colonne absente des données du chemin : vide', () => {
    const out = mergeLockedColumns(base, pathData, [3068])
    expect(out[3]!.items).toEqual([])
  })
})

describe('laneBadges : signaux non neutres, les plus forts d’abord', () => {
  it('trie par intensité, ton good/bad, plafonné', () => {
    const out = laneBadges(
      {
        early: 'even',
        laneEconomy: 'smallAdvantage',
        kills: 'bigDisadvantage',
        cs: 'mediumAdvantage',
        vision: 'smallDisadvantage',
      },
      3
    )
    expect(out).toEqual([
      { key: 'kills', level: 'bigDisadvantage', tone: 'bad' },
      { key: 'cs', level: 'mediumAdvantage', tone: 'good' },
      { key: 'laneEconomy', level: 'smallAdvantage', tone: 'good' },
    ])
  })
  it('absent : aucun badge', () => {
    expect(laneBadges(undefined, 3)).toEqual([])
  })
})
