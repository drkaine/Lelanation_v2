/**
 * E/S réelles de l'infographie de fin de patch : API stats locale, noms des champions,
 * capture Playwright, écriture dans `frontend/public/infographics` (+ miroir `.output/public`).
 */
import { existsSync } from 'node:fs'
import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import type { Browser } from 'playwright'
import { launchChromium } from '../utils/playwrightBrowser.js'
import { createCronLogger } from '../utils/cronLogger.js'
import type { ChampionNameMap } from './patchInfographicData.js'
import type { PatchInfographicDeps } from './patchInfographicJob.js'

/** `champions-lite.json` + `champion-names.json` (fr) → championId → {id, en, fr}. */
export function parseChampionNames(
  lite: { champions: Array<{ id: string; key: number | string; name: string }> },
  fr: Record<string, string>,
): ChampionNameMap {
  const map: ChampionNameMap = new Map()
  for (const c of lite.champions) {
    const key = Number(c.key)
    map.set(key, { id: c.id, en: c.name, fr: fr[String(key)] ?? c.name })
  }
  return map
}

/** Manifest d'un patch clos ; `provisional: true` = généré patch ouvert, à refaire. */
export function isFinalManifest(raw: string): boolean {
  try {
    return (JSON.parse(raw) as { provisional?: unknown }).provisional !== true
  } catch {
    return false
  }
}

export interface DefaultDepsOptions {
  frontendPublicDir?: string
  apiBase?: string
  minNextPatchMatches?: number
}

export function createDefaultPatchInfographicDeps(
  opts: DefaultDepsOptions = {},
): PatchInfographicDeps & { dispose: () => Promise<void> } {
  const publicDir = opts.frontendPublicDir ?? join(process.cwd(), '..', 'frontend', 'public')
  const outDirs = [join(publicDir, 'infographics')]
  const mirror = join(publicDir, '..', '.output', 'public')
  if (existsSync(mirror)) outDirs.push(join(mirror, 'infographics'))
  const apiBase = opts.apiBase ?? `http://127.0.0.1:${process.env.PORT || 3500}/api/stats/`
  let browser: Browser | null = null

  const writeAll = async (rel: string, data: Buffer | string) => {
    for (const dir of outDirs) {
      const target = join(dir, rel)
      await mkdir(dirname(target), { recursive: true })
      await writeFile(target, data)
    }
  }

  return {
    fetchJson: async (path) => {
      const res = await fetch(apiBase + path, { signal: AbortSignal.timeout(120_000) })
      if (!res.ok) throw new Error(`HTTP ${res.status} ${path}`)
      return res.json()
    },
    loadNames: async () => {
      const read = async (f: string) => JSON.parse(await readFile(join(publicDir, 'data', f), 'utf8'))
      return parseChampionNames(await read('champions-lite.json'), await read('champion-names.json'))
    },
    listGenerated: async () => {
      const dir = outDirs[0]
      if (!existsSync(dir)) return new Set<string>()
      const entries = await readdir(dir)
      const done = new Set<string>()
      for (const p of entries) {
        const file = join(dir, p, 'manifest.json')
        if (existsSync(file) && isFinalManifest(await readFile(file, 'utf8'))) done.add(p)
      }
      return done
    },
    renderPng: async (html, rel) => {
      browser ??= await launchChromium()
      const tmp = join(tmpdir(), `lelanation-infographic-${process.pid}-${Date.now()}.html`)
      await writeFile(tmp, html)
      const page = await browser.newPage({ viewport: { width: 1000, height: 1400 }, deviceScaleFactor: 2 })
      try {
        await page.goto(pathToFileURL(tmp).href, { waitUntil: 'networkidle', timeout: 60_000 })
        await page.evaluate('document.fonts.ready')
        await writeAll(rel, await page.locator('.w').screenshot({ type: 'png' }))
      } finally {
        await page.close()
        await rm(tmp, { force: true })
      }
    },
    writeText: (rel, content) => writeAll(rel, content),
    readText: async (rel) => {
      const target = join(outDirs[0], rel)
      return existsSync(target) ? readFile(target, 'utf8') : null
    },
    log: createCronLogger('patchInfographic'),
    minNextPatchMatches: opts.minNextPatchMatches ?? 5000,
    assetBase: pathToFileURL(publicDir).href + '/',
    dispose: async () => {
      await browser?.close()
      browser = null
    },
  }
}
