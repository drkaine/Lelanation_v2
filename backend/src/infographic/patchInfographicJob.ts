/**
 * Génère l'infographie du patch qui vient de se clore : fr/en × toutes régions + chaque région.
 * Orchestration pure (E/S injectées), testée dans `tests/poller/unit/infographic`.
 */
import {
  buildInfographicData,
  compareVersions,
  pickPatchToGenerate,
  type ChampionNameMap,
  type InfographicLang,
  type RawPatchStats,
} from './patchInfographicData.js'
import { renderInfographicHtml } from './patchInfographicHtml.js'

export interface PatchInfographicDeps {
  /** GET `/api/stats/<path>` → JSON */
  fetchJson: (path: string) => Promise<unknown>
  loadNames: () => Promise<ChampionNameMap>
  /** Patches dont le manifest définitif existe déjà (les provisoires sont à refaire) */
  listGenerated: () => Promise<Set<string>>
  /** Capture le HTML en PNG à `relPath` (relatif au dossier des infographies) */
  renderPng: (html: string, relPath: string) => Promise<void>
  writeText: (relPath: string, content: string) => Promise<void>
  /** Contenu d'un fichier du dossier des infographies, `null` s'il n'existe pas */
  readText: (relPath: string) => Promise<string | null>
  log: {
    info: (msg: string, meta?: Record<string, unknown>) => Promise<void>
    error: (msg: string, meta?: Record<string, unknown>) => Promise<void>
  }
  /** Parties du patch suivant au-delà desquelles le précédent est réputé clos */
  minNextPatchMatches: number
  /** Préfixe des images dans le HTML (file:// vers frontend/public pour la capture) */
  assetBase?: string
}

export type PatchInfographicResult =
  | { status: 'idle' }
  | { status: 'generated'; patch: string; files: string[] }
  | { status: 'failed'; patch: string; error: string }

export const ALL_REGIONS = 'ALL'
const LANGS: InfographicLang[] = ['fr', 'en']

async function fetchRaw(deps: PatchInfographicDeps, patch: string, region: string): Promise<RawPatchStats> {
  const q = `?version=${encodeURIComponent(patch)}${region === ALL_REGIONS ? '' : `&region=${encodeURIComponent(region)}`}`
  const [champions, sides, teams, duration, abandons, otpChampions] = await Promise.all([
    deps.fetchJson(`champions${q}`),
    deps.fetchJson(`overview-sides${q}`),
    deps.fetchJson(`overview-teams${q}`),
    deps.fetchJson(`overview-duration-winrate${q}`),
    deps.fetchJson(`overview-abandons${q}`),
    deps.fetchJson(`champions${q}&otpPlayers=only`),
  ])
  return { champions, sides, teams, duration, abandons, otpChampions } as RawPatchStats
}

export interface InfographicIndexEntry {
  patch: string
  regions: string[]
  langs: InfographicLang[]
  generatedAt: string
}

/** `index.json` : patches disponibles (plus récent d'abord), lu par la page /statistics/infographics. */
async function updateIndex(deps: PatchInfographicDeps, entry: InfographicIndexEntry): Promise<void> {
  let patches: InfographicIndexEntry[] = []
  try {
    const raw = await deps.readText('index.json')
    if (raw) patches = (JSON.parse(raw) as { patches?: InfographicIndexEntry[] }).patches ?? []
  } catch {
    patches = []
  }
  patches = [entry, ...patches.filter((p) => p.patch !== entry.patch)].sort((a, b) => compareVersions(b.patch, a.patch))
  await deps.writeText('index.json', JSON.stringify({ patches }, null, 2))
}

export async function runPatchInfographicJob(
  deps: PatchInfographicDeps,
  opts: { patch?: string } = {},
): Promise<PatchInfographicResult> {
  const { versions } = (await deps.fetchJson('versions-with-matches')) as {
    versions: Array<{ version: string; matchCount: number }>
  }
  let patch = opts.patch ?? null
  if (!patch) {
    patch = pickPatchToGenerate(versions, await deps.listGenerated(), deps.minNextPatchMatches)
    if (!patch) return { status: 'idle' }
  }
  const target = patch
  // Patch encore ouvert (généré à la main) : manifest provisoire, le cron le refera à sa clôture.
  const provisional = !versions.some(
    (v) => compareVersions(v.version, target) > 0 && v.matchCount >= deps.minNextPatchMatches,
  )

  try {
    const names = await deps.loadNames()
    const { regions } = (await deps.fetchJson('regions')) as { regions: string[] }
    const files: string[] = []
    for (const region of [ALL_REGIONS, ...regions]) {
      const data = buildInfographicData(await fetchRaw(deps, patch, region), names, patch, region)
      for (const lang of LANGS) {
        const rel = `${patch}/${lang}-${region}.png`
        await deps.renderPng(renderInfographicHtml(data, lang, { assetBase: deps.assetBase ?? '/' }), rel)
        files.push(rel)
      }
    }
    await deps.writeText(
      `${patch}/manifest.json`,
      JSON.stringify(
        { patch, generatedAt: new Date().toISOString(), provisional, regions: [ALL_REGIONS, ...regions], files },
        null,
        2,
      ),
    )
    await updateIndex(deps, { patch, regions: [ALL_REGIONS, ...regions], langs: LANGS, generatedAt: new Date().toISOString() })
    await deps.log.info('Patch infographic generated', { patch, files: files.length })
    return { status: 'generated', patch, files }
  } catch (err) {
    await deps.log.error('Patch infographic failed', { patch, error: String(err) })
    return { status: 'failed', patch, error: String(err) }
  }
}
