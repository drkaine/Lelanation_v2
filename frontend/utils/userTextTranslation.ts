/**
 * Traduction des textes saisis par les utilisateurs (descriptions, notes, guides).
 * Le moteur (LibreTranslate auto-hébergé) est appelé par le backend : `/api/translate`.
 */

export type TranslationTarget = 'fr' | 'en'

export interface TranslationSegment {
  text: string
  /** `html` : balises conservées par le moteur. L'appelant doit re-sanitizer le résultat. */
  format: 'html' | 'text'
}

export interface TranslationRequest {
  segments: TranslationSegment[]
  target: TranslationTarget
  url: string
  fetch: (url: string, init: RequestInit) => Promise<Response>
}

const NOTES_ENTITY_RE = /<span class="notes-entity"[^>]*>[\s\S]*?<\/span>/g
const PLACEHOLDER_RE = /<span\b[^>]*\bid="e(\d+)"[^>]*>[\s\S]*?<\/span>/g

export function translationTargetFor(locale: string): TranslationTarget {
  return locale.toLowerCase().startsWith('fr') ? 'fr' : 'en'
}

/** Remplace les entités (objets, sorts…) d'un HTML déjà sanitizé par des repères non traduits. */
export function maskNotesEntities(html: string): { html: string; entities: string[] } {
  const entities: string[] = []
  const masked = html.replace(NOTES_ENTITY_RE, entity => {
    const index = entities.push(entity) - 1
    return `<span id="e${index}" translate="no">${index}</span>`
  })
  return { html: masked, entities }
}

/** Remet les entités en place. Échoue si le moteur en a perdu une : mieux vaut garder l'original. */
export function restoreNotesEntities(html: string, entities: string[]): string {
  const restored = new Set<number>()
  const result = html.replace(PLACEHOLDER_RE, (placeholder, rawIndex: string) => {
    const index = Number(rawIndex)
    const entity = entities[index]
    if (entity === undefined) return placeholder
    restored.add(index)
    return entity
  })
  if (restored.size !== entities.length) throw new Error('translation lost a notes entity')
  return result
}

function readTexts(payload: unknown, expected: number): string[] {
  if (typeof payload === 'object' && payload !== null && 'texts' in payload) {
    const { texts } = payload
    if (
      Array.isArray(texts) &&
      texts.length === expected &&
      texts.every((text): text is string => typeof text === 'string')
    ) {
      return texts
    }
  }
  throw new Error('invalid translation payload')
}

export async function requestTranslation(request: TranslationRequest): Promise<string[]> {
  const masked = request.segments.map(({ text, format }) =>
    format === 'html' ? maskNotesEntities(text) : { html: text, entities: [] }
  )
  const response = await request.fetch(request.url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      target: request.target,
      segments: request.segments.map(({ format }, i) => ({ text: masked[i]?.html ?? '', format })),
    }),
  })
  if (!response.ok) throw new Error(`translation failed: ${response.status}`)
  const texts = readTexts(await response.json(), request.segments.length)
  return texts.map((text, i) => restoreNotesEntities(text, masked[i]?.entities ?? []))
}
