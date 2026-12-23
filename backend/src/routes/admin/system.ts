import { spawn } from 'node:child_process'
import { Router } from 'express'
import { join } from 'node:path'
import { MetricsService } from '../../services/MetricsService.js'
import { CronStatusService } from '../../services/CronStatusService.js'
import { VersionService } from '../../services/VersionService.js'
import { runDataDragonSyncOnce } from '../../cron/dataDragonSync.js'
import { runYouTubeSyncOnce } from '../../cron/youtubeSync.js'
import { runCommunityDragonSyncOnce } from '../../cron/communityDragonSync.js'
import { FileManager } from '../../utils/fileManager.js'
import { channelSyncStatus, type YouTubeChannelsConfig } from '../../services/youtubeChannels.js'
import { jsonErrors } from '../../utils/jsonErrors.js'
import { BACKEND_ROOT, youtubeConfigFile } from '../../utils/adminPaths.js'

const router = Router()

const metrics = MetricsService.getInstance()
const cronStatus = new CronStatusService()
const versionService = new VersionService()

const youtubeDirs = {
  backendDir: join(process.cwd(), 'data', 'youtube'),
  frontendDir: join(process.cwd(), '..', 'frontend', 'public', 'data', 'youtube'),
}

router.get('/me', (_req, res) => {
  return res.json({ ok: true })
})

router.get('/metrics', async (_req, res) => {
  return res.json(metrics.snapshot())
})

router.get('/cron', async (_req, res) => {
  const cronFile = await cronStatus.getStatus()
  const cronRaw = cronFile.isOk() ? (cronFile.unwrap() as any) : null
  const cronJobs = cronRaw?.jobs ?? null

  const versionResult = await versionService.getCurrentVersion()
  const gameVersion = versionResult.isOk() ? versionResult.unwrap() : null

  const ytConfigResult = await FileManager.readJson<YouTubeChannelsConfig>(youtubeConfigFile())
  const ytConfig = ytConfigResult.isOk() ? ytConfigResult.unwrap() : { channels: [] }

  const ytStatus = await Promise.all(
    (ytConfig.channels ?? []).map(entry =>
      channelSyncStatus(entry, youtubeDirs)
    )
  )

  return res.json({
    cronJobs,
    dataDragon: {
      currentVersion: gameVersion?.currentVersion || null,
      lastSyncDate: gameVersion?.lastSyncDate || null,
      lastSyncTimestamp: gameVersion?.lastSyncTimestamp || null
    },
    youtube: {
      channels: ytStatus
    }
  })
})

// --- Sync data (DDragon + Community Dragon + YouTube) — script optionnel ---
router.post('/sync-data', (_req, res) => {
  res.status(202).json({
    success: true,
    message: 'Sync données (Data Dragon, Community Dragon, YouTube) lancé en arrière-plan. Consultez les logs si besoin.',
  })
  const child = spawn('npm', ['run', 'sync:data'], {
    cwd: BACKEND_ROOT,
    detached: true,
    stdio: 'ignore',
    env: process.env,
  })
  child.unref()
})

type JobResult = ({ ok: true } & Record<string, unknown>) | { ok: false; error: string }

/** Jobs an admin can start by hand, with the result fields the response shows. */
const CRON_JOBS = new Map<string, { run: () => Promise<JobResult>; fields: string[] }>([
  ['dataDragonSync', { run: runDataDragonSyncOnce, fields: ['version'] }],
  ['youtubeSync', { run: runYouTubeSyncOnce, fields: ['syncedChannels', 'totalVideos'] }],
  ['communityDragonSync', {
    run: () => runCommunityDragonSyncOnce({ force: true }),
    fields: ['synced', 'failed', 'skipped'],
  }],
])

router.post('/cron/trigger/:job', jsonErrors(async (req, res) => {
  const name = String(req.params.job).trim()
  const job = CRON_JOBS.get(name)
  if (!job) {
    return res.status(400).json({ error: `Invalid cron job: ${name}. Allowed: ${[...CRON_JOBS.keys()].join(', ')}` })
  }
  const result = await job.run()
  if (!result.ok) return res.status(500).json({ success: false, error: result.error })
  return res.json({ success: true, ...Object.fromEntries(job.fields.map((field) => [field, result[field]])) })
}, { success: false }))

export default router
