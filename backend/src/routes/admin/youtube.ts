import { Router } from 'express'
import { YouTubeService } from '../../services/YouTubeService.js'
import { runYouTubeSyncOnce } from '../../cron/youtubeSync.js'
import { addChannelToConfig } from '../../services/youtubeChannels.js'
import { youtubeConfigFile } from '../../utils/adminPaths.js'

const router = Router()

const youtubeService = new YouTubeService()

// --- YouTube: trigger sync (admin-protected) ---
router.post('/youtube/trigger', async (_req, res) => {
  const result = await runYouTubeSyncOnce()
  if (result.ok) {
    return res.json({ success: true, syncedChannels: result.syncedChannels, totalVideos: result.totalVideos })
  }
  return res.status(500).json({ error: result.error })
})

// --- YouTube: add channel by @handle (admin-protected) ---
router.post('/youtube/channels', async (req, res) => {
  const raw = (req.body?.handle as unknown) ?? (req.body?.query as unknown) ?? (req.body?.channelId as unknown)
  if (typeof raw !== 'string' || raw.trim().length === 0) {
    return res.status(400).json({ error: 'Missing handle (e.g. @Lelariva_LoL)' })
  }
  const resolved = await youtubeService.resolveChannelConfig(raw.trim())
  if (resolved.isErr()) {
    return res.status(400).json({ error: resolved.unwrapErr().message })
  }
  const channel = resolved.unwrap()

  const added = await addChannelToConfig(youtubeConfigFile(), channel)
  if (!added.ok) return res.status(added.status).json({ error: added.error })
  return res.json({ success: true, channels: added.channels })
})

export default router
