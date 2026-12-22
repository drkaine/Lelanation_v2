import 'dotenv/config'
import './redis/ensure-ready.js'
import { installProcessErrorCapture } from './logging/errorCapture.js'
import { recordProcessStart } from './monitoring/processFreshness.js'
import express from 'express'
import { redis } from './redis/client.js'
import {
  STATS_CACHE_REFRESH_HEADER,
  createRedisStatsResponseStore,
  createStatsPopularity,
  createStatsResponseCache,
} from './services/statsResponseCache.js'
import { setupStatsPrewarm } from './cron/statsPrewarm.js'
import compression from 'compression'
import { createCorsMiddleware } from './utils/cors.js'
import { createRateLimit } from './utils/httpRateLimit.js'
import syncRoutes from './routes/sync.js'
import gameDataRoutes from './routes/gameData.js'
import youtubeRoutes from './routes/youtube.js'
import buildsRoutes from './routes/builds.js'
import adminRoutes from './routes/admin.js'
import imageRoutes from './routes/images.js'
import contactRoutes from './routes/contact.js'
import translateRoutes from './routes/translate.js'
import statsRoutes from './routes/stats.js'
import appRoutes from './routes/app.js'
import shareBuildsRoutes from './routes/shareBuilds.js'
import matchupGuidesRoutes from './routes/matchupGuides.js'
import lelarivaRoutes from './routes/lelariva.js'
import usersRoutes from './routes/users.js'
import sharedBuildsRoutes from './routes/sharedBuilds.js'
import { setupDataDragonSync } from './cron/dataDragonSync.js'
import { setupYouTubeSync } from './cron/youtubeSync.js'
import { setupCommunityDragonSync } from './cron/communityDragonSync.js'
import { setupSocialLinksHealthCheck } from './cron/socialLinksHealthCheck.js'
import { setupDiskSpaceAlert } from './cron/diskSpaceAlert.js'
import { setupMonitoringWatchdog } from './cron/monitoringWatchdog.js'
import { setupPrivacyRetention } from './cron/privacyRetention.js'
import { setupDuoRefresh } from './cron/duoRefresh.js'
import { setupPollerSettingsSwitch } from './cron/pollerSettingsSwitch.js'
import { setupOtpRecompute } from './cron/otpRecompute.js'
import { setupPatchInfographic } from './cron/patchInfographic.js'
import { httpMonitoringMiddleware } from './monitoring/monitoringRuntime.js'
import { MetricsService } from './services/MetricsService.js'
import { requestStop, isAnyScriptRunning } from './worker/scriptOrchestrator.js'

installProcessErrorCapture('backend')
void recordProcessStart('backend').catch((e) => console.warn('[Server] recordProcessStart failed:', e))

const app = express()
const PORT = Number(process.env.PORT) || 3001
// nginx and Nuxt reach the API on loopback: never listen on public interfaces by default.
const HOST = process.env.HOST?.trim() || '127.0.0.1'

// Only trust X-Forwarded-For from the reverse proxy (nginx on the same host by default),
// otherwise clients could spoof their IP and bypass rate limiting.
// Override with TRUST_PROXY (e.g. "1", "loopback", "10.0.0.0/8", or "false").
const trustProxyEnv = process.env.TRUST_PROXY?.trim()
app.set(
  'trust proxy',
  trustProxyEnv === undefined || trustProxyEnv === ''
    ? 'loopback'
    : trustProxyEnv === 'false'
      ? false
      : /^\d+$/.test(trustProxyEnv)
        ? Number(trustProxyEnv)
        : trustProxyEnv
)
app.disable('x-powered-by')

// Middleware
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('X-Frame-Options', 'DENY')
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin')
  res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin')
  // This process only serves JSON/images: nothing should ever execute from it.
  res.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'")
  next()
})
app.use(createCorsMiddleware())
app.use(compression())
// Routes that legitimately receive large payloads (shared build bundles, admin tools).
app.use(['/api/share-builds', '/api/shared-builds', '/api/admin', '/api/matchup-guides'], express.json({ limit: '12mb' }))
// Everything else is small JSON: cap it to limit memory/CPU abuse.
app.use(express.json({ limit: '1mb' }))
app.use(
  createRateLimit({
    windowMs: 60_000,
    max: 300,
    keyPrefix: 'api',
    loopbackMultiplier: 10,
  })
)

// Request metrics (very lightweight)
const metrics = MetricsService.getInstance()
app.use((_req, res, next) => {
  const start = Date.now()
  res.on('finish', () => {
    metrics.recordRequest(Date.now() - start, res.statusCode)
  })
  next()
})
app.use(httpMonitoringMiddleware)

// Routes
app.get('/health', (_req, res) => {
  res.json({ status: 'ok' })
})

app.use('/api/sync', syncRoutes)
app.use('/api/game-data', gameDataRoutes)
app.use('/api/youtube', youtubeRoutes)
app.use('/api/builds', buildsRoutes)
app.use('/api/admin', adminRoutes)
app.use('/api/images', imageRoutes)
app.use('/api/contact', contactRoutes)
app.use('/api/translate', translateRoutes)
// Servir puis rafraîchir : réponse stats publique en cache Redis, rafraîchie en arrière-plan.
async function refreshStatsUrl(url: string): Promise<void> {
  const res = await fetch(`http://${HOST}:${PORT}${url}`, { headers: { [STATS_CACHE_REFRESH_HEADER]: '1' } })
  await res.arrayBuffer()
  if (!res.ok) throw new Error(`stats refresh ${res.status} ${url}`)
}
const statsPopularity = createStatsPopularity()
if (process.env.STATS_RESPONSE_CACHE !== '0') {
  app.use(
    '/api/stats',
    createStatsResponseCache({
      store: createRedisStatsResponseStore(redis),
      refresh: refreshStatsUrl,
      popularity: statsPopularity,
      freshMs: Number(process.env.STATS_RESPONSE_CACHE_FRESH_MS) || 5 * 60_000,
      maxStaleMs: Number(process.env.STATS_RESPONSE_CACHE_MAX_STALE_MS) || 24 * 3600_000,
    })
  )
}
app.use('/api/stats', statsRoutes)
app.use('/api/app', appRoutes)
app.use('/api/share-builds', shareBuildsRoutes)
app.use('/api/matchup-guides', matchupGuidesRoutes)
app.use('/api/lelariva', lelarivaRoutes)
app.use('/api/users', usersRoutes)
app.use('/api/shared-builds', sharedBuildsRoutes)

// Unknown API routes / malformed bodies: JSON errors, never stack traces or HTML.
app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'Not found' })
})
app.use((err: unknown, _req: express.Request, res: express.Response, next: express.NextFunction) => {
  if (res.headersSent) return next(err)
  const status =
    typeof (err as { status?: unknown })?.status === 'number' ? (err as { status: number }).status : 500
  if (status >= 500) {
    console.error('[Server] Unhandled error:', err)
    res.locals.errorMessage = err instanceof Error ? err.message : String(err)
  }
  res.status(status >= 400 && status < 600 ? status : 500).json({
    error: status === 413 ? 'Payload too large' : status < 500 ? 'Bad request' : 'Internal server error',
  })
})

// Initialize cron jobs
try {
  setupDataDragonSync()
  setupYouTubeSync()
  setupCommunityDragonSync()
  setupSocialLinksHealthCheck()
  setupDiskSpaceAlert()
  setupMonitoringWatchdog()
  setupPrivacyRetention()
  setupDuoRefresh()
  setupPollerSettingsSwitch()
  setupOtpRecompute()
  setupPatchInfographic()
  if (process.env.STATS_RESPONSE_CACHE !== '0') setupStatsPrewarm(statsPopularity, refreshStatsUrl)
} catch (error) {
  console.error('[Server] ❌ Failed to initialize cron jobs:', error)
  // Don't exit - server can still run without cron
}

// ── Graceful shutdown ────────────────────────────────────────────────────────
// PM2 (and Docker) sends SIGTERM before killing the process.
// We stop any active admin script (e.g. puuid-migration) and wait briefly.
const SHUTDOWN_TIMEOUT_MS = 10_000

function gracefulShutdown(signal: string): void {
  console.log(`[Server] ${signal} received — stopping active script and shutting down…`)
  requestStop()

  const deadline = Date.now() + SHUTDOWN_TIMEOUT_MS
  const wait = setInterval(() => {
    if (!isAnyScriptRunning() || Date.now() >= deadline) {
      clearInterval(wait)
      if (Date.now() >= deadline) console.warn('[Server] Shutdown timeout — forcing exit')
      else console.log('[Server] Script stopped — exiting cleanly')
      process.exit(0)
    }
  }, 300)
}

process.on('SIGTERM', () => gracefulShutdown('SIGTERM'))
process.on('SIGINT', () => gracefulShutdown('SIGINT'))

// ─────────────────────────────────────────────────────────────────────────────

app.listen(PORT, HOST, () => {
  console.log('[Server] Match ingestion runs in PM2 as lelanation-poller-v2 (not in this API process).')
})

export default app
