/** Formatage partagé par les onglets admin. */

export function formatAdminRelative(
  iso: string | null | undefined,
  nowMs: number = Date.now()
): string {
  if (!iso || typeof iso !== 'string') return '—'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '—'
  const diffMin = Math.floor((nowMs - d.getTime()) / 60000)
  if (diffMin < 1) return 'à l’instant'
  if (diffMin < 60) return `il y a ${diffMin} min`
  const diffH = Math.floor(diffMin / 60)
  if (diffH < 24) return `il y a ${diffH} h`
  return d.toLocaleString('fr-FR', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

export function formatAdminDate(iso: string | null | undefined): string {
  if (!iso) return '—'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '—'
  return d.toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })
}

export function formatAdminAge(seconds: number | null | undefined): string {
  if (seconds == null || !Number.isFinite(seconds)) return '—'
  if (seconds < 60) return `${Math.round(seconds)} s`
  if (seconds < 3600) return `${Math.floor(seconds / 60)} min`
  if (seconds < 86400) return `${Math.floor(seconds / 3600)} h`
  return `${Math.floor(seconds / 86400)} j`
}

export function formatAdminCount(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n)) return '—'
  return n.toLocaleString('fr-FR')
}

export type CronRunStatus = 'success' | 'failed' | 'unknown'

export function cronRunStatus(c: {
  lastSuccessAt: string | null
  lastFailureAt: string | null
}): CronRunStatus {
  if (
    c.lastFailureAt &&
    (!c.lastSuccessAt || new Date(c.lastFailureAt) > new Date(c.lastSuccessAt))
  )
    return 'failed'
  return c.lastSuccessAt ? 'success' : 'unknown'
}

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

type RegionCounters = Pick<
  PollerRegionRow,
  'matches1h' | 'matches24h' | 'playersTotal' | 'playersNew1h'
>

export function pollerRegionTotals(rows: RegionCounters[]): RegionCounters {
  return rows.reduce(
    (acc, r) => ({
      matches1h: acc.matches1h + r.matches1h,
      matches24h: acc.matches24h + r.matches24h,
      playersTotal: acc.playersTotal + r.playersTotal,
      playersNew1h: acc.playersNew1h + r.playersNew1h,
    }),
    { matches1h: 0, matches24h: 0, playersTotal: 0, playersNew1h: 0 }
  )
}

export function summarizePollerRegions(
  rows: Array<{ status: PollerRegionStatus }>
): Record<PollerRegionStatus, number> {
  const out: Record<PollerRegionStatus, number> = { live: 0, slow: 0, stopped: 0, idle: 0 }
  for (const r of rows) out[r.status] += 1
  return out
}
