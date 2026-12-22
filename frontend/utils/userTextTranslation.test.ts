import { describe, expect, it, vi } from 'vitest'
import {
  maskNotesEntities,
  requestTranslation,
  restoreNotesEntities,
  translationTargetFor,
} from './userTextTranslation'

const entity = (id: string) =>
  `<span class="notes-entity" contenteditable="false" data-entity-type="item" data-entity-id="${id}"><img class="notes-entity-icon" src="/i/${id}.png" alt="${id}" /></span>`

const okResponse = (payload: unknown) =>
  vi.fn(() => Promise.resolve(new Response(JSON.stringify(payload), { status: 200 })))

describe('maskNotesEntities', () => {
  it('maskNotesEntities_replaces_each_entity_when_html_has_several', () => {
    const { html, entities } = maskNotesEntities(`<p>Buy ${entity('1')} then ${entity('2')}</p>`)

    expect(html).toBe(
      '<p>Buy <span id="e0" translate="no">0</span> then <span id="e1" translate="no">1</span></p>'
    )
    expect(entities).toEqual([entity('1'), entity('2')])
  })
})

describe('restoreNotesEntities', () => {
  it('restoreNotesEntities_puts_entities_back_when_engine_moved_them', () => {
    const translated =
      '<p>Puis <span translate="no" id="e1">1</span> avec <span id="e0" translate="no">zéro</span></p>'

    const html = restoreNotesEntities(translated, [entity('1'), entity('2')])

    expect(html).toBe(`<p>Puis ${entity('2')} avec ${entity('1')}</p>`)
  })

  it('restoreNotesEntities_keeps_dollar_signs_when_entity_contains_them', () => {
    const html = restoreNotesEntities('<span id="e0" translate="no">0</span>', ['<b>$&</b>'])

    expect(html).toBe('<b>$&</b>')
  })

  it('restoreNotesEntities_throws_when_an_entity_was_lost', () => {
    expect(() => restoreNotesEntities('<p>Puis</p>', [entity('1')])).toThrow()
  })
})

describe('translationTargetFor', () => {
  it.each([
    ['fr', 'fr'],
    ['fr-FR', 'fr'],
    ['en', 'en'],
    ['de', 'en'],
  ])('translationTargetFor_returns_site_language_when_locale_is_%s', (locale, expected) => {
    expect(translationTargetFor(locale)).toBe(expected)
  })
})

describe('requestTranslation', () => {
  const segments = [{ text: 'Hello', format: 'text' as const }]

  it('requestTranslation_returns_texts_when_api_answers', async () => {
    const fetchMock = okResponse({ texts: ['Bonjour'] })

    const texts = await requestTranslation({ segments, target: 'fr', url: '/t', fetch: fetchMock })

    expect(texts).toEqual(['Bonjour'])
    expect(fetchMock).toHaveBeenCalledWith(
      '/t',
      expect.objectContaining({ method: 'POST', body: JSON.stringify({ target: 'fr', segments }) })
    )
  })

  it('requestTranslation_restores_entities_when_html_segment_has_some', async () => {
    const fetchMock = okResponse({ texts: ['Achète <span id="e0" translate="no">0</span>'] })

    const texts = await requestTranslation({
      segments: [{ text: `Buy ${entity('1')}`, format: 'html' }],
      target: 'fr',
      url: '/t',
      fetch: fetchMock,
    })

    expect(texts).toEqual([`Achète ${entity('1')}`])
  })

  it('requestTranslation_throws_when_api_is_unavailable', async () => {
    const fetchMock = vi.fn(() => Promise.resolve(new Response('{}', { status: 503 })))

    await expect(
      requestTranslation({ segments, target: 'fr', url: '/t', fetch: fetchMock })
    ).rejects.toThrow()
  })

  it.each([[{}], [{ texts: [] }], [{ texts: [1] }]])(
    'requestTranslation_throws_when_payload_is_invalid_%#',
    async payload => {
      await expect(
        requestTranslation({ segments, target: 'fr', url: '/t', fetch: okResponse(payload) })
      ).rejects.toThrow()
    }
  )
})
