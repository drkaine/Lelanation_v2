import { Router } from 'express'
import { join } from 'path'
import { promises as fs } from 'fs'
import { FileManager } from '../utils/fileManager.js'
import { isValidBuildUuid } from '../utils/buildEditAuth.js'
import { createRateLimit } from '../utils/httpRateLimit.js'
import { randomCode } from '../utils/secrets.js'

interface SharedPayload {
  code: string
  builds: Array<{ id: string }>
  favoriteIds?: string[]
  createdAt: string
  expiresAt: string
}

const router = Router()
const shareWriteRateLimit = createRateLimit({ windowMs: 60_000, max: 10, keyPrefix: 'share-write' })
const shareReadRateLimit = createRateLimit({ windowMs: 60_000, max: 30, keyPrefix: 'share-read' })
const sharedDir = join(process.cwd(), 'data', 'shared')

const CODE_LENGTH = 12
const MAX_CODE_ATTEMPTS = 6
const TTL_MS = 24 * 60 * 60 * 1000
const MAX_BUILDS = 50

const sharedFile = (code: string): string => join(sharedDir, `${code}.json`)
const isExpired = (data: { expiresAt: string }): boolean => new Date(data.expiresAt).getTime() < Date.now()

const hasValidId = (build: unknown): build is { id: string } => {
  const id = (build as { id?: unknown } | null)?.id
  return typeof id === 'string' && isValidBuildUuid(id)
}

async function pickFreeCode(): Promise<string> {
  let code = randomCode(CODE_LENGTH)
  for (let i = 1; i < MAX_CODE_ATTEMPTS && (await FileManager.exists(sharedFile(code))); i++) {
    code = randomCode(CODE_LENGTH)
  }
  return code
}

/** Runs in the background after each request: never throws. */
async function cleanupExpired(): Promise<void> {
  const files = await fs.readdir(sharedDir).catch(() => [] as string[])
  await Promise.allSettled(
    files
      .filter(file => file.endsWith('.json'))
      .map(async file => {
        const path = join(sharedDir, file)
        const result = await FileManager.readJson<SharedPayload>(path)
        if (result.isOk() && isExpired(result.unwrap())) await fs.unlink(path)
      })
  )
}

/**
 * POST /api/share-builds
 * Body: { builds: StoredBuild[], favoriteIds?: string[] }
 * Returns: { code, expiresAt }
 */
router.post('/', shareWriteRateLimit, async (req, res) => {
  try {
    const { builds, favoriteIds } = req.body as { builds?: unknown; favoriteIds?: unknown }

    if (!Array.isArray(builds) || builds.length === 0) {
      return res.status(400).json({ error: 'Body must contain a non-empty "builds" array' })
    }
    if (builds.length > MAX_BUILDS) {
      return res.status(400).json({ error: `Maximum ${MAX_BUILDS} builds allowed` })
    }
    if (!builds.every(hasValidId)) {
      return res.status(400).json({ error: 'Every build must have a valid UUID "id"' })
    }

    const buildIds = new Set<unknown>(builds.map(build => build.id))
    const code = await pickFreeCode()
    const now = Date.now()
    const payload: SharedPayload = {
      code,
      builds,
      favoriteIds: Array.isArray(favoriteIds) ? favoriteIds.filter(id => buildIds.has(id)) : [],
      createdAt: new Date(now).toISOString(),
      expiresAt: new Date(now + TTL_MS).toISOString(),
    }

    const dirResult = await FileManager.ensureDir(sharedDir)
    if (dirResult.isErr()) {
      return res.status(500).json({ error: 'Failed to create shared directory' })
    }
    const writeResult = await FileManager.writeJson(sharedFile(code), payload)
    if (writeResult.isErr()) {
      return res.status(500).json({ error: 'Failed to save shared builds' })
    }

    void cleanupExpired()
    return res.json({ code, expiresAt: payload.expiresAt })
  } catch (error) {
    console.error('[Share] Unexpected error:', error)
    return res.status(500).json({ error: 'Internal server error' })
  }
})

/**
 * GET /api/share-builds/:code (one-time use: the shared file is deleted on read)
 * Returns: { builds, favoriteIds, expiresAt }
 */
router.get('/:code', shareReadRateLimit, async (req, res) => {
  try {
    const code = String(req.params.code).toUpperCase().trim()
    if (!/^[A-Z0-9]{4,24}$/.test(code)) {
      return res.status(400).json({ error: 'Invalid code format' })
    }

    const readResult = await FileManager.readJson<SharedPayload>(sharedFile(code))
    if (readResult.isErr()) {
      return res.status(404).json({ error: 'Code not found or expired' })
    }

    const { builds, favoriteIds, expiresAt } = readResult.unwrap()
    await fs.unlink(sharedFile(code))
    void cleanupExpired()
    if (isExpired({ expiresAt })) {
      return res.status(404).json({ error: 'Code not found or expired' })
    }

    return res.json({ builds, favoriteIds: Array.isArray(favoriteIds) ? favoriteIds : [], expiresAt })
  } catch (error) {
    console.error('[Share] Unexpected error:', error)
    return res.status(500).json({ error: 'Internal server error' })
  }
})

export default router
