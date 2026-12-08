import type { YouTubeVideo } from '~/types/youtube'
import { listAllYouTubeVideosFromDisk } from '~/utils/youtubeCatalog'
import {
  listChampionsFromIndex,
  readCurrentGameVersion,
  resolveFrontendRoot,
} from '~/utils/seoCatalog'
import { lolSeasonFromGameVersion } from '~/utils/lolSeason'
import { slimGuideVideos } from '~/utils/championGuideVideos'
import { totalGuideCount } from '~/utils/guideCount'
import type { MatchupGuidesByChampion } from '~/utils/matchupGuidesSheet'

type TierRow = {
  rank: number
  championId: number
  tier: string
  mainRole: string
}

type EnrichedTierRow = TierRow & {
  championName: string
  championImage: string
}

const HOME_ROLES = ['TOP', 'JUNGLE', 'MIDDLE', 'BOTTOM', 'SUPPORT'] as const
const HOME_DATA_CACHE_TTL_MS = 60_000

let homeDataCache: { expiresAt: number; payload: unknown } | null = null

function normalizeRole(role: string): string {
  const r = role.trim().toUpperCase()
  return r === 'UTILITY' ? 'SUPPORT' : r
}

function resolveBackendBase(): string {
  const configured = String(useRuntimeConfig().public.apiBase || '').trim()
  if (configured) return configured.replace(/\/$/, '')
  return 'http://127.0.0.1:3500'
}

function sortVideosByDate(videos: YouTubeVideo[]): YouTubeVideo[] {
  return [...videos].sort(
    (a, b) => new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime()
  )
}

export default defineEventHandler(async event => {
  setHeader(event, 'Cache-Control', 'public, max-age=60, s-maxage=60, stale-while-revalidate=300')

  const now = Date.now()
  if (homeDataCache && homeDataCache.expiresAt > now) {
    return homeDataCache.payload
  }

  const frontendRoot = resolveFrontendRoot()
  const fallbackPatch = readCurrentGameVersion(frontendRoot)
  const apiBase = resolveBackendBase()
  const degradedReasons: string[] = []

  const recentPayload = await $fetch<{ totalBuilds?: number; builds?: unknown[] }>(
    `${apiBase}/api/builds/recent?limit=6`
  ).catch(() => {
    degradedReasons.push('recentBuilds')
    return { totalBuilds: 0, builds: [] as unknown[] }
  })

  const tierPayload = await $fetch<{ patch?: string; rows?: TierRow[] }>(
    `${apiBase}/api/stats/tier-list?rankTier=all`
  ).catch((): { patch?: string; rows?: TierRow[] } => {
    degradedReasons.push('tierList')
    return { rows: [] }
  })

  const patch = tierPayload.patch ?? fallbackPatch
  const overviewPayload = await $fetch<{ totalMatches?: number }>(
    `${apiBase}/api/stats/overview?version=${encodeURIComponent(patch)}`
  ).catch(() => {
    degradedReasons.push('overview')
    return { totalMatches: 0 }
  })

  const tierRows = tierPayload.rows ?? []
  const championIndex = listChampionsFromIndex(frontendRoot, fallbackPatch)
  const championByKey = new Map(
    championIndex.map(champion => [Number(champion.key), champion] as const)
  )

  const enrichTierRow = (row: TierRow): EnrichedTierRow => {
    const champion = championByKey.get(row.championId)
    const championName = champion?.name ?? String(row.championId)
    const championImage =
      champion?.image?.full ?? (champion?.id ? `${champion.id}.png` : `${row.championId}.png`)
    return {
      ...row,
      championName,
      championImage,
    }
  }

  const tierByRole = HOME_ROLES.map(role => ({
    role,
    champions: tierRows
      .filter(row => normalizeRole(row.mainRole) === role)
      .sort((a, b) => a.rank - b.rank)
      .slice(0, 5)
      .map(enrichTierRow),
  }))

  const allVideos = listAllYouTubeVideosFromDisk(frontendRoot)
  const sortedVideos = sortVideosByDate(allVideos)

  // Same sources as /guides/champion (route cached server-side, sheet read at most hourly).
  const matchupGuides = await $fetch<MatchupGuidesByChampion>('/matchup-guides.json').catch(
    (): MatchupGuidesByChampion => {
      degradedReasons.push('matchupGuides')
      return {}
    }
  )
  const guideCount = totalGuideCount(
    slimGuideVideos(allVideos),
    championIndex.flatMap(champion => (champion.name ? [champion.name] : [])),
    matchupGuides
  )

  const payload = {
    patch,
    season: lolSeasonFromGameVersion(patch),
    recentBuilds: recentPayload.builds ?? [],
    totalBuilds: recentPayload.totalBuilds ?? 0,
    tierByRole,
    patchMatchCount: overviewPayload.totalMatches ?? 0,
    videoCount: sortedVideos.length,
    guideCount,
    latestVideos: sortedVideos.slice(0, 6),
    degraded: degradedReasons.length > 0,
    degradedReasons,
  }

  if (degradedReasons.length === 0) {
    homeDataCache = { expiresAt: now + HOME_DATA_CACHE_TTL_MS, payload }
  }

  return payload
})
