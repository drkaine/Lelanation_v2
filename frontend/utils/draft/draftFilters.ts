/** Filtres multiples de la draft (patchs, rangs) : URL ↔ listes ↔ requête API. */
import { compareVersionsDesc } from '~/utils/statistics/statsVersion'
export interface DraftFilters {
  patches: string[]
  ranks: string[]
}

/** Virgules ou paramètre répété → valeurs uniques, non vides, éventuellement restreintes. */
export function parseDraftList(raw: unknown, allowed?: readonly string[]): string[] {
  const parts = (Array.isArray(raw) ? raw : [raw])
    .filter((v): v is string => typeof v === 'string')
    .flatMap(v => v.split(','))
    .map(v => v.trim())
  const out: string[] = []
  for (const v of parts) {
    if (!v || out.includes(v) || (allowed && !allowed.includes(v))) continue
    out.push(v)
  }
  return out
}

export function toggleDraftValue(list: readonly string[], value: string): string[] {
  return list.includes(value) ? list.filter(v => v !== value) : [...list, value]
}

/** Requête `/api/stats/draft` ; région et OTP sont ajoutés par `apiUrl` (cookies). */
export function draftApiQuery(f: DraftFilters): string {
  const params = new URLSearchParams()
  if (f.patches.length) params.set('patch', f.patches.join(','))
  params.set('rankTier', f.ranks.length ? f.ranks.join(',') : 'ALL')
  params.set('layout', 'columns')
  return params.toString()
}

/** Paramètres d'URL de la page (lien partageable). */
export function draftFiltersQuery(f: DraftFilters): { version?: string; rank?: string } {
  return {
    ...(f.patches.length ? { version: f.patches.join(',') } : {}),
    ...(f.ranks.length ? { rank: f.ranks.join(',') } : {}),
  }
}

/** Patchs de `/versions-with-matches` (triés par volume) → du plus récent au plus ancien. */
export function draftVersionList(rows: readonly { version: string }[]): string[] {
  return rows.map(r => r.version).sort(compareVersionsDesc)
}
