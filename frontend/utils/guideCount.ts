import { parseChampionGuideTitle, type GuideVideoRef } from './championGuideVideos'
import type { MatchupGuidesByChampion } from './matchupGuidesSheet'

/** Guides de /guides/champion : vidéos guides (distinctes) + guides matchups du sheet. */
export function totalGuideCount(
  videos: readonly GuideVideoRef[],
  championNames: readonly string[],
  matchups: MatchupGuidesByChampion
): number {
  const videoIds = new Set<string>()
  for (const video of videos) {
    if (championNames.some(name => parseChampionGuideTitle(video.title ?? '', name))) {
      videoIds.add(video.id)
    }
  }
  let matchupCount = 0
  for (const guides of Object.values(matchups)) {
    matchupCount += Array.isArray(guides) ? guides.length : 0
  }
  return videoIds.size + matchupCount
}
