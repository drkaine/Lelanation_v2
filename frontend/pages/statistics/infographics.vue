<template>
  <div class="min-h-screen bg-background px-[10px] py-4 text-text sm:px-3 lg:px-6">
    <div class="mx-auto max-w-4xl space-y-4">
      <section class="ui-build-card-surface rounded-xl p-4">
        <h1 class="text-2xl font-bold tracking-tight text-text-accent">
          {{ t('infographicsPage.title') }}
        </h1>
        <p class="mt-2 text-sm text-text/70">{{ t('infographicsPage.description') }}</p>
      </section>

      <section v-if="pending" class="ui-build-card-surface rounded-xl p-4 text-sm text-text/60">
        {{ t('infographicsPage.loading') }}
      </section>
      <section
        v-else-if="!selection"
        class="ui-build-card-surface rounded-xl p-4 text-sm text-text/70"
      >
        {{ t('infographicsPage.empty') }}
      </section>

      <template v-else>
        <section class="ui-build-card-surface flex flex-wrap items-end gap-4 rounded-xl p-4">
          <label class="flex flex-col gap-1 text-xs uppercase tracking-wide text-text/60">
            {{ t('infographicsPage.patch') }}
            <select
              class="rounded-md border border-primary/40 bg-background px-2 py-1 text-sm text-text"
              :value="selection.patch"
              @change="select({ patch: ($event.target as HTMLSelectElement).value })"
            >
              <option v-for="p in index" :key="p.patch" :value="p.patch">{{ p.patch }}</option>
            </select>
          </label>
          <div class="flex flex-col gap-1">
            <span class="text-xs uppercase tracking-wide text-text/60">
              {{ t('infographicsPage.regionLabel') }}
            </span>
            <div class="flex flex-wrap gap-1">
              <button
                v-for="r in currentEntry?.regions ?? []"
                :key="r"
                type="button"
                class="infographic-chip"
                :class="{ 'is-active': r === selection.region }"
                :aria-pressed="r === selection.region"
                @click="select({ region: r })"
              >
                {{ regionLabel(r) }}
              </button>
            </div>
          </div>
          <div class="flex flex-col gap-1">
            <span class="text-xs uppercase tracking-wide text-text/60">
              {{ t('infographicsPage.lang') }}
            </span>
            <div class="flex gap-1">
              <button
                v-for="l in currentEntry?.langs ?? []"
                :key="l"
                type="button"
                class="infographic-chip"
                :class="{ 'is-active': l === selection.lang }"
                :aria-pressed="l === selection.lang"
                @click="select({ lang: l })"
              >
                {{ l === 'fr' ? t('infographicsPage.langFr') : t('infographicsPage.langEn') }}
              </button>
            </div>
          </div>
          <div class="ml-auto flex flex-wrap gap-2">
            <button type="button" class="ui-build-card-button" @click="openViewer">
              {{ t('infographicsPage.enlarge') }}
            </button>
            <button type="button" class="ui-build-card-button" @click="download">
              {{ t('infographicsPage.download') }}
            </button>
            <button type="button" class="ui-build-card-button" @click="share">
              {{ copied ? t('infographicsPage.copied') : t('infographicsPage.share') }}
            </button>
          </div>
        </section>

        <section class="ui-build-card-surface rounded-xl p-2 sm:p-3">
          <button
            type="button"
            class="block w-full cursor-zoom-in"
            :title="t('infographicsPage.enlarge')"
            @click="openViewer"
          >
            <img
              :key="imageUrl"
              :src="imageUrl"
              :alt="imageAlt"
              class="mx-auto h-auto w-full max-w-[1000px] rounded-lg"
              width="1000"
              height="1400"
            />
          </button>
          <p v-if="generatedLabel" class="mt-2 text-right text-xs text-text/50">
            {{ generatedLabel }}
          </p>
        </section>
      </template>
    </div>

    <Teleport to="body">
      <div
        v-if="viewerOpen && selection"
        class="infographic-viewer"
        role="dialog"
        aria-modal="true"
        :aria-label="imageAlt"
        @click.self="viewerOpen = false"
      >
        <button
          ref="closeButton"
          type="button"
          class="infographic-viewer-close"
          :aria-label="t('infographicsPage.close')"
          @click="viewerOpen = false"
        >
          ✕
        </button>
        <img
          :src="imageUrl"
          :alt="imageAlt"
          class="infographic-viewer-img"
          :class="{ 'is-zoomed': zoomed }"
          @click="zoomed = !zoomed"
        />
      </div>
    </Teleport>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useAsyncData, useHead, useRoute, useRouter, useRuntimeConfig } from '#imports'
import { downloadPngBlob } from '~/utils/chartShareImage'
import {
  infographicFilename,
  infographicUrl,
  parseInfographicIndex,
  regionLabelKey,
  resolveInfographicSelection,
  type InfographicSelection,
} from '~/utils/infographics'

const { t, locale } = useI18n()
const route = useRoute()
const router = useRouter()
const siteUrl = String(useRuntimeConfig().public.siteUrl ?? '').replace(/\/$/, '')

function loadIndex(): Promise<unknown> {
  return $fetch<unknown>('/infographics/index.json')
    .then(r => (r && typeof r === 'object' ? r : null))
    .catch(() => null)
}

const { data: rawIndex, pending } = await useAsyncData('infographics-index', loadIndex)
const index = computed(() => parseInfographicIndex(rawIndex.value))
const selection = computed(() =>
  resolveInfographicSelection(index.value, route.query, locale.value)
)
const currentEntry = computed(() => index.value.find(p => p.patch === selection.value?.patch))
const imageUrl = computed(() => (selection.value ? infographicUrl(selection.value) : ''))

function regionLabel(region: string): string {
  const key = regionLabelKey(region)
  if (key === 'all') return t('infographicsPage.regions.all')
  if (key === 'euw') return t('infographicsPage.regions.euw')
  if (key === 'kr') return t('infographicsPage.regions.kr')
  return region
}

const imageAlt = computed(() =>
  selection.value
    ? t('infographicsPage.imageAlt', {
        patch: selection.value.patch,
        region: regionLabel(selection.value.region),
      })
    : ''
)

const generatedLabel = computed(() => {
  const at = currentEntry.value?.generatedAt
  if (!at) return ''
  const d = new Date(at)
  if (Number.isNaN(d.getTime())) return ''
  return t('infographicsPage.generatedAt', { date: d.toLocaleDateString(locale.value) })
})

function select(patch: Partial<InfographicSelection>) {
  if (!selection.value) return
  const next = resolveInfographicSelection(
    index.value,
    { ...selection.value, ...patch },
    locale.value
  )
  if (next) router.replace({ query: { ...route.query, ...next } })
}

const viewerOpen = ref(false)
const zoomed = ref(false)
const closeButton = ref<HTMLButtonElement | null>(null)

function openViewer() {
  zoomed.value = false
  viewerOpen.value = true
  nextTick(() => closeButton.value?.focus())
}

function onKey(e: KeyboardEvent) {
  if (e.key === 'Escape') viewerOpen.value = false
}
onMounted(() => {
  window.addEventListener('keydown', onKey)
  // En dev, Nitro ne sert pas `public/` pendant le SSR : relire l'index côté client.
  if (!index.value.length) {
    pending.value = true
    loadIndex()
      .then(r => (rawIndex.value = r))
      .finally(() => (pending.value = false))
  }
})
onBeforeUnmount(() => window.removeEventListener('keydown', onKey))
watch(viewerOpen, open => {
  document.body.style.overflow = open ? 'hidden' : ''
})

async function fetchImageBlob(): Promise<Blob | null> {
  try {
    const res = await fetch(imageUrl.value)
    return res.ok ? await res.blob() : null
  } catch {
    return null
  }
}

async function download() {
  if (!selection.value) return
  const blob = await fetchImageBlob()
  if (blob) downloadPngBlob(blob, infographicFilename(selection.value))
}

const copied = ref(false)

async function share() {
  const sel = selection.value
  if (!sel) return
  const url = window.location.href
  const text = t('infographicsPage.shareText', { patch: sel.patch })
  if (typeof navigator.share === 'function') {
    const blob = await fetchImageBlob()
    const file = blob ? new File([blob], infographicFilename(sel), { type: 'image/png' }) : null
    const data: ShareData =
      file && navigator.canShare?.({ files: [file] })
        ? { files: [file], title: text, text, url }
        : { title: text, text, url }
    try {
      await navigator.share(data)
      return
    } catch (e) {
      if ((e as DOMException)?.name === 'AbortError') return
    }
  }
  try {
    await navigator.clipboard.writeText(url)
    copied.value = true
    setTimeout(() => (copied.value = false), 2000)
  } catch {
    /* presse-papiers indisponible */
  }
}

useHead(() => {
  const image = selection.value ? `${siteUrl}${infographicUrl(selection.value)}` : undefined
  return {
    title: t('infographicsPage.metaTitle'),
    meta: [
      { name: 'description', content: t('infographicsPage.metaDescription') },
      { property: 'og:title', content: t('infographicsPage.metaTitle') },
      { property: 'og:description', content: t('infographicsPage.metaDescription') },
      ...(image
        ? [
            { property: 'og:image', content: image },
            { name: 'twitter:card', content: 'summary_large_image' },
            { name: 'twitter:image', content: image },
          ]
        : []),
    ],
  }
})
</script>

<style scoped>
.infographic-chip {
  border: 1px solid rgb(var(--rgb-primary) / 0.4);
  border-radius: 9999px;
  padding: 0.25rem 0.75rem;
  font-size: 0.85rem;
  color: inherit;
  transition:
    background-color 0.15s,
    color 0.15s;
}
.infographic-chip:hover {
  background: rgb(var(--rgb-primary) / 0.15);
}
.infographic-chip.is-active {
  border-color: rgb(var(--rgb-accent) / 0.85);
  background: rgb(var(--rgb-primary) / 0.25);
  color: rgb(var(--rgb-accent));
  font-weight: 600;
}
.infographic-viewer {
  position: fixed;
  inset: 0;
  z-index: 1000;
  display: flex;
  align-items: flex-start;
  justify-content: center;
  overflow: auto;
  padding: 3rem 1rem 1rem;
  background: rgb(0 0 0 / 0.88);
}
.infographic-viewer-img {
  max-width: min(100%, 1000px);
  height: auto;
  cursor: zoom-in;
  border-radius: 0.5rem;
}
.infographic-viewer-img.is-zoomed {
  max-width: none;
  width: 2000px;
  cursor: zoom-out;
}
.infographic-viewer-close {
  position: fixed;
  top: 0.75rem;
  right: 1rem;
  z-index: 1;
  width: 2.25rem;
  height: 2.25rem;
  border-radius: 9999px;
  background: rgb(255 255 255 / 0.12);
  color: #fff;
  font-size: 1.1rem;
}
.infographic-viewer-close:hover {
  background: rgb(255 255 255 / 0.25);
}
</style>
