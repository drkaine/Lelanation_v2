import { describe, expect, test } from 'vitest'
import {
  buildInfographicData,
  pickPatchToGenerate,
  type ChampionNameMap,
  type RawPatchStats,
} from '../../../../src/infographic/patchInfographicData.js'

const names: ChampionNameMap = new Map([
  [1, { id: 'Annie', en: 'Annie', fr: 'Annie' }],
  [2, { id: 'Olaf', en: 'Olaf', fr: 'Olaf' }],
  [3, { id: 'MonkeyKing', en: 'Wukong', fr: 'Wukong' }],
  [4, { id: 'Nunu', en: 'Nunu & Willump', fr: 'Nunu et Willump' }],
])

const role = (games: number, winrate: number) => ({ games, winrate })

function raw(): RawPatchStats {
  return {
    champions: {
      totalMatches: 1000,
      champions: [
        { championId: 1, games: 500, winrate: 50, banrate: 10, byRole: { MIDDLE: role(450, 51), SUPPORT: role(50, 40) } },
        { championId: 2, games: 300, winrate: 53, banrate: 40, byRole: { TOP: role(200, 53), JUNGLE: role(100, 52) } },
        { championId: 3, games: 100, winrate: 55, banrate: 5, byRole: { JUNGLE: role(90, 56), TOP: role(10, 40) } },
        { championId: 4, games: 10, winrate: 70, banrate: 1, byRole: { BOTTOM: role(10, 70) } },
        { championId: 99, games: 50, winrate: 50, banrate: 0, byRole: {} },
      ],
    },
    sides: { sideWinrate: { blue: { winrate: 49.2 }, red: { winrate: 50.8 } } },
    abandons: { earlySurrenderRate: 2.3, surrenderRate: 28.76 },
    otpChampions: { champions: [{ games: 30 }, { games: 3 }] },
    teams: { objectiveFirstWinrateGlobal: { firstBlood: 57.3, inhibitor: 90.46, baron: 80.77 } },
    duration: {
      buckets: [
        { durationMin: 5, matchCount: 100 },
        { durationMin: 15, matchCount: 10 },
        { durationMin: 25, matchCount: 30 },
        { durationMin: 27, matchCount: 20 },
        { durationMin: 50, matchCount: 40 },
      ],
    },
  }
}

describe('buildInfographicData', () => {
  const d = buildInfographicData(raw(), names, '16.23', 'EUW1')

  test('header fields', () => {
    expect(d).toMatchObject({ patch: '16.23', region: 'EUW1', matches: 1000, blue: 49.2, red: 50.8 })
  })

  test('surrender = early + normal surrender; OTP share of champion games', () => {
    expect(d.surrender).toBe(31.06)
    // 33 parties OTP / 960 parties champions (tous, y compris inconnus)
    expect(d.otp).toBe(3.44)
  })

  test('most played sorted by games, pick rate per match, unknown champions skipped', () => {
    expect(d.pop.map((c) => c.id)).toEqual(['Annie', 'Olaf', 'MonkeyKing', 'Nunu'])
    expect(d.pop[0]).toMatchObject({ pop: 50, wr: 50, ban: 10, name: { fr: 'Annie', en: 'Annie' } })
    expect(d.pop[3].name).toEqual({ fr: 'Nunu et Willump', en: 'Nunu & Willump' })
  })

  test('best winrate ignores champions under 2% pick rate', () => {
    expect(d.wr.map((c) => c.id)).toEqual(['MonkeyKing', 'Olaf', 'Annie'])
  })

  test('most banned sorted by ban rate', () => {
    expect(d.ban.map((c) => c.id)).toEqual(['Olaf', 'Annie', 'MonkeyKing', 'Nunu'])
  })

  test('role kings: most games in each role, role-specific stats, missing roles skipped', () => {
    expect(d.roles.map((r) => [r.role, r.id, r.pop, r.wr])).toEqual([
      ['TOP', 'Olaf', 20, 53],
      ['JUNGLE', 'Olaf', 10, 52],
      ['MIDDLE', 'Annie', 45, 51],
      ['BOTTOM', 'Nunu', 1, 70],
      ['SUPPORT', 'Annie', 5, 40],
    ])
  })

  test('objectives sorted descending', () => {
    expect(d.obj).toEqual([
      ['inhibitor', 90.46],
      ['baron', 80.77],
      ['firstBlood', 57.3],
    ])
  })

  test('durations: remakes (<15 min) excluded, 5-min buckets up to 45+', () => {
    expect(d.dur.map((x) => x.label)).toEqual(['15-20', '20-25', '25-30', '30-35', '35-40', '40-45', '45+'])
    expect(d.dur.map((x) => x.pct)).toEqual([10, 0, 50, 0, 0, 0, 40])
  })
})

describe('pickPatchToGenerate', () => {
  const versions = [
    { version: '16.9', matchCount: 9000 },
    { version: '16.10', matchCount: 6000 },
    { version: '16.8', matchCount: 100 },
  ]

  test('previous patch closes once the newest has enough matches', () => {
    expect(pickPatchToGenerate(versions, new Set(), 5000)).toBe('16.9')
  })

  test('numeric version order, not string order', () => {
    expect(pickPatchToGenerate(versions, new Set(), 1)).toBe('16.9')
  })

  test('waits while the newest patch is too young', () => {
    expect(pickPatchToGenerate(versions, new Set(), 7000)).toBeNull()
  })

  test('nothing when the closed patch is already generated', () => {
    expect(pickPatchToGenerate(versions, new Set(['16.9']), 5000)).toBeNull()
  })

  test('nothing with a single patch', () => {
    expect(pickPatchToGenerate([{ version: '16.23', matchCount: 400000 }], new Set(), 1)).toBeNull()
  })
})
