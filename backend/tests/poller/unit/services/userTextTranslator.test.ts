import { describe, expect, it, vi } from 'vitest'
import {
  createUserTextTranslator,
  parseTranslationRequest,
  TranslationUnavailableError,
} from '../../../../src/services/userTextTranslator.js'

type Detection = { language: string; confidence: number }

function engineReturning(
  translate: (q: string) => string,
  detections: Detection[] = [{ language: 'es', confidence: 100 }]
) {
  return vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body))
    if (String(url).endsWith('/detect')) return new Response(JSON.stringify(detections))
    return new Response(JSON.stringify({ translatedText: translate(body.q) }), {
      status: 200,
    })
  })
}

function bodiesSentTo(fetchEngine: ReturnType<typeof engineReturning>, path: string) {
  return fetchEngine.mock.calls
    .filter(([url]) => String(url) === `http://engine${path}`)
    .map(([, init]) => JSON.parse(String(init?.body)))
}

describe('parseTranslationRequest', () => {
  it('unit_returns_request_when_body_is_valid', () => {
    const body = {
      target: 'fr',
      segments: [{ text: 'hello', format: 'text' }],
    }

    expect(parseTranslationRequest(body)).toEqual(body)
  })

  it.each([
    ['no body', null],
    ['unknown target', { target: 'xx', segments: [{ text: 'a', format: 'text' }] }],
    ['no segment', { target: 'fr', segments: [] }],
    ['bad format', { target: 'fr', segments: [{ text: 'a', format: 'pdf' }] }],
    ['non string text', { target: 'fr', segments: [{ text: 3, format: 'text' }] }],
    [
      'too many segments',
      { target: 'fr', segments: Array(41).fill({ text: 'a', format: 'text' }) },
    ],
    [
      'text too long',
      {
        target: 'fr',
        segments: [{ text: 'a'.repeat(10_001), format: 'text' }],
      },
    ],
    [
      'total too long',
      {
        target: 'fr',
        segments: Array(5).fill({ text: 'a'.repeat(9_000), format: 'text' }),
      },
    ],
  ])('unit_returns_null_when_body_is_invalid (%s)', (_label, body) => {
    expect(parseTranslationRequest(body)).toBeNull()
  })
})

describe('createUserTextTranslator', () => {
  it('unit_translates_each_segment_in_order_when_engine_answers', async () => {
    const fetchEngine = engineReturning((q) => `[fr] ${q}`)
    const translator = createUserTextTranslator({
      baseUrl: 'http://engine/',
      fetch: fetchEngine,
    })

    const texts = await translator.translate({
      target: 'fr',
      segments: [
        { text: '<b>one</b>', format: 'html' },
        { text: 'two', format: 'text' },
      ],
    })

    expect(texts).toEqual(['[fr] <b>one</b>', '[fr] two'])
    expect(bodiesSentTo(fetchEngine, '/translate')[0]).toEqual({
      q: '<b>one</b>',
      source: 'es',
      target: 'fr',
      format: 'html',
    })
  })

  it('unit_skips_engine_when_text_is_blank_or_already_translated', async () => {
    const fetchEngine = engineReturning((q) => q.toUpperCase())
    const translator = createUserTextTranslator({
      baseUrl: 'http://engine',
      fetch: fetchEngine,
    })
    const segment = { text: 'hello', format: 'text' as const }

    await translator.translate({ target: 'fr', segments: [segment] })
    const texts = await translator.translate({
      target: 'fr',
      segments: [segment, { text: '  ', format: 'text' }],
    })

    expect(texts).toEqual(['HELLO', '  '])
    expect(bodiesSentTo(fetchEngine, '/translate')).toHaveLength(1)
  })

  it('unit_evicts_oldest_entry_when_cache_is_full', async () => {
    const fetchEngine = engineReturning((q) => q)
    const translator = createUserTextTranslator({
      baseUrl: 'http://engine',
      fetch: fetchEngine,
      maxCacheEntries: 1,
    })
    const request = (text: string) =>
      translator.translate({
        target: 'fr',
        segments: [{ text, format: 'text' }],
      })

    await request('a')
    await request('b')
    await request('a')

    expect(bodiesSentTo(fetchEngine, '/translate')).toHaveLength(3)
  })

  it('unit_detects_language_on_readable_text_when_segment_has_html_and_links', async () => {
    const fetchEngine = engineReturning((q) => q)
    const translator = createUserTextTranslator({
      baseUrl: 'http://engine',
      fetch: fetchEngine,
    })
    const link = '<a href="https://youtu.be/abc">https://youtu.be/abc</a>'

    await translator.translate({
      target: 'en',
      segments: [{ text: `<p>Ma&nbsp;vidéo ${link} ici</p>`, format: 'html' }],
    })

    expect(bodiesSentTo(fetchEngine, '/detect')).toEqual([{ q: 'Ma vidéo ici' }])
  })

  it.each([
    ['confident', 'en', [['es', 100]], 'es'],
    [
      'unsure, site language possible',
      'en',
      [
        ['pt', 71],
        ['fr', 29],
      ],
      'fr',
    ],
    [
      'unsure, no site language',
      'en',
      [
        ['pt', 60],
        ['es', 40],
      ],
      'pt',
    ],
    ['nothing detected', 'fr', [], 'auto'],
  ] as const)(
    'unit_picks_source_language_when_detection_is_%s',
    async (_label, target, found, source) => {
      const detections = found.map(([language, confidence]) => ({
        language,
        confidence,
      }))
      const fetchEngine = engineReturning((q) => q, detections)
      const translator = createUserTextTranslator({
        baseUrl: 'http://engine',
        fetch: fetchEngine,
      })

      await translator.translate({
        target,
        segments: [{ text: 'texte', format: 'text' }],
      })

      expect(bodiesSentTo(fetchEngine, '/translate')[0].source).toBe(source)
    }
  )

  it.each([
    ['Poke avec le Q', 'en', 'en', 15, 'fr'],
    ['Prends Zhonya si Zed fed', 'en', 'en', 100, 'fr'],
    ['Ma chaîne', 'en', 'en', 15, 'fr'],
    ['Freeze the wave with E', 'fr', 'fr', 90, 'en'],
    ['Juega con la Q si puedes', 'en', 'es', 90, 'es'],
  ] as const)(
    'unit_corrects_french_english_mixup_when_small_words_tell (%s)',
    async (text, target, language, confidence, source) => {
      const fetchEngine = engineReturning((q) => q, [{ language, confidence }])
      const translator = createUserTextTranslator({ baseUrl: 'http://engine', fetch: fetchEngine })

      await translator.translate({ target, segments: [{ text, format: 'text' }] })

      expect(bodiesSentTo(fetchEngine, '/translate').map((body) => body.source)).toEqual([source])
    }
  )

  it.each(['Split push', 'Play the lane with le Q safe'])(
    'unit_keeps_detected_language_when_small_words_do_not_contradict (%s)',
    async (text) => {
      const fetchEngine = engineReturning(() => 'changed', [{ language: 'en', confidence: 90 }])
      const translator = createUserTextTranslator({ baseUrl: 'http://engine', fetch: fetchEngine })

      const texts = await translator.translate({
        target: 'en',
        segments: [{ text, format: 'text' }],
      })

      expect(texts).toEqual([text])
    }
  )

  it('unit_returns_text_untouched_when_already_in_target_language', async () => {
    const fetchEngine = engineReturning(() => 'changed', [{ language: 'fr', confidence: 100 }])
    const translator = createUserTextTranslator({
      baseUrl: 'http://engine',
      fetch: fetchEngine,
    })

    const texts = await translator.translate({
      target: 'fr',
      segments: [{ text: 'Bonjour<br>', format: 'html' }],
    })

    expect(texts).toEqual(['Bonjour<br>'])
  })

  it('unit_skips_engine_when_text_is_only_a_link', async () => {
    const fetchEngine = engineReturning(() => 'changed')
    const translator = createUserTextTranslator({
      baseUrl: 'http://engine',
      fetch: fetchEngine,
    })

    const texts = await translator.translate({
      target: 'fr',
      segments: [{ text: 'https://youtu.be/abc', format: 'text' }],
    })

    expect(texts).toEqual(['https://youtu.be/abc'])
    expect(fetchEngine).not.toHaveBeenCalled()
  })

  it.each([
    ['network error', () => Promise.reject(new Error('ECONNREFUSED'))],
    ['http error', () => Promise.resolve(new Response('{}', { status: 500 }))],
    ['unexpected body', () => Promise.resolve(new Response('{"x":1}', { status: 200 }))],
  ])('unit_throws_unavailable_when_engine_fails (%s)', async (_label, fetchEngine) => {
    const translator = createUserTextTranslator({
      baseUrl: 'http://engine',
      fetch: fetchEngine,
    })

    await expect(
      translator.translate({
        target: 'fr',
        segments: [{ text: 'a', format: 'text' }],
      })
    ).rejects.toBeInstanceOf(TranslationUnavailableError)
  })
})
