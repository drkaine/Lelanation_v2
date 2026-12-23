import type { Server } from 'node:http'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import express, { type Router } from 'express'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

const CREDENTIALS = `Basic ${Buffer.from('boss:test-only').toString('base64')}`

const ROUTES = [
  'DELETE /contact/:type/:index',
  'DELETE /unified-logs',
  'GET /admin-limits',
  'GET /app-download',
  'GET /balance-rules',
  'GET /build-engagement-recap',
  'GET /builds/:id/engagement',
  'GET /builds/stats',
  'GET /collect-timeseries',
  'GET /contact',
  'GET /cron',
  'GET /data-stats',
  'GET /matchup-tier-list',
  'GET /matchup-tier/:championId',
  'GET /me',
  'GET /metrics',
  'GET /monitoring',
  'GET /otp-settings',
  'GET /poller-settings',
  'GET /poller/observability',
  'GET /poller/regions',
  'GET /raw-match-purge',
  'GET /riot-api-stats',
  'GET /riot-apikey',
  'GET /riot-poller/logs',
  'GET /riot-poller/metrics',
  'GET /riot-poller/process-logs',
  'GET /riot-poller/status',
  'GET /script-logs',
  'GET /script-logs/scripts',
  'GET /stats-limits',
  'GET /tier-distribution',
  'GET /unified-logs',
  'POST /client-log',
  'POST /cron/trigger/:job',
  'POST /matchup-tier/rebuild',
  'POST /monitoring/check',
  'POST /monitoring/recap',
  'POST /monitoring/test-alert',
  'POST /raw-match-purge',
  'POST /riot-apikey/test',
  'POST /sync-data',
  'POST /youtube/channels',
  'POST /youtube/trigger',
  'PUT /admin-limits',
  'PUT /balance-rules',
  'PUT /otp-settings',
  'PUT /poller-settings',
  'PUT /riot-apikey',
  'PUT /stats-limits',
  'PUT /tier-distribution',
]

let root: string
let server: Server | undefined
let base: string
let router: Router
let requireAdminOrGestion: unknown[]

/** Every `METHOD /path` reachable from the router, sub-routers included. */
function routesOf(current: Router): string[] {
  return current.stack.flatMap((layer) => {
    if (layer.route) {
      const { path } = layer.route
      return layer.route.stack.map((handler) => `${handler.method.toUpperCase()} ${path}`)
    }
    const nested = layer.handle as unknown as Partial<Router>
    return nested.stack ? routesOf(nested as Router) : []
  })
}

function call(method: string, path: string, body?: unknown, authorization = CREDENTIALS): Promise<Response> {
  return fetch(base + path, {
    method,
    headers: { 'Content-Type': 'application/json', authorization },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
}

describe('/api/admin', () => {
  beforeAll(async () => {
    root = await mkdtemp(join(tmpdir(), 'admin-routes-'))
    await mkdir(join(root, 'data', 'builds'), { recursive: true })
    vi.spyOn(process, 'cwd').mockReturnValue(root)
    vi.stubEnv('ADMIN_USERNAME', 'boss')
    vi.stubEnv('ADMIN_PASSWORD', 'test-only')
    vi.stubEnv('ENV', 'dev')
    // Port 1: nothing listens there, so a route that reaches a store fails instead of touching real data.
    vi.stubEnv('REDIS_URL', 'redis://127.0.0.1:1')
    vi.stubEnv('DATABASE_URL', 'postgresql://nobody@127.0.0.1:1/none')
    vi.stubEnv('RIOT_API_KEY', 'test-only')
    router = (await import('../../../../src/routes/admin.js')).default
    requireAdminOrGestion = (await import('../../../../src/utils/adminAuth.js')).requireAdminOrGestion
    const app = express()
    app.use(express.json())
    app.use('/admin', router)
    const listening = app.listen(0, '127.0.0.1')
    server = listening
    await new Promise((resolve) => listening.once('listening', resolve))
    const address = listening.address()
    if (address === null || typeof address === 'string') throw new Error('no TCP port')
    base = `http://127.0.0.1:${address.port}/admin`
  })

  afterAll(async () => {
    server?.close()
    vi.restoreAllMocks()
    vi.unstubAllEnvs()
    await rm(root, { recursive: true, force: true })
  })

  it('unit_exposes_exactly_the_documented_admin_routes', () => {
    expect(routesOf(router).sort()).toEqual(ROUTES)
  })

  it('unit_checks_credentials_before_reaching_any_route', async () => {
    const guards = router.stack.slice(0, requireAdminOrGestion.length).map((layer) => layer.handle)
    const wrong = `Basic ${Buffer.from('boss:nope').toString('base64')}`

    expect(guards).toEqual(requireAdminOrGestion)
    expect((await call('GET', '/me')).status).toBe(200)
    expect((await call('GET', '/me', undefined, wrong)).status).toBe(401)
  })

  it('unit_saves_valid_otp_settings_and_rejects_invalid_ones', async () => {
    const { settings } = (await (await call('GET', '/otp-settings')).json()) as { settings: unknown }
    const saved = await call('PUT', '/otp-settings', settings)
    const refused = await call('PUT', '/otp-settings', { nope: true })

    expect(await saved.json()).toEqual({ success: true, settings })
    expect([refused.status, await refused.json()]).toEqual([400, { error: 'Invalid OTP settings' }])
  })

  it('unit_removes_one_contact_entry', async () => {
    const entry = (name: string) => ({ name, message: 'm', date: '2026-01-01' })
    await writeFile(join(root, 'data', 'contact.json'), JSON.stringify({ bug: [entry('a'), entry('b')] }))

    expect((await call('DELETE', '/contact/bug/0')).status).toBe(200)
    expect((await call('DELETE', '/contact/bug/9')).status).toBe(404)
    expect((await call('DELETE', '/contact/other/0')).status).toBe(400)
    expect(await (await call('GET', '/contact')).json()).toMatchObject({ bug: [entry('b')], suggestion: [] })
  })

  it('unit_counts_public_and_private_builds', async () => {
    await writeFile(join(root, 'data', 'builds', 'a.json'), '{}')
    await writeFile(join(root, 'data', 'builds', 'b_priv.json'), '{}')
    expect(await (await call('GET', '/builds/stats')).json()).toEqual({ total: 2, public: 1, private: 1 })
  })

  it('unit_rejects_bad_parameters_before_any_work', async () => {
    expect((await call('POST', '/cron/trigger/unknown', {})).status).toBe(400)
    expect((await call('GET', '/matchup-tier-list')).status).toBe(400)
    expect((await call('GET', '/matchup-tier/abc?patch=16.4')).status).toBe(400)
    expect((await call('POST', '/matchup-tier/rebuild', {})).status).toBe(400)
    expect((await call('POST', '/youtube/channels', {})).status).toBe(400)
    expect((await call('DELETE', '/unified-logs', {})).status).toBe(400)
    expect((await call('POST', '/client-log', { message: ' ' })).status).toBe(400)
    expect((await call('GET', '/raw-match-purge?date=nope')).status).toBe(400)
  })
})
