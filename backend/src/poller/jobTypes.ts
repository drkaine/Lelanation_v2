import type { MatchDto, MatchTimelineDto } from '../riot/types.js'

export interface MatchDataJob {
  matchId: string
  region: string
  patch: string
  rankTier: string
  matchData: MatchDto
  timeline: MatchTimelineDto
}
