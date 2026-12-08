/**
 * Infographies de fin de patch (générées par le backend dans `public/infographics`).
 * `index.json` → patches disponibles ; sélection patch / région / langue depuis l'URL.
 */
import { sanitizeFilenameSegment } from './chartShareImage'

export type InfographicLang = 'fr' | 'en'

export interface InfographicPatch {
  patch: string
  regions: string[]
  langs: InfographicLang[]
  generatedAt: string
}

export interface InfographicSelection {
  patch: string
  region: string
  lang: InfographicLang
}

const PATCH_RE = /^\d+\.\d+$/
const REGION_RE = /^[A-Z0-9]{2,8}$/
const LANGS: InfographicLang[] = ['fr', 'en']

function comparePatch(a: string, b: string): number {
  const [a1 = 0, a2 = 0] = a.split('.').map(Number)
  const [b1 = 0, b2 = 0] = b.split('.').map(Number)
  return a1 - b1 || a2 - b2
}

export function parseInfographicIndex(raw: unknown): InfographicPatch[] {
  const patches = (raw as { patches?: unknown } | null)?.patches
  if (!Array.isArray(patches)) return []
  const out: InfographicPatch[] = []
  for (const p of patches as Array<Record<string, unknown>>) {
    if (!p || typeof p.patch !== 'string' || !PATCH_RE.test(p.patch)) continue
    const regions = Array.isArray(p.regions)
      ? p.regions.filter((r): r is string => typeof r === 'string' && REGION_RE.test(r))
      : []
    const langs = Array.isArray(p.langs)
      ? LANGS.filter(l => (p.langs as unknown[]).includes(l))
      : []
    if (!regions.length || !langs.length) continue
    out.push({
      patch: p.patch,
      regions,
      langs,
      generatedAt: typeof p.generatedAt === 'string' ? p.generatedAt : '',
    })
  }
  return out.sort((a, b) => comparePatch(b.patch, a.patch))
}

export function resolveInfographicSelection(
  index: InfographicPatch[],
  query: { patch?: unknown; region?: unknown; lang?: unknown },
  locale: string
): InfographicSelection | null {
  const entry = index.find(p => p.patch === query.patch) ?? index[0]
  if (!entry) return null
  const region =
    typeof query.region === 'string' && entry.regions.includes(query.region)
      ? query.region
      : entry.regions.includes('ALL')
        ? 'ALL'
        : entry.regions[0]!
  const wanted = [query.lang, locale].find(
    (l): l is InfographicLang => typeof l === 'string' && entry.langs.includes(l as InfographicLang)
  )
  return { patch: entry.patch, region, lang: wanted ?? entry.langs[0]! }
}

export function infographicUrl(sel: InfographicSelection): string {
  return `/infographics/${sel.patch}/${sel.lang}-${sel.region}.png`
}

export function infographicFilename(sel: InfographicSelection): string {
  return `lelanation-patch-${sanitizeFilenameSegment(sel.patch)}-${sanitizeFilenameSegment(sel.region)}-${sel.lang}.png`
}

const REGION_KEYS: Record<string, string> = { ALL: 'all', EUW1: 'euw', KR: 'kr' }

/** Clé i18n `infographicsPage.regions.<key>`, ou `null` → afficher le code brut. */
export function regionLabelKey(region: string): string | null {
  return REGION_KEYS[region] ?? null
}
