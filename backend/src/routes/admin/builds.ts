import { Router } from 'express'
import { promises as fs } from 'node:fs'
import { join } from 'node:path'
import { getBuildEngagement } from '../../services/BuildEngagementService.js'
import { getAdminBuildEngagementRecap } from '../../services/AdminBuildEngagementService.js'
import { jsonErrors } from '../../utils/jsonErrors.js'

const router = Router()

const buildsDir = join(process.cwd(), 'data', 'builds')

// --- Builds stats ---
router.get('/builds/stats', async (_req, res) => {
  try {
    const names = await fs.readdir(buildsDir).catch(() => [] as string[])
    const files = names.filter((n) => n.endsWith('.json'))
    const publicCount = files.filter((n) => !n.endsWith('_priv.json')).length
    const privateCount = files.filter((n) => n.endsWith('_priv.json')).length
    return res.json({
      total: files.length,
      public: publicCount,
      private: privateCount
    })
  } catch {
    return res.json({ total: 0, public: 0, private: 0 })
  }
})

// --- Build engagement stats (admin only) ---
router.get('/build-engagement-recap', jsonErrors(async (_req, res) => {
  return res.json(await getAdminBuildEngagementRecap())
}))

router.get('/builds/:id/engagement', jsonErrors(async (req, res) => {
  const buildId = typeof req.params.id === 'string' ? req.params.id.trim() : ''
  if (!buildId) return res.status(400).json({ error: 'Invalid build id' })
  const stats = await getBuildEngagement(buildId)
  return res.json({
    buildId: stats.buildId,
    views: stats.views,
    sharesTotal: stats.shares.link + stats.shares.image + stats.shares.image_with_meta,
    shares: stats.shares,
    imports: stats.imports ?? 0,
    favorites: stats.favorites ?? 0,
    lastViewedAt: stats.lastViewedAt,
    lastSharedAt: stats.lastSharedAt,
    lastImportedAt: stats.lastImportedAt ?? null,
    lastFavoritedAt: stats.lastFavoritedAt ?? null,
    updatedAt: stats.updatedAt,
  })
}))

export default router
