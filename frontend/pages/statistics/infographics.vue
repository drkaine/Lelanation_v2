<template>
  <div class="statistics flex min-h-screen min-w-0 flex-col overflow-x-hidden text-text">
    <StatisticsFiltersPanel
      :active-filters-count="activeFiltersCount"
      :global-filters="false"
      main-class="min-w-0 flex-1 p-4 max-lg:pb-20 lg:px-3 lg:pb-4 lg:pt-4"
      @reset="resetFilters"
    >
      <div v-if="selection" class="statistics-filters-fields flex flex-col gap-3">
        <div>
          <div class="mb-1 text-sm font-medium text-text">{{ t('infographicsPage.patch') }}</div>
          <div class="flex flex-wrap gap-1">
            <button
              v-for="p in index"
              :key="p.patch"
              type="button"
              class="infographic-chip"
              :class="p.patch === selection.patch ? CHIP_ON : CHIP_OFF"
              :aria-pressed="p.patch === selection.patch"
              @click="select({ patch: p.patch })"
            >
              {{ p.patch }}
            </button>
          </div>
        </div>
        <div>
          <div class="mb-1 text-sm font-medium text-text">
            {{ t('infographicsPage.regionLabel') }}
          </div>
          <div class="flex flex-wrap gap-1">
            <button
              v-for="r in currentEntry?.regions ?? []"
              :key="r"
              type="button"
              class="infographic-chip"
              :class="r === selection.region ? CHIP_ON : CHIP_OFF"
              :aria-pressed="r === selection.region"
              @click="select({ region: r })"
            >
              {{ regionLabel(r) }}
            </button>
          </div>
        </div>
      </div>

      <template #main>
        <div class="mx-auto max-w-4xl space-y-3">
          <section v-if="pending" class="ui-build-card-surface rounded-xl p-4 text-sm text-text/60">
            {{ t('infographicsPage.loading') }}
          </section>
          <section
            v-else-if="!selection"
            class="ui-build-card-surface rounded-xl p-4 text-sm text-text/70"
          >
            {{ t('infographicsPage.empty') }}
          </section>
          <section v-else class="ui-build-card-surface rounded-xl p-2 sm:p-3">
            <div class="flex items-start gap-2">
              <button
                type="button"
                class="min-w-0 flex-1 cursor-zoom-in"
                :title="t('infographicsPage.enlarge')"
                :aria-label="t('infographicsPage.enlarge')"
                @click="openViewer"
              >
                <img
                  :key="imageUrl"
                  :src="imageUrl"
                  :alt="imageAlt"
                  class="h-auto w-full rounded-lg"
                  width="1000"
                  height="1400"
                />
              </button>
              <div class="flex shrink-0 flex-col gap-2">
                <button
                  type="button"
                  class="ui-build-card-button inline-flex items-center justify-center rounded-md p-2"
                  :aria-label="t('infographicsPage.download')"
                  :title="t('infographicsPage.download')"
                  @click="download"
                >
                  <Icon name="mdi:download" size="22" />
                </button>
                <button
                  type="button"
                  class="ui-build-card-button inline-flex items-center justify-center rounded-md p-2"
                  :aria-label="shareLabel"
                  :title="shareLabel"
                  @click="share"
                >
                  <Icon :name="shareIcon" size="22" />
                </button>
              </div>
            </div>
            <p v-if="generatedLabel" class="mt-2 text-right text-xs text-text/50">
              {{ generatedLabel }}
            </p>
          </section>
        </div>
      </template>
    </StatisticsFiltersPanel>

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
          class="ui-build-card-button infographic-viewer-close inline-flex items-center justify-center rounded-md p-2"
          :aria-label="t('infographicsPage.close')"
          @click="viewerOpen = false"
        >
          <Icon name="mdi:close" size="22" />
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
import StatisticsFiltersPanel from '~/components/statistics/StatisticsFiltersPanel.vue'
import { copyPngBlobToClipboard } from '~/utils/buildCardShareImage'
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

const CHIP_ON = 'bg-info/20 ring-1 ring-info/60 text-text'
const CHIP_OFF = 'bg-chrome text-text/80 hover:bg-white/10'

function select(patch: Partial<Pick<InfographicSelection, 'patch' | 'region'>>) {
  if (!selection.value) return
  const next = resolveInfographicSelection(
    index.value,
    { ...selection.value, ...patch },
    locale.value
  )
  if (!next) return
  const { lang: _lang, ...query } = route.query
  router.replace({ query: { ...query, patch: next.patch, region: next.region } })
}

const activeFiltersCount = computed(() => {
  const sel = selection.value
  if (!sel) return 0
  return (sel.patch !== index.value[0]?.patch ? 1 : 0) + (sel.region !== 'ALL' ? 1 : 0)
})

function resetFilters() {
  const { patch: _p, region: _r, lang: _l, ...query } = route.query
  router.replace({ query })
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
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKey)
  document.body.style.overflow = ''
})
watch(viewerOpen, open => {
  document.body.style.overflow = open ? 'hidden' : ''
})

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

type ShareState = 'idle' | 'image' | 'link' | 'error'
const shareState = ref<ShareState>('idle')
let shareTimer: ReturnType<typeof setTimeout> | undefined

function flashShare(state: ShareState) {
  shareState.value = state
  clearTimeout(shareTimer)
  shareTimer = setTimeout(() => (shareState.value = 'idle'), 2000)
}

/** Comme les builds : l'image va dans le presse-papiers ; à défaut, le lien. */
async function share() {
  if (!selection.value) return
  const blob = await fetchImageBlob()
  if (blob && (await copyPngBlobToClipboard(blob))) return flashShare('image')
  try {
    await navigator.clipboard.writeText(window.location.href)
    flashShare('link')
  } catch {
    flashShare('error')
  }
}

const shareLabel = computed(() => {
  if (shareState.value === 'image') return t('infographicsPage.imageCopied')
  if (shareState.value === 'link') return t('infographicsPage.copied')
  if (shareState.value === 'error') return t('infographicsPage.copyError')
  return t('infographicsPage.share')
})

const shareIcon = computed(() => {
  if (shareState.value === 'error') return 'mdi:alert-circle-outline'
  return shareState.value === 'idle' ? 'mdi:content-copy' : 'mdi:check'
})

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
  border-radius: 0.25rem;
  padding: 0.125rem 0.375rem;
  font-size: 0.75rem;
  font-weight: 600;
  transition: background-color 0.15s;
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
}
</style>
