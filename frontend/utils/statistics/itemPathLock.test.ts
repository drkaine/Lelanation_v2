import { describe, expect, it } from 'vitest'
import {
  ITEM_LOCK_MAX,
  itemsAcrossSlots,
  itemPathQuery,
  laneBadges,
  mergeLockedColumns,
  popularAndWinning,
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

describe('toggleItemLock : verrou sur n’importe quelle colonne', () => {
  it('verrouille une colonne quelconque, sans ordre imposé', () => {
    expect(toggleItemLock([], 0, 3068)).toEqual([3068])
    expect(toggleItemLock([], 2, 3075)).toEqual([null, null, 3075])
    expect(toggleItemLock([null, null, 3075], 0, 3068)).toEqual([3068, null, 3075])
  })
  it('re-clic : déverrouille cette colonne seulement, trous de fin retirés', () => {
    expect(toggleItemLock([3068, 3047], 0, 3068)).toEqual([null, 3047])
    expect(toggleItemLock([3068, null, 3075], 2, 3075)).toEqual([3068])
    expect(toggleItemLock([null, 3047], 1, 3047)).toEqual([])
  })
  it('autre item dans une colonne verrouillée : remplace, garde les autres', () => {
    expect(toggleItemLock([3068, 3047], 0, 6662)).toEqual([6662, 3047])
  })
  it('plafonné', () => {
    expect(ITEM_LOCK_MAX).toBe(3)
    expect(toggleItemLock([1, 2, 3], 3, 4)).toEqual([1, 2, 3])
  })
})

describe('itemPathQuery', () => {
  it('path et adversaire en query, colonne libre = vide', () => {
    expect(itemPathQuery([], null)).toBe('')
    expect(itemPathQuery([3068, 3047], null)).toBe('path=3068%2C3047')
    expect(itemPathQuery([3068], 122)).toBe('path=3068&opponent=122')
    expect(itemPathQuery([], 122)).toBe('opponent=122')
    expect(itemPathQuery([null, null, 3075], null)).toBe('path=%2C%2C3075')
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
  it('sans verrou : colonnes de base, les 3 premières verrouillables', () => {
    const out = mergeLockedColumns(base, null, [])
    expect(out.map(c => c.slot)).toEqual([1, 0, 2, 3])
    expect(out.map(c => c.lockable)).toEqual([true, true, true, false])
  })
  it('verrou : colonne verrouillée = base marquée, suivantes = données du chemin', () => {
    const out = mergeLockedColumns(base, pathData, [3068])
    expect(out[0]!.items.find(i => i.itemId === 3068)!.locked).toBe(true)
    expect(out[0]!.items.find(i => i.itemId === 6662)!.locked).toBe(false)
    expect(out[0]!.lockable).toBe(true)
    expect(out[1]!.items.map(i => i.itemId)).toEqual([3111])
    expect(out[1]!.items[0]!.lane).toEqual({ laneEconomy: 'smallAdvantage' })
    expect(out[1]!.lockable).toBe(true)
    expect(out[2]!.lockable).toBe(true)
    expect(out[3]!.lockable).toBe(false)
  })
  it('verrou plus loin : colonnes libres avant lui conditionnelles, temps d’achat de base si absent', () => {
    const data: ItemPathResponse = {
      ...pathData,
      locked: [null, null, 3075],
      slots: [{ slot: 1, games: 60, items: [{ ...item(6662, 40), avgTimestampMs: 0 }] }],
    }
    const out = mergeLockedColumns(base, data, [null, null, 3075])
    expect(out[0]!.items.map(i => [i.itemId, i.avgTimestampMs])).toEqual([[6662, 600_000]])
    expect(out[2]!.items.map(i => [i.itemId, i.locked])).toEqual([[3075, true]])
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
  it('sans verrou : items de base enrichis du profil de lane reçu', () => {
    const out = mergeLockedColumns(base, { ...pathData, locked: [] }, [])
    const col0 = out.find(c => c.slot === 0)!
    expect(col0.items.find(i => i.itemId === 3111)!.lane).toEqual({
      laneEconomy: 'smallAdvantage',
    })
    expect(col0.items.find(i => i.itemId === 3047)!.lane).toBeUndefined()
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

describe('popularAndWinning : sections Populaires / Gagnants d’une carte', () => {
  const w = (itemId: number, games: number, winrate: number) => ({
    ...item(itemId, games),
    winrate,
  })
  const items = [w(1, 500, 49), w(2, 300, 52), w(3, 100, 58), w(4, 5, 80), w(5, 50, 55)]
  it('populaires : par parties ; gagnants : par WR, échantillon minimum', () => {
    const out = popularAndWinning(items, { limit: 3, minShare: 0.05 })
    expect(out.popular.map(i => i.itemId)).toEqual([1, 2, 3])
    expect(out.winning.map(i => i.itemId)).toEqual([3, 5, 2])
  })
  it('vide : deux listes vides', () => {
    expect(popularAndWinning([], { limit: 3, minShare: 0.05 })).toEqual({
      popular: [],
      winning: [],
    })
  })
})

describe('itemsAcrossSlots : cartes tous slots confondus', () => {
  it('fusionne un item présent dans plusieurs slots, pickrate sur les parties', () => {
    const cols = [
      { items: [{ itemId: 3068, games: 30, wins: 15, winrate: 50 }] },
      {
        items: [
          { itemId: 3068, games: 10, winrate: 80 },
          { itemId: 3047, games: 20, wins: 12, winrate: 60 },
        ],
      },
    ]
    expect(itemsAcrossSlots(cols, 100)).toEqual([
      { itemId: 3068, games: 40, wins: 23, winrate: 57.5, pickrate: 40 },
      { itemId: 3047, games: 20, wins: 12, winrate: 60, pickrate: 20 },
    ])
  })
  it('sans parties : pickrate 0', () => {
    expect(
      itemsAcrossSlots([{ items: [{ itemId: 1, games: 2, wins: 1, winrate: 50 }] }], 0)[0]!.pickrate
    ).toBe(0)
  })
  it('sans bottes (slot 0) ni starters', () => {
    const cols = [
      {
        slot: 1,
        items: [
          { itemId: 3068, games: 30, wins: 15, winrate: 50 },
          { itemId: 1054, games: 5, wins: 2, winrate: 40 },
        ],
      },
      { slot: 0, items: [{ itemId: 3047, games: 20, wins: 12, winrate: 60 }] },
    ]
    expect(itemsAcrossSlots(cols, 100, { excludeIds: new Set([1054]) }).map(i => i.itemId)).toEqual(
      [3068]
    )
  })
})
