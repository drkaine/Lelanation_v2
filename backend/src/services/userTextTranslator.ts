/**
 * Traduction des textes saisis par les utilisateurs (descriptions, notes, guides)
 * par LibreTranslate, moteur libre auto-hébergé : aucun texte ne quitte le serveur.
 */
import { createHash } from 'node:crypto'

const TARGETS = ['fr', 'en'] as const
const FORMATS = ['html', 'text'] as const
const MAX_SEGMENTS = 40
const MAX_SEGMENT_CHARS = 10_000
const MAX_TOTAL_CHARS = 40_000
const ENGINE_TIMEOUT_MS = 30_000
/** Sous ce score, le détecteur hésite (mesuré : 71 pour du français pris pour du portugais). */
const SURE_DETECTION_CONFIDENCE = 80

type TranslationTarget = (typeof TARGETS)[number]
type SegmentFormat = (typeof FORMATS)[number]
type TranslationSegment = { text: string; format: SegmentFormat }
export type TranslationRequest = {
  target: TranslationTarget
  segments: TranslationSegment[]
}

type UserTextTranslatorOptions = {
  baseUrl: string
  fetch?: typeof fetch
  maxCacheEntries?: number
}

export type UserTextTranslator = {
  translate(request: TranslationRequest): Promise<string[]>
}

export class TranslationUnavailableError extends Error {
  constructor(cause: unknown) {
    super('Translation engine unavailable', { cause })
    this.name = 'TranslationUnavailableError'
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function isSegment(value: unknown): value is TranslationSegment {
  return (
    isRecord(value) &&
    typeof value.text === 'string' &&
    value.text.length <= MAX_SEGMENT_CHARS &&
    FORMATS.some((format) => format === value.format)
  )
}

export function parseTranslationRequest(body: unknown): TranslationRequest | null {
  if (!isRecord(body) || !Array.isArray(body.segments)) return null
  const target = TARGETS.find((candidate) => candidate === body.target)
  const segments: unknown[] = body.segments
  if (!target || segments.length === 0 || segments.length > MAX_SEGMENTS) return null
  if (!segments.every(isSegment)) return null
  const totalChars = segments.reduce((total, { text }) => total + text.length, 0)
  if (totalChars > MAX_TOTAL_CHARS) return null
  return {
    target,
    segments: segments.map(({ text, format }) => ({ text, format })),
  }
}

/** Texte lisible seul : balises et URL font passer un texte court pour de l'anglais. */
function readableText({ text, format }: TranslationSegment): string {
  const withoutMarkup =
    format === 'html' ? text.replace(/<[^>]*>/g, ' ').replace(/&[#\w]+;/g, ' ') : text
  return withoutMarkup
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/** Petits mots propres à une seule des deux langues (« on », « a », « plus »… existent dans les deux). */
const FRENCH_WORDS = new Set(
  (
    'le la les un une des du de au aux et ou où ce cette ces mon ma mes ton ta tes sa ses ' +
    'notre votre vos nos je tu il elle nous vous ils elles qui que quoi quand si ne pas sans avec ' +
    'pour par dans sur sous chez en est sont avez avoir être faire puis mais donc alors après avant ' +
    'contre très bien trop peu tout tous toute prends prenez joue jouez fais faites évite évitez'
  ).split(' ')
)
const ENGLISH_WORDS = new Set(
  (
    'the an of and with without then if my your his her their our you he she it they we who that ' +
    'this these those when not do does for from by in into to at is are was be have has will can ' +
    'should but so after before against very too much all take play buy use avoid get'
  ).split(' ')
)
const FRENCH_LETTERS = /[àâçèéêëîïôùûœ]/

/** Le jargon anglais (« poke », « freeze ») trompe le détecteur ; les petits mots, non. */
function languageFromSmallWords(readable: string): TranslationTarget | null {
  const words = readable.toLowerCase().match(/\p{L}+/gu) ?? []
  const french = words.filter((word) => FRENCH_WORDS.has(word) || FRENCH_LETTERS.test(word)).length
  const english = words.filter((word) => ENGLISH_WORDS.has(word)).length
  if (french === english) return null
  return french > english ? 'fr' : 'en'
}

function pickSourceLanguage(detections: unknown, readable: string): string {
  if (!Array.isArray(detections)) throw new Error('Unexpected engine response')
  const candidates = detections.flatMap((candidate: unknown) =>
    isRecord(candidate) &&
    typeof candidate.language === 'string' &&
    typeof candidate.confidence === 'number'
      ? [{ language: candidate.language, confidence: candidate.confidence }]
      : []
  )
  const best = candidates[0]
  if (!best) return 'auto'
  // Le site est fr/en : en cas de doute, ces langues sont les plus probables.
  const considered = best.confidence >= SURE_DETECTION_CONFIDENCE ? [best] : candidates
  const siteLanguage = considered.find(({ language }) => TARGETS.some((site) => site === language))
  if (!siteLanguage) return best.language
  return languageFromSmallWords(readable) ?? siteLanguage.language
}

export function createUserTextTranslator({
  baseUrl,
  fetch: fetchEngine = fetch,
  maxCacheEntries = 2_000,
}: UserTextTranslatorOptions): UserTextTranslator {
  const engineUrl = baseUrl.replace(/\/+$/, '')
  // Mémoire du process et non Redis : Redis porte les files BullMQ, un visiteur ne doit pas pouvoir le remplir.
  const cache = new Map<string, string>()

  async function askEngine(path: string, body: Record<string, string>): Promise<unknown> {
    const response = await fetchEngine(`${engineUrl}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(ENGINE_TIMEOUT_MS),
    })
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    return response.json()
  }

  async function translateReadable(
    { text, format }: TranslationSegment,
    readable: string,
    target: TranslationTarget
  ): Promise<string> {
    try {
      const source = pickSourceLanguage(await askEngine('/detect', { q: readable }), readable)
      if (source === target) return text
      const payload = await askEngine('/translate', {
        q: text,
        source,
        target,
        format,
      })
      if (!isRecord(payload) || typeof payload.translatedText !== 'string') {
        throw new Error('Unexpected engine response')
      }
      return payload.translatedText
    } catch (error) {
      throw new TranslationUnavailableError(error)
    }
  }

  async function translateSegment(
    segment: TranslationSegment,
    target: TranslationTarget
  ): Promise<string> {
    const readable = readableText(segment)
    if (!readable) return segment.text
    const key = createHash('sha256')
      .update(`${target}\0${segment.format}\0${segment.text}`)
      .digest('hex')
    const cached = cache.get(key)
    if (cached !== undefined) return cached

    const translated = await translateReadable(segment, readable, target)
    cache.set(key, translated)
    if (cache.size > maxCacheEntries) {
      const oldest = cache.keys().next()
      if (!oldest.done) cache.delete(oldest.value)
    }
    return translated
  }

  return {
    async translate({ target, segments }) {
      const translated: string[] = []
      // Un par un : la langue est détectée par texte et le moteur sature vite le CPU.
      for (const segment of segments) translated.push(await translateSegment(segment, target))
      return translated
    },
  }
}
