import type { Server } from 'node:http'
import express from 'express'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { mountRequestLimits } from '../../../../src/utils/requestLimits.js'

let server: Server
let base: string

const post = (path: string, body: string) =>
  fetch(`${base}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body })

describe('mountRequestLimits', () => {
  beforeAll(async () => {
    const app = express()
    mountRequestLimits(app, 1) // loopback multiplier: 10 requests allowed
    app.post(/.*/, (_req, res) => void res.json({ ok: true }))
    app.use((err: { status?: number }, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
      res.status(err.status ?? 500).end()
    })
    server = app.listen(0, '127.0.0.1')
    await new Promise((resolve) => server.once('listening', resolve))
    const address = server.address()
    if (address === null || typeof address === 'string') throw new Error('no TCP port')
    base = `http://127.0.0.1:${address.port}`
  })

  afterAll(() => void server.close())

  it('unit_accepts_large_bodies_only_on_large_routes_then_throttles_before_parsing', async () => {
    const large = JSON.stringify({ text: 'x'.repeat(2_000_000) })
    expect((await post('/api/share-builds', large)).status).toBe(200)
    expect((await post('/api/contact', large)).status).toBe(413)

    for (let i = 0; i < 8; i++) expect((await post('/api/contact', '{}')).status).toBe(200)
    // Invalid JSON would answer 400 if the body were parsed before the limiter.
    expect((await post('/api/contact', '{broken')).status).toBe(429)
  })
})
