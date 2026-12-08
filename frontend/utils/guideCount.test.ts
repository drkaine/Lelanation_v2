import { describe, expect, it } from 'vitest'
import { totalGuideCount } from './guideCount'
import type { MatchupGuidesByChampion } from './matchupGuidesSheet'

describe('totalGuideCount', () => {
  it('adds distinct champion guide videos and every matchup guide', () => {
    const videos = [
      { id: 'a', title: 'Guide macro Ahri mid' },
      { id: 'a', title: 'Guide macro Ahri mid' },
      { id: 'b', title: 'Guide micro Garen top' },
      { id: 'c', title: 'Vlog du dimanche' },
    ]
    const matchups = {
      Ahri: [{}, {}],
      Garen: [{}],
    } as unknown as MatchupGuidesByChampion
    expect(totalGuideCount(videos, ['Ahri', 'Garen'], matchups)).toBe(5)
  })

  it('is zero without data', () => {
    expect(totalGuideCount([], [], {})).toBe(0)
  })
})
