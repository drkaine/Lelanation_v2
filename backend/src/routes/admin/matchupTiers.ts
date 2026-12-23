import { Router, type Request } from 'express'
import {
  getTierListByLane,
  getMatchupDetailsByChampion,
  rebuildMatchupTierScores,
} from '../../services/MatchupTierService.js'
import { jsonErrors } from '../../utils/jsonErrors.js'
import { clampedInt } from '../../utils/queryNumbers.js'

const PATCH_REQUIRED = { error: 'patch is required (example: 16.4)' }

const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '')
const upper = (value: unknown): string | null => text(value).toUpperCase() || null

const matchupFilters = (query: Request['query'], defaultMinGames: number) => ({
  patch: text(query.patch),
  lane: upper(query.lane),
  rankTier: upper(query.rankTier),
  minGames: clampedInt(query.minGames, defaultMinGames, 1, 1000),
  limit: clampedInt(query.limit, 100, 1, 500),
})

const router = Router()

router.get('/matchup-tier-list', jsonErrors(async (req, res) => {
  const filters = matchupFilters(req.query, 20)
  if (!filters.patch) return res.status(400).json(PATCH_REQUIRED)
  const tierList = await getTierListByLane(filters)
  const { limit: _limit, ...echoed } = filters
  return res.json({ ...echoed, count: tierList.length, tierList })
}))

router.get('/matchup-tier/:championId', jsonErrors(async (req, res) => {
  const championId = Number(req.params.championId)
  if (!Number.isFinite(championId) || championId <= 0) {
    return res.status(400).json({ error: 'Invalid championId' })
  }
  const filters = matchupFilters(req.query, 10)
  if (!filters.patch) return res.status(400).json(PATCH_REQUIRED)
  const matchups = await getMatchupDetailsByChampion({ championId, ...filters })
  const { limit: _limit, ...echoed } = filters
  return res.json({ championId, ...echoed, count: matchups.length, matchups })
}))

router.post('/matchup-tier/rebuild', jsonErrors(async (req, res) => {
  const patch = text(req.body?.patch)
  if (!patch) return res.status(400).json(PATCH_REQUIRED)
  const result = await rebuildMatchupTierScores({ patch, rankTier: upper(req.body?.rankTier) })
  return res.json({ ok: true, patch: result.patch, rankFilterKey: result.rankFilterKey, rows: result.rows })
}))

export default router
