import { computed, ref, watch, type Ref } from 'vue'
import { apiUrl } from '~/utils/apiUrl'
import {
  requestTranslation,
  translationTargetFor,
  type TranslationSegment,
  type TranslationTarget,
} from '~/utils/userTextTranslation'

type Translate = (segments: TranslationSegment[], target: TranslationTarget) => Promise<string[]>

const translateWithApi: Translate = (segments, target) =>
  requestTranslation({
    segments,
    target,
    url: apiUrl('/api/translate'),
    fetch: (url, init) => fetch(url, init),
  })

/** Bascule original / traduction (langue du site) pour un groupe de textes saisis par un utilisateur. */
export function useUserTextTranslation(
  source: () => TranslationSegment[],
  locale: Readonly<Ref<string>>,
  translate: Translate = translateWithApi
) {
  const segments = computed(source)
  const target = computed(() => translationTargetFor(locale.value))
  const translated = ref<string[] | null>(null)
  const isTranslated = ref(false)
  const isLoading = ref(false)
  const hasError = ref(false)
  let currentRequest = 0

  const canTranslate = computed(() => segments.value.some(segment => segment.text.trim()))

  function reset() {
    currentRequest++
    translated.value = null
    isTranslated.value = false
    isLoading.value = false
    hasError.value = false
  }

  watch(() => JSON.stringify([target.value, segments.value]), reset)

  async function toggle() {
    if (isLoading.value) return
    hasError.value = false
    if (isTranslated.value || translated.value) {
      isTranslated.value = !isTranslated.value
      return
    }
    const request = ++currentRequest
    isLoading.value = true
    try {
      const texts = await translate(segments.value, target.value)
      if (request !== currentRequest) return
      translated.value = texts
      isTranslated.value = true
    } catch {
      if (request === currentRequest) hasError.value = true
    } finally {
      if (request === currentRequest) isLoading.value = false
    }
  }

  function textAt(index: number): string {
    const original = segments.value[index]?.text ?? ''
    return isTranslated.value ? (translated.value?.[index] ?? original) : original
  }

  return { canTranslate, isTranslated, isLoading, hasError, toggle, textAt }
}
