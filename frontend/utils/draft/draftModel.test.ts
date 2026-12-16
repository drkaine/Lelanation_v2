import { describe, expect, it } from 'vitest'
import {
  buildDraftIndex,
  emptyDraft,
  evaluateDraft,
  logit,
  sigmoid,
  smoothRate,
  suggestPicks,
  crossWinrates,
  placeChampion,
  takenChampions,
  suggestBans,
  type DraftPayload,
} from './draftModel'

const payload = (over: Partial<DraftPayload> = {}): DraftPayload => ({
  version: '16.23',
  roles: ['TOP', 'JUNGLE', 'MIDDLE', 'BOTTOM', 'UTILITY'],
  totalGames: 1000,
  champions: [
    [1, 0, 1000, 550], // 55 % top
    [2, 0, 1000, 450], // 45 % top
    [3, 1, 1000, 500], // 50 % jungle
    [4, 2, 1000, 500],
    [5, 1, 10, 9], // peu joué
  ],
  allies: [],
  enemies: [],
  ...over,
})

describe('maths', () => {
  it('logit/sigmoid inverses', () => {
    expect(sigmoid(logit(0.62))).toBeCloseTo(0.62, 10)
    expect(logit(0.5)).toBe(0)
  })
  it('lissage bayésien vers la prior', () => {
    expect(smoothRate(9, 10, 0.5, 50)).toBeCloseTo((9 + 25) / 60, 10)
    expect(smoothRate(0, 0, 0.53, 50)).toBeCloseTo(0.53, 10)
  })
})

describe('evaluateDraft', () => {
  it('draft vide → 50 %', () => {
    const idx = buildDraftIndex(payload())
    expect(evaluateDraft(idx, emptyDraft()).winProbability).toBeCloseTo(0.5, 10)
  })

  it('champion seul : winrate lissé, symétrique entre équipes', () => {
    const idx = buildDraftIndex(payload())
    const d = emptyDraft()
    d.ally[0] = 1
    const ally = evaluateDraft(idx, d)
    expect(ally.winProbability).toBeGreaterThan(0.53)
    expect(ally.winProbability).toBeLessThan(0.55)
    const d2 = emptyDraft()
    d2.enemy[0] = 1
    expect(evaluateDraft(idx, d2).winProbability).toBeCloseTo(1 - ally.winProbability, 10)
  })

  it('peu de parties → tiré vers 50 %', () => {
    const idx = buildDraftIndex(payload())
    const d = emptyDraft()
    d.ally[1] = 5
    expect(evaluateDraft(idx, d).winProbability).toBeLessThan(0.6)
  })

  it('synergie alliée : écart au winrate attendu, quel que soit le sens de la paire', () => {
    const idx = buildDraftIndex(
      payload({ allies: [[1, 0, 3, 1, 2000, 1300]] }) // 65 % vs ~55 % attendu
    )
    const d = emptyDraft()
    d.ally[0] = 1
    d.ally[1] = 3
    const r = evaluateDraft(idx, d)
    const syn = r.contributions.find(c => c.kind === 'synergy')!
    expect(syn.team).toBe('ally')
    expect(syn.delta).toBeGreaterThan(0.05)
    expect(syn.games).toBe(2000)
    expect(r.winProbability).toBeGreaterThan(0.6)
  })

  it('affrontement : perspective ally inversée quand la paire est stockée côté ennemi', () => {
    // stocké : 1 TOP vs 2 TOP, 1 gagne 70 %
    const idx = buildDraftIndex(payload({ enemies: [[1, 0, 2, 0, 2000, 1400]] }))
    const d = emptyDraft()
    d.ally[0] = 2
    d.enemy[0] = 1
    const r = evaluateDraft(idx, d)
    const m = r.contributions.find(c => c.kind === 'matchup')!
    expect(m.delta).toBeLessThan(0) // défavorable pour ally (2)
    expect(r.winProbability).toBeLessThan(0.4)
  })

  it('contributions triées par impact absolu', () => {
    const idx = buildDraftIndex(payload({ enemies: [[1, 0, 2, 0, 2000, 1400]] }))
    const d = emptyDraft()
    d.ally[0] = 2
    d.enemy[0] = 1
    const deltas = evaluateDraft(idx, d).contributions.map(c => Math.abs(c.delta))
    expect([...deltas].sort((a, b) => b - a)).toEqual(deltas)
  })
})

describe('suggestPicks', () => {
  it('rôle libre : exclut les pris et les peu joués', () => {
    const idx = buildDraftIndex(payload())
    const d = emptyDraft()
    d.enemy[0] = 2
    const s = suggestPicks(idx, d, 'ally', 0, { minGames: 50 })
    expect(s.map(x => x.championId)).toEqual([1])
    expect(s[0]!.delta).toBeGreaterThan(0)
  })

  it('côté ennemi : proba vue de l’ennemi', () => {
    const idx = buildDraftIndex(payload())
    const s = suggestPicks(idx, emptyDraft(), 'enemy', 0, { minGames: 50 })
    expect(s.map(x => x.championId)).toEqual([1, 2])
    expect(s[0]!.winProbability).toBeGreaterThan(0.5)
  })
})

describe('suggestPicks : tri et bans', () => {
  it('classe par winrate du champion sur le rôle, pas par proba de draft', () => {
    // 6 : meilleur winrate top mais anti-synergie forte avec le jungle allié
    const idx = buildDraftIndex(
      payload({
        champions: [
          [1, 0, 1000, 550],
          [6, 0, 1000, 600],
          [3, 1, 1000, 500],
        ],
        allies: [[3, 1, 6, 0, 2000, 400]],
      })
    )
    const d = emptyDraft()
    d.ally[1] = 3
    const s = suggestPicks(idx, d, 'ally', 0, { minGames: 50 })
    expect(s.map(x => x.championId)).toEqual([6, 1])
    expect(s[0]!.winProbability).toBeLessThan(s[1]!.winProbability)
  })

  it('exclut les champions bannis', () => {
    const idx = buildDraftIndex(payload())
    const d = emptyDraft()
    d.bans[7] = 1
    expect(suggestPicks(idx, d, 'ally', 0, { minGames: 50 }).map(x => x.championId)).toEqual([2])
  })
})

describe('suggestBans', () => {
  it('meilleur rôle par champion, winrate décroissant, hors pris/bannis et peu joués', () => {
    const idx = buildDraftIndex(payload({ champions: [...payload().champions, [2, 2, 1000, 600]] }))
    const d = emptyDraft()
    d.ally[1] = 3
    const s = suggestBans(idx, d, { minGames: 50 })
    expect(s.map(x => [x.championId, x.role])).toEqual([
      [2, 2],
      [1, 0],
      [4, 2],
    ])
    expect(suggestBans(idx, d, { minGames: 50, limit: 1 })).toHaveLength(1)
  })
})

describe('placeChampion', () => {
  it('draft vide : 10 slots de ban vides', () => {
    expect(emptyDraft().bans).toEqual(Array(10).fill(null))
  })

  it('un champion n’apparaît qu’une fois (picks et bans)', () => {
    let d = emptyDraft()
    d = placeChampion(d, { kind: 'pick', team: 'ally', role: 0 }, 1)
    d = placeChampion(d, { kind: 'ban', index: 6 }, 1)
    expect(d.ally[0]).toBeNull()
    expect(d.bans[6]).toBe(1)
    d = placeChampion(d, { kind: 'pick', team: 'enemy', role: 2 }, 1)
    expect(d.bans[6]).toBeNull()
    expect(d.enemy[2]).toBe(1)
    expect([...takenChampions(d)]).toEqual([1])
  })

  it('null vide le slot, sans muter l’entrée', () => {
    const d0 = placeChampion(emptyDraft(), { kind: 'ban', index: 0 }, 5)
    const d1 = placeChampion(d0, { kind: 'ban', index: 0 }, null)
    expect(d0.bans[0]).toBe(5)
    expect(d1.bans[0]).toBeNull()
  })
})

describe('crossWinrates', () => {
  const payload = {
    version: '16.23',
    roles: ['TOP', 'JUNGLE', 'MIDDLE', 'BOTTOM', 'UTILITY'],
    totalGames: 100,
    champions: [
      [1, 0, 100, 50],
      [2, 1, 100, 50],
      [3, 0, 100, 50],
    ] as [number, number, number, number][],
    allies: [[1, 0, 2, 1, 40, 30]] as [number, number, number, number, number, number][],
    enemies: [[1, 0, 3, 0, 20, 5]] as [number, number, number, number, number, number][],
  }
  it('matrice alliés × ennemis et alliés × alliés, null si slot vide', () => {
    const idx = buildDraftIndex(payload)
    const draft = { ally: [1, 2, null, null, null], enemy: [3, null, null, null, null] }
    const x = crossWinrates(idx, draft)
    expect(x.matchups[0]![0]).toEqual({ games: 20, winrate: 0.25 })
    expect(x.matchups[1]![0]).toEqual({ games: 0, winrate: null })
    expect(x.matchups[0]![1]).toBeNull()
    expect(x.matchups[2]![0]).toBeNull()
    expect(x.synergies[0]![1]).toEqual({ games: 40, winrate: 0.75 })
    expect(x.synergies[1]![0]).toEqual({ games: 40, winrate: 0.75 })
    expect(x.synergies[0]![0]).toBeNull()
    expect(x.enemySynergies.flat().every(c => c === null)).toBe(true)
  })
  it('point de vue ennemi : winrate inversé', () => {
    const idx = buildDraftIndex(payload)
    const x = crossWinrates(idx, {
      ally: [3, null, null, null, null],
      enemy: [1, null, null, null, null],
    })
    expect(x.matchups[0]![0]).toEqual({ games: 20, winrate: 0.75 })
  })
  it('duo ennemi', () => {
    const idx = buildDraftIndex(payload)
    const x = crossWinrates(idx, {
      ally: [null, null, null, null, null],
      enemy: [1, 2, null, null, null],
    })
    expect(x.enemySynergies[0]![1]).toEqual({ games: 40, winrate: 0.75 })
  })
  it('duel absent aux rôles exacts : repli tous rôles confondus, marqué', () => {
    const idx = buildDraftIndex({
      ...payload,
      enemies: [
        [1, 2, 3, 1, 30, 18], // 1 mid vs 3 jungle
        [3, 0, 1, 0, 10, 6], // 3 top vs 1 top, vu de 3 → 1 gagne 4/10
      ],
    })
    // 1 joué jungle, 3 joué bot : aucun duel exact → somme 30 + 10 parties, 18 + 4 victoires.
    const x = crossWinrates(idx, {
      ally: [null, 1, null, null, null],
      enemy: [null, null, null, 3, null],
    })
    expect(x.matchups[1]![3]).toEqual({ games: 40, winrate: 22 / 40, anyRole: true })
  })
  it('duel exact présent : pas de repli', () => {
    const idx = buildDraftIndex({
      ...payload,
      enemies: [
        [1, 0, 3, 0, 20, 5],
        [1, 2, 3, 1, 30, 18],
      ],
    })
    const x = crossWinrates(idx, {
      ally: [1, null, null, null, null],
      enemy: [3, null, null, null, null],
    })
    expect(x.matchups[0]![0]).toEqual({ games: 20, winrate: 0.25 })
  })
  it('duo absent aux rôles exacts : repli tous rôles confondus', () => {
    const idx = buildDraftIndex({ ...payload, allies: [[1, 0, 2, 1, 40, 30]] })
    const x = crossWinrates(idx, {
      ally: [null, null, 2, 1, null],
      enemy: [null, null, null, null, null],
    })
    expect(x.synergies[2]![3]).toEqual({ games: 40, winrate: 0.75, anyRole: true })
  })
})
