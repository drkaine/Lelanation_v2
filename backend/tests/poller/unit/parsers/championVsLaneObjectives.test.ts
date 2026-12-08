import { describe, expect, it } from 'vitest'
import { computeChampionVsLaneMetrics } from '../../../../src/parsers/championVsLaneMetrics.js'

const participant = { participantId: 1, teamId: 100, challenges: {} } as never
const opponent = { participantId: 6, teamId: 200, challenges: {} } as never

const elite = (monsterType: string, killerId: number, assistingParticipantIds: number[] = [], monsterSubType = '') => ({
  type: 'ELITE_MONSTER_KILL',
  timestamp: 600_000,
  monsterType,
  monsterSubType,
  killerId,
  assistingParticipantIds,
})

function run(events: unknown[]) {
  return computeChampionVsLaneMetrics({
    frames: [],
    events: events as never,
    participantId: 1,
    opponentParticipantId: 6,
    participantTeamId: 100,
    opponentTeamId: 200,
    participant,
    opponent,
    participantItems: [],
    opponentItems: [],
    finalInventorySet: new Set(),
    opponentFinalInventorySet: new Set(),
  })
}

describe('computeChampionVsLaneMetrics — objectifs', () => {
  it('compte drakes, héraut et larves (kill/assist, soi/adversaire)', () => {
    const out = run([
      elite('DRAGON', 1, [], 'FIRE_DRAGON'),
      elite('DRAGON', 2, [1], 'EARTH_DRAGON'),
      elite('RIFTHERALD', 6, [1]),
      elite('HORDE', 1, [6]),
    ])
    expect(out.sum_drake_kill).toBe(1)
    expect(out.sum_drake_assist).toBe(1)
    expect(out.sum_herald_kill_by_opponent).toBe(1)
    expect(out.sum_herald_assist).toBe(1)
    expect(out.sum_void_kill).toBe(1)
    expect(out.sum_void_assist_by_opponent).toBe(1)
  })
})
