import { Router } from 'express'
import { resolveRiotApiKey, riotGateway } from '../../services/RiotGateway.js'
import { errorMessage } from '../../utils/jsonErrors.js'

const router = Router()

function maskKey(key: string): string {
  if (key.length <= 8) return '••••••••'
  return key.slice(0, 4) + '…' + key.slice(-4)
}

/** GET /api/admin/riot-apikey - current key status (masked) */
router.get('/riot-apikey', async (_req, res) => {
  const resolved = await resolveRiotApiKey()
  if (!resolved.ok) {
    return res.json({ maskedKey: null })
  }
  return res.json({ maskedKey: maskKey(resolved.key), source: resolved.source })
})

/** PUT /api/admin/riot-apikey - deprecated (env-only key management). */
router.put('/riot-apikey', async (req, res) => {
  void req
  return res.status(410).json({ error: 'riot-apikey.json is removed. Configure RIOT_API_KEY in backend/.env.' })
})

/** POST /api/admin/riot-apikey/test - test current key with Riot API */
router.post('/riot-apikey/test', async (_req, res) => {
  const resolved = await resolveRiotApiKey()
  if (!resolved.ok) {
    return res.json({
      valid: false,
      error: resolved.error,
      keySource: null,
      keyLength: null,
    })
  }
  try {
    const r = await riotGateway.call('GET', `${riotGateway.getPlatformBase('euw1')}/lol/status/v4/platform-data`)
    if (r.status >= 200 && r.status < 300) {
      return res.json({ valid: true })
    }
    const data = r.data as { status?: { message?: string } }
    const msg = data?.status?.message ?? `HTTP ${r.status}`
    return res.json({
      valid: false,
      error: msg,
      keySource: resolved.source,
      keyLength: resolved.key.length,
    })
  } catch (err) {
    const gatewayErr = err as { status?: number; body?: { status?: { message?: string } } }
    const message =
      gatewayErr?.body?.status?.message ??
      (gatewayErr?.status ? `HTTP ${gatewayErr.status}` : errorMessage(err))
    return res.json({
      valid: false,
      error: message,
      keySource: resolved.source,
      keyLength: resolved.key.length,
    })
  }
})

export default router
