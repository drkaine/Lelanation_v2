import { Router } from 'express'
import { promises as fs } from 'node:fs'
import { join } from 'node:path'
import {
  readUnifiedLogEntries,
  deleteUnifiedLogsInRange,
  appendUnifiedLog,
  getUnifiedLogPathResolved,
} from '../../logging/unifiedAppLog.js'
import { errorMessage, jsonErrors } from '../../utils/jsonErrors.js'
import { ROOT_LOGS_DIR } from '../../utils/adminPaths.js'
import { lineCount } from '../../utils/queryNumbers.js'

const router = Router()

const SCRIPT_LOGS_DIR = join(ROOT_LOGS_DIR, 'scripts')
const SCRIPT_LOGS_MAX_LINES = 5000

/** GET /api/admin/script-logs/scripts - list script log filenames (without .log) for "all logs" UI */
router.get('/script-logs/scripts', jsonErrors(async (_req, res) => {
  await fs.mkdir(SCRIPT_LOGS_DIR, { recursive: true })
  const names = await fs.readdir(SCRIPT_LOGS_DIR)
  const scripts = names
    .filter((n) => n.endsWith('.log'))
    .map((n) => n.slice(0, -4))
    .sort()
  return res.json({ scripts, logDir: 'logs/scripts' })
}, { scripts: [] }))

/** GET /api/admin/script-logs?script=...&lines=...&sort=asc|desc - read one or all script logs */
router.get('/script-logs', async (req, res) => {
  const script = typeof req.query.script === 'string' ? req.query.script.trim() : ''
  const lines = lineCount(req.query.lines, SCRIPT_LOGS_MAX_LINES)
  const sort = req.query.sort === 'asc' ? 'asc' : 'desc'
  try {
    await fs.mkdir(SCRIPT_LOGS_DIR, { recursive: true })
    if (!script || script === 'all') {
      const names = await fs.readdir(SCRIPT_LOGS_DIR)
      const logFiles = names.filter((n) => n.endsWith('.log')).sort()
      const allLines: string[] = []
      for (const f of logFiles) {
        const content = await fs.readFile(join(SCRIPT_LOGS_DIR, f), 'utf-8').catch(() => '')
        const fileLines = content.split(/\r?\n/).filter((l) => l.trim().length > 0)
        const prefix = `[${f.slice(0, -4)}] `
        for (const line of fileLines) allLines.push(prefix + line)
      }
      allLines.sort((a, b) => {
        const tsA = a.match(/^\[[^\]]+\]\s*\[(\d{4}-\d{2}-\d{2}T[^\]]+)\]/)?.[1] ?? ''
        const tsB = b.match(/^\[[^\]]+\]\s*\[(\d{4}-\d{2}-\d{2}T[^\]]+)\]/)?.[1] ?? ''
        return sort === 'asc' ? tsA.localeCompare(tsB) : tsB.localeCompare(tsA)
      })
      const log = allLines.slice(-lines)
      if (sort === 'desc') log.reverse()
      return res.json({ log, logDir: 'logs/scripts' })
    }
    const safe = script.replace(/[^a-zA-Z0-9_-]/g, '_')
    const filePath = join(SCRIPT_LOGS_DIR, `${safe}.log`)
    const content = await fs.readFile(filePath, 'utf-8')
    const all = content.split(/\r?\n/).filter((l) => l.trim().length > 0)
    const log = sort === 'asc' ? all.slice(-lines) : all.slice(-lines).reverse()
    return res.json({ log, logDir: 'logs/scripts' })
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
      return res.json({ log: [], logDir: 'logs/scripts' })
    }
    return res.status(500).json({ error: errorMessage(err) })
  }
})

/** GET /api/admin/unified-logs — parsed unified log file (admin UI). */
router.get('/unified-logs', jsonErrors(async (req, res) => {
  const section = typeof req.query.section === 'string' ? req.query.section.trim() : undefined
  const type = typeof req.query.type === 'string' ? req.query.type.trim() : undefined
  const script = typeof req.query.script === 'string' ? req.query.script.trim() : undefined
  const fromIso = typeof req.query.from === 'string' ? req.query.from.trim() : undefined
  const toIso = typeof req.query.to === 'string' ? req.query.to.trim() : undefined
  const search = typeof req.query.search === 'string' ? req.query.search.trim() : undefined
  const sort = req.query.sort === 'asc' ? 'asc' : 'desc'
  const limitParam = Number(req.query.limit)
  const limit = Number.isFinite(limitParam) ? Math.min(Math.max(limitParam, 1), 5000) : 500
  const offsetParam = Number(req.query.offset)
  const offset = Number.isFinite(offsetParam) ? Math.max(0, offsetParam) : 0

  const { entries, totalMatched } = await readUnifiedLogEntries({
    section: section || undefined,
    type: type || undefined,
    script: script || undefined,
    fromIso: fromIso || undefined,
    toIso: toIso || undefined,
    search: search || undefined,
    sort,
    limit,
    offset,
  })

  return res.json({
    entries,
    totalMatched,
    logPath: getUnifiedLogPathResolved(),
  })
}, { entries: [], totalMatched: 0 }))

/** DELETE body: { fromIso, toIso } — remove log lines in inclusive timestamp range. */
router.delete('/unified-logs', jsonErrors(async (req, res) => {
  const fromIso = typeof req.body?.fromIso === 'string' ? req.body.fromIso.trim() : ''
  const toIso = typeof req.body?.toIso === 'string' ? req.body.toIso.trim() : ''
  if (!fromIso || !toIso) {
    return res.status(400).json({ error: 'fromIso and toIso (ISO 8601) are required' })
  }
  const { removed, kept } = await deleteUnifiedLogsInRange(fromIso, toIso)
  return res.json({ ok: true, removed, kept })
}, { ok: false }))

/** POST body: { type?, script?, message, json? } — frontend / client events into unified log. */
router.post('/client-log', jsonErrors(async (req, res) => {
  const bodySize = JSON.stringify(req.body ?? {}).length
  if (bodySize > 16_384) {
    return res.status(413).json({ error: 'Payload too large' })
  }
  const message = typeof req.body?.message === 'string' ? req.body.message : ''
  if (!message.trim()) {
    return res.status(400).json({ error: 'message is required' })
  }
  if (message.length > 2_000) {
    return res.status(400).json({ error: 'message too long' })
  }
  const type = typeof req.body?.type === 'string' && req.body.type.trim() ? req.body.type.trim() : 'info'
  const script = typeof req.body?.script === 'string' && req.body.script.trim() ? req.body.script.trim() : 'frontend'
  const json =
    req.body?.json != null && typeof req.body.json === 'object'
      ? (req.body.json as Record<string, unknown>)
      : null
  await appendUnifiedLog({ section: 'front', type, script, message, json })
  return res.json({ ok: true })
}, { ok: false }))

export default router
