import { Router } from 'express'
import { requireAdminOrGestion } from '../utils/adminAuth.js'
import appDownloadRoutes from './admin/appDownload.js'
import buildsRoutes from './admin/builds.js'
import contactRoutes from './admin/contact.js'
import dataRoutes from './admin/data.js'
import logsRoutes from './admin/logs.js'
import matchupTiersRoutes from './admin/matchupTiers.js'
import monitoringRoutes from './admin/monitoring.js'
import pollerRoutes from './admin/poller.js'
import riotKeyRoutes from './admin/riotKey.js'
import settingsRoutes from './admin/settings.js'
import systemRoutes from './admin/system.js'
import youtubeRoutes from './admin/youtube.js'

const router = Router()

// Doit rester avant les sous-routeurs : c'est la seule protection de /api/admin.
router.use(...requireAdminOrGestion)

router.use(
  systemRoutes,
  contactRoutes,
  dataRoutes,
  settingsRoutes,
  pollerRoutes,
  riotKeyRoutes,
  logsRoutes,
  monitoringRoutes,
  buildsRoutes,
  youtubeRoutes,
  matchupTiersRoutes,
  appDownloadRoutes,
)

export default router
