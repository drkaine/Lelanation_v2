/**
 * Admin « poller par région » : joueurs et matchs ingérés par plateforme Riot (`players.region`, `matchs.region`).
 */
import { getStatistiquesPool, isStatistiquesDatabaseConfigured } from '../drizzle/statistiquesDb.js'
import { RegionRouter } from '../poller/RegionRouter.js'
import type { Platform } from '../poller/types.js'

export type PollerRegionStatus = 'live' | 'slow' | 'stopped' | 'idle'

export type PollerRegionRow = {
  region: string
  cluster: string
  playersTotal: number
  playersNew1h: number
  playersSeen1h: number
  matchesTotal: number
  matches1h: number
  matches24h: number
  lastMatchAt: string | null
  lastMatchAgeSec: number | null
  status: PollerRegionStatus
}

export type PlayerRegionCounts = { region: string; total: number; created1h: number; seen1h: number }
export type MatchRegionCounts = {
  region: string
  total: number
  created1h: number
  created24h: number
  lastAt: Date | null
}

const LIVE_MAX_SEC = 15 * 60
const SLOW_MAX_SEC = 2 * 60 * 60

function clusterOf(region: string): string {
  try {
    return RegionRouter.getCluster(region as Platform)
  } catch {
    return 'other'
  }
}

function statusOf(ageSec: number | null): PollerRegionStatus {
  if (ageSec == null) return 'idle'
  if (ageSec <= LIVE_MAX_SEC) return 'live'
  if (ageSec <= SLOW_MAX_SEC) return 'slow'
  return 'stopped'
}

export function buildPollerRegionRows(input: {
  now: Date
  players: PlayerRegionCounts[]
  matches: MatchRegionCounts[]
}): PollerRegionRow[] {
  const byRegion = new Map<string, { p?: PlayerRegionCounts; m?: MatchRegionCounts }>()
  const entry = (region: string) => {
    const key = region.trim().toLowerCase()
    let e = byRegion.get(key)
    if (!e) byRegion.set(key, (e = {}))
    return e
  }
  for (const p of input.players) entry(p.region).p = p
  for (const m of input.matches) entry(m.region).m = m

  const rows = [...byRegion.entries()].map(([region, { p, m }]): PollerRegionRow => {
    const lastAt = m?.lastAt ?? null
    const ageSec = lastAt ? Math.max(0, Math.round((input.now.getTime() - lastAt.getTime()) / 1000)) : null
    return {
      region,
      cluster: clusterOf(region),
      playersTotal: p?.total ?? 0,
      playersNew1h: p?.created1h ?? 0,
      playersSeen1h: p?.seen1h ?? 0,
      matchesTotal: m?.total ?? 0,
      matches1h: m?.created1h ?? 0,
      matches24h: m?.created24h ?? 0,
      lastMatchAt: lastAt ? lastAt.toISOString() : null,
      lastMatchAgeSec: ageSec,
      status: statusOf(ageSec),
    }
  })

  return rows.sort(
    (a, b) =>
      b.matches1h - a.matches1h ||
      b.matches24h - a.matches24h ||
      b.matchesTotal - a.matchesTotal ||
      b.playersTotal - a.playersTotal ||
      a.region.localeCompare(b.region),
  )
}

export type AdminPollerRegionsResult =
  | { ok: true; generatedAt: string; regions: PollerRegionRow[] }
  | { ok: false; error: string }

export async function getAdminPollerRegions(): Promise<AdminPollerRegionsResult> {
  if (!isStatistiquesDatabaseConfigured()) {
    return { ok: false, error: 'Statistiques database is not configured' }
  }
  const now = new Date()
  const since1h = new Date(now.getTime() - 60 * 60 * 1000)
  const since24h = new Date(now.getTime() - 24 * 60 * 60 * 1000)
  const pool = getStatistiquesPool()
  try {
    const [players, matches] = await Promise.all([
      pool.query<{ region: string; total: string; created1h: string; seen1h: string }>(
        `SELECT region,
                COUNT(*)::text AS total,
                COUNT(*) FILTER (WHERE created_at >= $1)::text AS created1h,
                COUNT(*) FILTER (WHERE last_seen >= $1)::text AS seen1h
         FROM players GROUP BY region`,
        [since1h],
      ),
      pool.query<{ region: string; total: string; created1h: string; created24h: string; last_at: Date | null }>(
        `SELECT region,
                COUNT(*)::text AS total,
                COUNT(*) FILTER (WHERE created_at >= $1)::text AS created1h,
                COUNT(*) FILTER (WHERE created_at >= $2)::text AS created24h,
                MAX(created_at) AS last_at
         FROM matchs GROUP BY region`,
        [since1h, since24h],
      ),
    ])
    const n = (s: string | undefined) => parseInt(s ?? '0', 10)
    return {
      ok: true,
      generatedAt: now.toISOString(),
      regions: buildPollerRegionRows({
        now,
        players: players.rows.map((r) => ({
          region: r.region,
          total: n(r.total),
          created1h: n(r.created1h),
          seen1h: n(r.seen1h),
        })),
        matches: matches.rows.map((r) => ({
          region: r.region,
          total: n(r.total),
          created1h: n(r.created1h),
          created24h: n(r.created24h),
          lastAt: r.last_at,
        })),
      }),
    }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) }
  }
}
