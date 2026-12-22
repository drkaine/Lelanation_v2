import { describe, expect, it, vi } from 'vitest'
import { effectScope, nextTick, ref } from 'vue'
import { useUserTextTranslation } from './useUserTextTranslation'
import type { TranslationSegment } from '~/utils/userTextTranslation'

function setup(translate: (s: TranslationSegment[], t: 'fr' | 'en') => Promise<string[]>) {
  const text = ref('Hello')
  const locale = ref('fr')
  const state = effectScope().run(() =>
    useUserTextTranslation(() => [{ text: text.value, format: 'text' }], locale, translate)
  )
  if (!state) throw new Error('scope inactive')
  return { text, locale, state }
}

describe('useUserTextTranslation', () => {
  it('textAt_returns_translation_when_toggled', async () => {
    const { state } = setup(() => Promise.resolve(['Bonjour']))

    await state.toggle()

    expect(state.isTranslated.value).toBe(true)
    expect(state.textAt(0)).toBe('Bonjour')
  })

  it('toggle_shows_original_then_reuses_translation_when_called_again', async () => {
    const translate = vi.fn(() => Promise.resolve(['Bonjour']))
    const { state } = setup(translate)

    await state.toggle()
    await state.toggle()
    const original = state.textAt(0)
    await state.toggle()

    expect(original).toBe('Hello')
    expect(state.textAt(0)).toBe('Bonjour')
    expect(translate).toHaveBeenCalledTimes(1)
  })

  it('toggle_keeps_original_and_flags_error_when_engine_fails', async () => {
    const { state } = setup(() => Promise.reject(new Error('down')))

    await state.toggle()

    expect(state.hasError.value).toBe(true)
    expect(state.isLoading.value).toBe(false)
    expect(state.textAt(0)).toBe('Hello')
  })

  it('state_resets_when_source_text_changes', async () => {
    const { state, text } = setup(() => Promise.resolve(['Bonjour']))
    await state.toggle()

    text.value = 'Bye'
    await nextTick()

    expect(state.isTranslated.value).toBe(false)
    expect(state.textAt(0)).toBe('Bye')
  })

  it('toggle_ignores_late_answer_when_locale_changed_meanwhile', async () => {
    let resolve: (texts: string[]) => void = () => {}
    const { state, locale } = setup(
      () =>
        new Promise(_resolve => {
          resolve = _resolve
        })
    )
    const pending = state.toggle()

    locale.value = 'en'
    await nextTick()
    resolve(['Bonjour'])
    await pending

    expect(state.isTranslated.value).toBe(false)
    expect(state.isLoading.value).toBe(false)
  })

  it('canTranslate_is_false_when_all_texts_are_blank', () => {
    const { state, text } = setup(() => Promise.resolve(['']))

    text.value = '  '

    expect(state.canTranslate.value).toBe(false)
  })
})
