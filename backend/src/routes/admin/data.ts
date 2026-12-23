import { Router } from 'express'
import {
  parsePurgeCutoffDate,
  previewRawMatchDataPurge,
  rawMatchDataPurgeJob,
} from '../../services/rawMatchDataPurge.js'
import { getAdminDataCollectStats } from '../../services/AdminDataCollectService.js'
import { getAdminCollectTimeseries } from '../../services/AdminCollectTimeseriesService.js'
import { errorMessage } from '../../utils/jsonErrors.js'

const router = Router()

/** GET /api/admin/data-stats — collecte : DB stats (`tracked_matches`, `players`) ou snapshot `statistiques` (sans lecture du log poller). */
router.get('/data-stats', async (_req, res) => {
  const result = await getAdminDataCollectStats()
  if (!result.ok) {
    return res.status(503).json({ error: result.error })
  }
  return res.json(result.stats)
})

/** GET /api/admin/raw-match-purge?date=YYYY-MM-DD — aperçu + état du job de purge des données brutes. */
router.get('/raw-match-purge', async (req, res) => {
  const status = rawMatchDataPurgeJob.status()
  if (req.query.date == null) return res.json({ status })
  const parsed = parsePurgeCutoffDate(req.query.date)
  if (!parsed.ok) return res.status(400).json({ error: parsed.error, status })
  try {
    return res.json({ status, preview: await previewRawMatchDataPurge(parsed.date) })
  } catch (err) {
    return res.status(503).json({ error: errorMessage(err), status })
  }
})

/** POST /api/admin/raw-match-purge { date } — arrête le poller, garde les matchs (participants, teams) et l'historique de rang depuis `date`, supprime le reste. */
router.post('/raw-match-purge', (req, res) => {
  const parsed = parsePurgeCutoffDate(req.body?.date)
  if (!parsed.ok) return res.status(400).json({ error: parsed.error })
  const { started } = rawMatchDataPurgeJob.start({ cutoffDate: parsed.date })
  if (!started) return res.status(409).json({ error: 'Purge déjà en cours', status: rawMatchDataPurgeJob.status() })
  return res.status(202).json({ status: rawMatchDataPurgeJob.status() })
})

/** GET /api/admin/collect-timeseries — séries temporelles DB (joueurs, matchs ingérés). */
router.get('/collect-timeseries', async (req, res) => {
  const days = req.query.days != null ? Number(req.query.days) : undefined
  const hourDays = req.query.hourDays != null ? Number(req.query.hourDays) : undefined
  return res.json(await getAdminCollectTimeseries({ days, hourDays }))
})

export default router
