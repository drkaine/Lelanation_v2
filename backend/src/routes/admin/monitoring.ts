import { Router } from 'express'
import { getMonitoringService, monitoringWebhookUrl } from '../../monitoring/monitoringRuntime.js'
import { jsonErrors } from '../../utils/jsonErrors.js'

const router = Router()

// --- Monitoring (incidents, alertes Discord, récap quotidien) ---
router.get('/monitoring', jsonErrors(async (_req, res) => {
  const snapshot = await getMonitoringService().snapshot()
  return res.json({ ...snapshot, webhookConfigured: monitoringWebhookUrl() !== null })
}))

router.post('/monitoring/check', jsonErrors(async (_req, res) => {
  const notifications = await getMonitoringService().runCheck()
  return res.json({ ok: true, notifications: notifications.length })
}, { ok: false }))

router.post('/monitoring/recap', jsonErrors(async (_req, res) => {
  const recap = await getMonitoringService().runDailyRecap()
  return res.json({ ok: true, status: recap.status })
}, { ok: false }))

router.post('/monitoring/test-alert', async (_req, res) => {
  const sent = await getMonitoringService().sendTestAlert()
  return res.status(sent ? 200 : 502).json({ ok: sent })
})

export default router
