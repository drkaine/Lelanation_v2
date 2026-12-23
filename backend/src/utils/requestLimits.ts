import express, { type Express } from 'express'
import { createRateLimit } from './httpRateLimit.js'

/** Routes that legitimately receive large payloads (shared build bundles, admin tools). */
const LARGE_BODY_ROUTES = ['/api/share-builds', '/api/shared-builds', '/api/admin', '/api/matchup-guides']

/** Rate limit first: a throttled client must not make the server parse its body. */
export function mountRequestLimits(app: Express, max = 300): void {
  app.use(createRateLimit({ windowMs: 60_000, max, keyPrefix: 'api', loopbackMultiplier: 10 }))
  app.use(LARGE_BODY_ROUTES, express.json({ limit: '12mb' }))
  app.use(express.json({ limit: '1mb' }))
}
