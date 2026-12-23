import { Router } from 'express'
import { readUnifiedLogTail, parseUnifiedLogLine } from '../../logging/unifiedAppLog.js'
import { getAdminPollerRegions } from '../../services/AdminPollerRegionsService.js'
import { buildRiotPollerAdminPayload } from '../../services/PollerAdminView.js'
import {
  aggregatePollerMetricsFromUnifiedLog,
  type PollerLogSource,
} from '../../services/PollerMetricsFromLog.js'
import {
  loadPollerObservabilityAdminResponse,
  readPollerProcessLogTail,
} from '../../services/PollerMetricsAdminService.js'
import { jsonErrors } from '../../utils/jsonErrors.js'
import { BACKEND_ROOT, ROOT_LOGS_DIR } from '../../utils/adminPaths.js'
import { lineCount } from '../../utils/queryNumbers.js'

const router = Router()

const POLLER_LOGS_MAX_LINES = 1000

router.get('/riot-poller/status', async (_req, res) => {
  const payload = await buildRiotPollerAdminPayload()
  return res.json(payload)
})

/** GET /api/admin/poller/observability — snapshots poller-metrics + files d’attente live. */
router.get('/poller/observability', async (_req, res) => {
  const payload = await loadPollerObservabilityAdminResponse(BACKEND_ROOT, ROOT_LOGS_DIR)
  return res.json(payload)
})

/** GET /api/admin/poller/regions — joueurs et matchs ingérés par région (plateforme Riot). */
router.get('/poller/regions', async (_req, res) => {
  const result = await getAdminPollerRegions()
  if (!result.ok) return res.status(503).json({ error: result.error })
  return res.json(result)
})

/** GET /api/admin/riot-poller/process-logs — tail PM2 stdout/stderr du process poller. */
router.get('/riot-poller/process-logs', jsonErrors(async (req, res) => {
  const lines = lineCount(req.query.lines, POLLER_LOGS_MAX_LINES)
  const stream =
    req.query.stream === 'error' ? 'error' : req.query.stream === 'out' ? 'out' : 'both'
  const { log, files } = await readPollerProcessLogTail(ROOT_LOGS_DIR, { stream, lines })
  return res.json({ log, files, logDir: 'logs' })
}, { log: [] }))

/** GET /api/admin/riot-poller/metrics — agrégation des résumés poller_v3_* dans le log unifié. */
router.get('/riot-poller/metrics', jsonErrors(async (req, res) => {
  const granularity = req.query.granularity === 'day' ? 'day' : 'hour'
  const sourceParam = typeof req.query.source === 'string' ? req.query.source.trim() : 'v3'
  const legacy =
    sourceParam === 'legacy' || process.env.ADMIN_POLLER_LEGACY_LOG_SCRIPTS === '1'
  let sources: PollerLogSource[] = ['poller_v3_1h', 'poller_v3_30m', 'poller_v3_10m']
  if (legacy) {
    sources = ['poller_hourly', 'poller_30m', 'poller_v3_1h', 'poller_v3_30m']
  } else if (sourceParam === '1h' || sourceParam === 'hourly') {
    sources = ['poller_v3_1h']
  } else if (sourceParam === '30m') {
    sources = ['poller_v3_30m']
  } else if (sourceParam === '10m') {
    sources = ['poller_v3_10m']
  }

  const now = new Date()
  const toIso =
    typeof req.query.to === 'string' && req.query.to.trim()
      ? req.query.to.trim()
      : now.toISOString()
  let fromIso: string
  if (typeof req.query.from === 'string' && req.query.from.trim()) {
    fromIso = req.query.from.trim()
  } else if (granularity === 'day') {
    const days = Math.min(Math.max(parseInt(String(req.query.days ?? '14'), 10) || 14, 1), 90)
    fromIso = new Date(now.getTime() - days * 86_400_000).toISOString()
  } else {
    const hours = Math.min(Math.max(parseInt(String(req.query.hours ?? '72'), 10) || 72, 1), 168)
    fromIso = new Date(now.getTime() - hours * 3_600_000).toISOString()
  }

  const { buckets, logPath, linesScanned, matched } = await aggregatePollerMetricsFromUnifiedLog({
    granularity,
    fromIso,
    toIso,
    sources,
  })

  const sum = (fn: (b: (typeof buckets)[0]) => number) => buckets.reduce((a, b) => a + fn(b), 0)
  return res.json({
    granularity,
    fromIso,
    toIso,
    sources,
    logPath,
    linesScanned,
    matchedLines: matched,
    buckets,
    totals: {
      requests: sum((b) => b.requests),
      error429: sum((b) => b.error429),
      error400: sum((b) => b.error400),
      matches: sum((b) => b.matches),
      matchesApiIngestComplete: sum((b) => b.matchesApiIngestComplete),
      participants: sum((b) => b.participants),
      playersPolled: sum((b) => b.playersPolled),
      newPlayers: sum((b) => b.newPlayers),
      rateLimitRefreshPauses: sum((b) => b.rateLimitRefreshPauses),
      rateLimit429Pauses: sum((b) => b.rateLimit429Pauses),
      sampleCount: sum((b) => b.sampleCount),
    },
  })
}, { buckets: [] }))

/** GET /api/admin/riot-api-stats — same payload as riot-poller/status (unified log summaries). */
router.get('/riot-api-stats', async (_req, res) => {
  return res.json(await buildRiotPollerAdminPayload())
})

router.get('/riot-poller/logs', jsonErrors(async (req, res) => {
  const lines = lineCount(req.query.lines, POLLER_LOGS_MAX_LINES)
  const sort = req.query.sort === 'asc' ? 'asc' : 'desc'
  const includeLegacyScripts =
    req.query.legacy === '1' ||
    req.query.includeLegacy === 'true' ||
    process.env.ADMIN_POLLER_LEGACY_LOG_SCRIPTS === '1'
  const tail = await readUnifiedLogTail(2 * 1024 * 1024)
  const allLines = tail.split(/\r?\n/).filter((l) => l.trim().length > 0)
  const pollerLines: string[] = []
  for (const line of allLines) {
    const p = parseUnifiedLogLine(line, 0)
    if (!p) continue
    const isPoller =
      p.script.startsWith('poller_v3_') ||
      p.script.startsWith('poller_db_') ||
      (includeLegacyScripts &&
        (p.script === 'poller' || p.script === 'poller_30m' || p.script === 'poller_hourly'))
    if (!isPoller) continue
    pollerLines.push(line)
  }
  const log = sort === 'asc' ? pollerLines.slice(-lines) : pollerLines.slice(-lines).reverse()
  return res.json({ log, logDir: 'lelanation-unified.log (tail)' })
}))

export default router
