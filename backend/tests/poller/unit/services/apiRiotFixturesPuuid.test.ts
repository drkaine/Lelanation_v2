import { describe, expect, it, vi } from 'vitest'
import { findPuuidWithMatchIds } from '../../../../src/services/ApiRiotFixturesService.js'

describe('findPuuidWithMatchIds', () => {
  it('skips players without games on the patch and keeps the first one with games', async () => {
    const fetchIds = vi.fn(async (puuid: string) => (puuid === 'c' ? ['EUW1_1', 'EUW1_2'] : []))
    const found = await findPuuidWithMatchIds(['a', 'b', 'c', 'd'], fetchIds, { pauseMs: 0 })
    expect(found).toEqual({ puuid: 'c', matchIds: ['EUW1_1', 'EUW1_2'] })
    expect(fetchIds).toHaveBeenCalledTimes(3)
  })

  it('ignores blank puuids', async () => {
    const fetchIds = vi.fn(async () => ['EUW1_9'])
    expect(await findPuuidWithMatchIds(['', '  ', 'z'], fetchIds, { pauseMs: 0 })).toEqual({ puuid: 'z', matchIds: ['EUW1_9'] })
    expect(fetchIds).toHaveBeenCalledWith('z')
  })

  it('stops after maxCandidates and throws match_ids_empty', async () => {
    const fetchIds = vi.fn(async () => [])
    await expect(findPuuidWithMatchIds(['a', 'b', 'c'], fetchIds, { maxCandidates: 2, pauseMs: 0 })).rejects.toThrow('match_ids_empty')
    expect(fetchIds).toHaveBeenCalledTimes(2)
  })

  it('throws league_exp_missing_puuid when no usable puuid', async () => {
    await expect(findPuuidWithMatchIds(['', ' '], async () => ['x'], { pauseMs: 0 })).rejects.toThrow('league_exp_missing_puuid')
  })
})
