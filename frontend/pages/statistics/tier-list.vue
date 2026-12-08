<template>
  <div class="statistics flex min-h-screen min-w-0 flex-col overflow-x-hidden text-text">
    <StatisticsSectionsHeader
      :groups="STATISTICS_NAV_GROUPS"
      current-group-id="tierList"
      link-tabs
    />
    <div
      class="statistics-tabs-bar flex w-full min-w-0 flex-shrink-0 justify-center border-b border-[#0a323c] px-4 py-3"
    >
      <div ref="tierListTabsNavEl" role="tablist" class="stats-subtabs subnav">
        <button
          type="button"
          role="tab"
          :aria-selected="tierListViewModel === 'table'"
          :class="['subnav-link', tierListViewModel === 'table' ? 'is-active' : '']"
          @click="setTierListMainView('table')"
        >
          {{ t('statisticsPage.tierListViewTable') }}
        </button>
        <button
          type="button"
          role="tab"
          :aria-selected="activeTierListTab === 'chart'"
          :class="['subnav-link', activeTierListTab === 'chart' ? 'is-active' : '']"
          @click="setTierListMainView('chart')"
        >
          {{ t('statisticsPage.tierListViewChart') }}
        </button>
        <button
          type="button"
          role="tab"
          :aria-selected="activeTierListTab === 'meta'"
          :class="['subnav-link', activeTierListTab === 'meta' ? 'is-active' : '']"
          @click="setTierListMainView('meta')"
        >
          {{ t('statisticsPage.tierListViewMeta') }}
        </button>
        <button
          type="button"
          role="tab"
          :aria-selected="tierListViewModel === 'botlaneMatchups'"
          :class="['subnav-link', tierListViewModel === 'botlaneMatchups' ? 'is-active' : '']"
          @click="setTierListMainView('botlaneMatchups')"
        >
          {{ t('statisticsPage.tierListViewBotlaneMatchups') }}
        </button>
        <button
          type="button"
          role="tab"
          :aria-selected="tierListViewModel === 'botlaneDuoRank'"
          :class="['subnav-link', tierListViewModel === 'botlaneDuoRank' ? 'is-active' : '']"
          @click="setTierListMainView('botlaneDuoRank')"
        >
          {{ t('statisticsPage.tierListViewBotlaneDuoRank') }}
        </button>
      </div>
    </div>

    <StatisticsFiltersPanel
      :active-filters-count="activeStatsFiltersCount"
      main-class="min-w-0 flex-1 p-4 max-lg:pb-20 lg:px-3 lg:pb-4 lg:pt-0"
      @reset="resetStatsFilters"
    >
      <div class="statistics-filters-fields flex flex-col gap-3">
        <div v-if="tierListViewModel === 'chart'">
          <div class="mb-1 text-sm font-medium text-text">
            {{ t('statisticsPage.tierListLegend') }}
          </div>
          <div class="flex flex-wrap gap-1">
            <button
              v-for="entry in TIER_DIVERGING_LEGEND"
              :key="'tl-chart-tier-' + entry.key"
              type="button"
              class="rounded p-0.5 transition-colors"
              :class="
                tierListChartTierEnabled(entry.key)
                  ? 'bg-info/20 ring-1 ring-info/60'
                  : 'bg-chrome hover:bg-white/10'
              "
              :title="
                entry.key === 'S+'
                  ? t('statisticsPage.tierS+')
                  : entry.key === 'D'
                    ? t('statisticsPage.tierF')
                    : t('statisticsPage.tier' + entry.key)
              "
              @click="toggleTierListChartTier(entry.key)"
            >
              <span
                class="flex h-3 w-3 min-w-[12px] items-center justify-center rounded-sm text-[13px] font-bold leading-none text-black"
                :style="{ backgroundColor: entry.color }"
              >
                <template v-if="entry.key === 'D'">F</template>
                <template v-else>{{ entry.key }}</template>
              </span>
            </button>
          </div>
        </div>
        <div>
          <label for="stats-filter-version-tl" class="mb-1 block text-sm font-medium text-text">
            {{ t('statisticsPage.overviewFilterByVersion') }}
          </label>
          <select
            id="stats-filter-version-tl"
            v-model="statsVersionFilter"
            class="w-full rounded border border-primary/40 bg-background px-1.5 py-0.5 text-[11px] font-medium text-text"
            @change="onStatsFilterChange"
          >
            <option value="">{{ t('statisticsPage.overviewVersionAll') }}</option>
            <option v-for="v in statsVersionOptions" :key="v.version" :value="v.version">
              {{ v.version }}
            </option>
          </select>
        </div>
        <div>
          <label
            for="stats-filter-progression-version-tl"
            class="mb-1 block text-sm font-medium text-text"
          >
            {{ t('statisticsPage.progressionsReferenceVersion') }}
          </label>
          <select
            id="stats-filter-progression-version-tl"
            v-model="progressionFromVersionModel"
            class="w-full rounded border border-primary/40 bg-background px-1.5 py-0.5 text-[11px] font-medium text-text"
          >
            <option
              v-for="v in progressionSelectableVersions"
              :key="'delta-from-' + v.version"
              :value="v.version"
            >
              {{ v.version }}
            </option>
          </select>
        </div>
        <div>
          <div class="mb-1 text-sm font-medium text-text">
            {{ t('statisticsPage.overviewMatchesByDivision') }}
          </div>
          <div class="flex flex-wrap gap-1">
            <button
              type="button"
              class="stats-division-btn rounded p-0.5 transition-colors"
              :class="
                statsDivisionFilter.length === 0
                  ? 'bg-info/20 ring-1 ring-info/60'
                  : 'bg-chrome hover:bg-white/10'
              "
              :title="t('statisticsPage.allRanks')"
              :aria-pressed="statsDivisionFilter.length === 0"
              @mousedown.prevent
              @click.stop="selectAllDivisions()"
            >
              <img
                loading="lazy"
                decoding="async"
                src="/data/community-dragon/ranked-emblem/Unranked.png"
                :alt="t('statisticsPage.allRanks')"
                class="h-3 w-3 object-contain"
                :class="
                  statsDivisionFilter.length === 0
                    ? 'saturate-110 opacity-100'
                    : 'brightness-125 grayscale'
                "
                width="12"
                height="12"
              />
            </button>
            <button
              v-for="tier in rankTiers"
              :key="tier"
              type="button"
              class="stats-division-btn rounded p-0.5 transition-colors"
              :class="
                statsDivisionFilter.includes(tier)
                  ? 'bg-info/20 ring-1 ring-info/60'
                  : 'bg-chrome hover:bg-white/10'
              "
              :title="formatDivisionLabel(tier)"
              :aria-pressed="statsDivisionFilter.includes(tier)"
              @mousedown.prevent
              @click.stop="toggleDivisionFilter(tier)"
            >
              <img
                v-if="getRankedEmblemUrl(tier)"
                loading="lazy"
                decoding="async"
                :src="getRankedEmblemUrl(tier)!"
                :alt="tier"
                class="h-3 w-3 object-contain"
                :class="
                  statsDivisionFilter.includes(tier)
                    ? 'saturate-110 opacity-100'
                    : 'brightness-125 grayscale'
                "
                width="12"
                height="12"
              />
            </button>
          </div>
        </div>
        <div v-if="tierListViewModel === 'botlaneDuoRank'">
          <div class="mb-1 text-sm font-medium text-text">
            {{ t('statisticsPage.filterRole') }}
          </div>
          <div
            class="flex flex-wrap gap-1"
            role="group"
            :aria-label="t('statisticsPage.filterRole')"
          >
            <button
              type="button"
              class="stats-role-btn rounded p-0.5 transition-colors"
              :class="botlaneDuoRoles.length === 0 ? 'bg-info/20' : 'bg-chrome hover:bg-white/10'"
              :title="t('statisticsPage.allRoles')"
              :aria-pressed="botlaneDuoRoles.length === 0"
              @click="setBotlaneDuoRoles([])"
            >
              <img
                src="/icons/roles/all-role.png"
                :alt="t('statisticsPage.allRoles')"
                class="h-3 w-3 object-contain"
                :class="
                  botlaneDuoRoles.length === 0
                    ? 'saturate-110 opacity-100'
                    : 'brightness-125 grayscale'
                "
                width="12"
                height="12"
              />
            </button>
            <button
              v-for="r in DUO_ROLES"
              :key="r"
              type="button"
              class="stats-role-btn rounded p-0.5 transition-colors"
              :class="botlaneDuoRoles.includes(r) ? 'bg-info/20' : 'bg-chrome hover:bg-white/10'"
              :title="statsRoleLabel(r)"
              :aria-pressed="botlaneDuoRoles.includes(r)"
              @click="setBotlaneDuoRoles(toggleDuoRole(botlaneDuoRoles, r))"
            >
              <img
                loading="lazy"
                decoding="async"
                :src="statsRoleIconPath(r)"
                :alt="statsRoleLabel(r)"
                class="h-3 w-3 object-contain"
                :class="
                  botlaneDuoRoles.includes(r)
                    ? 'saturate-110 opacity-100'
                    : 'brightness-125 grayscale'
                "
                width="12"
                height="12"
              />
            </button>
          </div>
        </div>
        <div
          v-if="tierListViewModel !== 'botlaneMatchups' && tierListViewModel !== 'botlaneDuoRank'"
        >
          <div class="mb-1 text-sm font-medium text-text">
            {{ t('statisticsPage.filterRole') }}
          </div>
          <div class="flex flex-wrap gap-1">
            <button
              type="button"
              class="stats-role-btn rounded p-0.5 transition-colors"
              :class="!statsRoleFilter ? 'bg-info/20' : 'bg-chrome hover:bg-white/10'"
              :title="t('statisticsPage.allRoles')"
              @click="selectAllRoles()"
            >
              <img
                src="/icons/roles/all-role.png"
                :alt="t('statisticsPage.allRoles')"
                class="h-3 w-3 object-contain"
                :class="!statsRoleFilter ? 'saturate-110 opacity-100' : 'brightness-125 grayscale'"
                width="12"
                height="12"
              />
            </button>
            <button
              v-for="r in roles"
              :key="r.value"
              type="button"
              class="stats-role-btn rounded p-0.5 transition-colors"
              :class="statsRoleFilter === r.value ? 'bg-info/20' : 'bg-chrome hover:bg-white/10'"
              :title="r.label"
              @click="toggleRoleFilter(r)"
            >
              <img
                loading="lazy"
                decoding="async"
                :src="r.icon"
                :alt="r.label"
                class="h-3 w-3 object-contain"
                :class="
                  statsRoleFilter === r.value
                    ? 'saturate-110 opacity-100'
                    : 'brightness-125 grayscale'
                "
                width="12"
                height="12"
              />
            </button>
          </div>
        </div>
        <div>
          <label for="otp-filter-tl" class="mb-1 block text-sm font-medium text-text">
            {{ t('statisticsPage.filterOtp') }}
          </label>
          <select
            id="otp-filter-tl"
            v-model="statsOtpFilter"
            class="w-full rounded border border-primary/40 bg-background px-1.5 py-0.5 text-[11px] font-medium text-text"
            @change="onStatsFilterChange"
          >
            <option value="non">{{ t('statisticsPage.filterOtpNo') }}</option>
            <option value="oui">{{ t('statisticsPage.filterOtpYes') }}</option>
            <option value="solo">{{ t('statisticsPage.filterOtpSolo') }}</option>
          </select>
        </div>
        <div>
          <label for="champion-search-tl" class="mb-1 block text-sm font-medium text-text">{{
            t('statisticsPage.searchChampion')
          }}</label>
          <input
            id="champion-search-tl"
            v-model.trim="championSearchQuery"
            type="text"
            :placeholder="t('statisticsPage.searchChampionPlaceholder')"
            class="w-full rounded border border-primary/40 bg-background px-1.5 py-0.5 text-[11px] font-medium text-text placeholder:text-text/50"
          />
        </div>
        <div v-if="tierListViewModel === 'table'">
          <span class="mb-1 block text-sm font-medium text-text">
            {{ t('statisticsPage.tierPresentation') }}
          </span>
          <div class="flex gap-1" role="group" :aria-label="t('statisticsPage.tierPresentation')">
            <button
              v-for="mode in ['grid', 'table'] as const"
              :key="mode"
              type="button"
              :aria-pressed="tierPresentation === mode"
              :class="[
                'flex-1 rounded border px-1.5 py-0.5 text-[11px] font-medium',
                tierPresentation === mode
                  ? 'border-accent bg-accent/20 text-text'
                  : 'border-primary/40 bg-chrome text-text/70 hover:text-text',
              ]"
              @click="tierPresentation = mode"
            >
              {{ t(`statisticsPage.tierPresentation_${mode}`) }}
            </button>
          </div>
        </div>
      </div>
      <template #main>
        <div class="w-full space-y-4">
          <StatisticsTierListTab
            v-show="
              tierListViewModel !== 'botlaneMatchups' && tierListViewModel !== 'botlaneDuoRank'
            "
            :show-view-model-toggle="false"
          />
          <StatisticsBotlaneTierTab v-show="tierListViewModel === 'botlaneMatchups'" mode="vs" />
          <StatisticsBotlaneTierTab v-show="tierListViewModel === 'botlaneDuoRank'" mode="duo" />
        </div>
      </template>
    </StatisticsFiltersPanel>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, watch, onMounted, provide, reactive } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'
import { statsFetch } from '~/utils/statsFetch'
import StatisticsSectionsHeader from '~/components/statistics/StatisticsSectionsHeader.vue'
import { STATISTICS_NAV_GROUPS } from '~/utils/statistics/statisticsNavGroups'
import {
  tierListTabOf,
  tierListTabState,
  tierListViewFromQuery,
  type TierListTab,
} from '~/utils/statistics/tierListTabs'
import StatisticsTierListTab from '~/components/statistics/tabs/StatisticsTierListTab.vue'
import { RANK_TIERS } from '~/utils/rankTiers'
import { getRankedEmblemUrl } from '~/utils/rankedEmblem'
import { useChampionsStore } from '~/stores/ChampionsStore'
import { useVersionStore } from '~/stores/VersionStore'
import { useStatisticsUiStore } from '~/stores/StatisticsUiStore'
import { useGameVersion } from '~/composables/useGameVersion'
import { lolSeasonFromGameVersion } from '~/utils/lolSeason'
import { apiUrl } from '~/utils/apiUrl'
import { useStatisticsTierListPage } from '~/composables/statistics/useStatisticsTierListPage'
import {
  DEFAULT_TIER_PRESENTATION,
  groupRowsByTier,
  isTierPresentation,
  type TierPresentation,
} from '~/utils/statistics/tierListGrid'
import {
  enrichBotlaneRowsWithPatchDeltas,
  type BotlaneTierRowWithPatchDelta,
} from '~/composables/statistics/botlanePatchDeltas'
import { useChampionNames } from '~/composables/useChampionNames'
import { useSiteUrl } from '~/composables/useSiteUrl'
import { absoluteSitePath, pageOgImageUrl } from '~/utils/siteUrl'
import { useOgMetaTags } from '~/composables/useOgMetaTags'
import { championStatsDetailPath } from '~/utils/championStatsRoutes'
import { parseRankTierQuery, rankTierSelectionsEqual } from '~/utils/statisticsRankTierQuery'
import StatisticsBotlaneTierTab from '~/components/statistics/tabs/StatisticsBotlaneTierTab.vue'
import { compareVersionsDesc, normalizeVersionToPrefix } from '~/utils/statistics/statsVersion'
import { progressionReferenceVersion } from '~/utils/statistics/progressionReference'
import { displayedPatch } from '~/utils/statistics/championVersionQuery'
import { riotLanguage } from '~/utils/riotLanguage'
import {
  DUO_ROLES,
  parseDuoRolesQuery,
  toggleDuoRole,
  type DuoRole,
} from '~/utils/statistics/duoTypes'
import { statsRoleIconPath, statsRoleLabel } from '~/utils/statsRoleDisplay'
import StatisticsFiltersPanel from '~/components/statistics/StatisticsFiltersPanel.vue'

definePageMeta({
  layout: 'default',
})

const BOTLANE_STATS_TIMEOUT_MS = 60_000

const { t, locale } = useI18n()
const route = useRoute()
const router = useRouter()
const championsStore = useChampionsStore()
const versionStore = useVersionStore()
const statisticsUiStore = useStatisticsUiStore()
const { version: gameVersion } = useGameVersion()
const tierListTabsNavEl = ref<HTMLElement | null>(null)
useHorizontalScrollContainer(tierListTabsNavEl)

// Started here, awaited at the end of setup (after defineExpose): SSR still renders with the names.
const championNamesRequest = useChampionNames()
const { data: championNames } = championNamesRequest

const tierListSeoPatch = computed(() =>
  displayedPatch(
    queryFirst(route.query.version as string | string[] | null | undefined),
    gameVersion.value
  )
)
const tierListSeoTitle = computed(() =>
  t('statisticsPage.tierListMetaTitle', {
    season: lolSeasonFromGameVersion(tierListSeoPatch.value),
    patch: tierListSeoPatch.value,
  })
)
const tierListSeoDescription = computed(() =>
  t('statisticsPage.tierListMetaDescription', {
    season: lolSeasonFromGameVersion(tierListSeoPatch.value),
    patch: tierListSeoPatch.value,
  })
)
const tierListSiteUrl = useSiteUrl()
const tierListOgImage = computed(() => pageOgImageUrl(tierListSiteUrl, 'tier-list'))
useSeoMeta({
  title: tierListSeoTitle,
  description: tierListSeoDescription,
  ogTitle: tierListSeoTitle,
  ogImage: tierListOgImage,
  twitterImage: tierListOgImage,
  twitterCard: 'summary_large_image',
})
useOgMetaTags({
  title: tierListSeoTitle,
  description: tierListSeoDescription,
  image: tierListOgImage,
  url: computed(() => absoluteSitePath(tierListSiteUrl, '/statistics/tier-list')),
})

const riotLocale = computed(() => riotLanguage(locale.value))

function queryFirst(value: string | string[] | null | undefined): string {
  if (Array.isArray(value)) return value[0] ?? ''
  return value ?? ''
}

const statsKnownVersions = ref<Array<{ version: string; matchCount: number }>>([])
/** Fallback si `statsKnownVersions` est encore vide (même logique que la page stats `/statistics`). */
const tierListOverviewMatchVersions = ref<Array<{ version: string; matchCount: number }>>([])

function setVersionsWithMatches(
  rows: Array<{ version: string; matchCount: number }> | null | undefined
): void {
  if (!rows?.length) return
  const filtered = rows
    .filter(r => r?.version && Number(r.matchCount) > 0)
    .sort((a, b) => compareVersionsDesc(a.version, b.version))
  statsKnownVersions.value = filtered
  tierListOverviewMatchVersions.value = filtered
}

async function loadVersionsWithMatches(): Promise<void> {
  const params = new URLSearchParams()
  for (const t of statsDivisionFilter.value) params.append('rankTier', t)
  const q = params.toString()
  try {
    const data = await statsFetch<{
      versions?: Array<{ version: string; matchCount: number }>
    }>(apiUrl('/api/stats/versions-with-matches' + (q ? `?${q}` : '')))
    if (data?.versions?.length) setVersionsWithMatches(data.versions)
  } catch {
    /* ignore */
  }
}

async function loadOverviewVersionsCatalog() {
  await loadVersionsWithMatches()
}

/** Patches avec matchs en base uniquement (`match_outcome_stats`). */
const statsVersionOptions = computed(() => {
  const fromKnown = statsKnownVersions.value.filter(v => Number(v.matchCount) > 0)
  if (fromKnown.length > 0) return fromKnown
  return [...tierListOverviewMatchVersions.value]
    .filter(v => Number(v.matchCount) > 0)
    .sort((a, b) => compareVersionsDesc(a.version, b.version))
})

const statsVersionFilter = ref('')
const statsDivisionFilter = ref<string[]>([])
const statsRoleFilter = ref('')
const statsOtpFilter = ref<'oui' | 'non' | 'solo'>('non')
/** Présentation de la vue tableau : grille compacte par tier ou tableau détaillé. */
const tierPresentation = ref<TierPresentation>(DEFAULT_TIER_PRESENTATION)
const championSearchQuery = ref('')
const championsPageSize = ref(20)
const progressionFromVersionOverride = ref('')
const isApplyingQueryState = ref(false)
const isSyncingQueryState = ref(false)

const activeStatsFiltersCount = computed(() => {
  let count = 0
  if (statsVersionFilter.value) count++
  if (statsDivisionFilter.value.length > 0) count++
  if (statsRoleFilter.value) count++
  if (statsOtpFilter.value !== 'non') count++
  if (progressionFromVersionOverride.value) count++
  if (championSearchQuery.value.trim()) count++
  return count
})

function syncProgressionDeltaToVersionBeforeFilter(): boolean {
  const filter = statsVersionFilter.value.trim()
  const before = progressionFromVersionOverride.value
  const prev = filter ? (progressionReferenceVersion(statsVersionOptions.value, filter) ?? '') : ''
  if (before === prev) return false
  progressionFromVersionOverride.value = prev
  return true
}

const progressionFromVersion = computed(() => {
  if (progressionFromVersionOverride.value) return progressionFromVersionOverride.value
  return (
    progressionReferenceVersion(statsVersionOptions.value, statsVersionFilter.value) ??
    normalizeVersionToPrefix(versionStore.currentVersion)
  )
})

const progressionSelectableVersions = computed(() => {
  const versions = statsVersionOptions.value.filter(v => Number(v.matchCount) > 0)
  if (!statsVersionFilter.value) return versions
  const filtered = versions.filter(v => v.version !== statsVersionFilter.value)
  return filtered.length > 0 ? filtered : versions
})

const progressionFromVersionModel = computed({
  get: () => progressionFromVersion.value ?? '',
  set: (value: string) => {
    progressionFromVersionOverride.value = value || ''
  },
})

if (import.meta.client) {
  watch(statsVersionFilter, () => {
    syncProgressionDeltaToVersionBeforeFilter()
  })
  watch(
    () => statsVersionOptions.value.map(v => v.version).join('\n'),
    () => {
      if (!statsVersionFilter.value) return
      if (progressionFromVersionOverride.value !== '') return
      syncProgressionDeltaToVersionBeforeFilter()
    }
  )
}

function applyDefaultVersionFiltersFromKnownVersions(): boolean {
  const versions = statsVersionOptions.value
  if (!versions.length) return false
  let changed = false
  if (!statsVersionFilter.value) {
    const withData = versions.find(v => Number(v.matchCount ?? 0) > 0)
    statsVersionFilter.value = withData?.version ?? versions[0]?.version ?? ''
    changed = true
  }
  const progChanged = syncProgressionDeltaToVersionBeforeFilter()
  return changed || progChanged
}

const rankTiers = [...RANK_TIERS]
const roles = [
  { value: 'TOP', label: 'Top', icon: '/icons/roles/top.png' },
  { value: 'JUNGLE', label: 'Jungle', icon: '/icons/roles/jungle.png' },
  { value: 'MIDDLE', label: 'Mid', icon: '/icons/roles/mid.png' },
  { value: 'BOTTOM', label: 'ADC', icon: '/icons/roles/bot.png' },
  { value: 'SUPPORT', label: 'Support', icon: '/icons/roles/support.png' },
] as const

function formatDivisionLabel(tier: string): string {
  return tier.charAt(0).toUpperCase() + tier.slice(1).toLowerCase()
}

function toggleRoleFilter(r: (typeof roles)[number]) {
  statsRoleFilter.value = statsRoleFilter.value === r.value ? '' : r.value
  onStatsFilterChange()
}

function selectAllRoles() {
  statsRoleFilter.value = ''
  onStatsFilterChange()
}

const COHORT_DIVISION_DEBOUNCE_MS = 280
let cohortDivisionEffectTimer: ReturnType<typeof setTimeout> | null = null

function scheduleDivisionCohortEffects() {
  if (!import.meta.client) return
  if (cohortDivisionEffectTimer) clearTimeout(cohortDivisionEffectTimer)
  cohortDivisionEffectTimer = setTimeout(() => {
    cohortDivisionEffectTimer = null
    onStatsFilterChange()
    if (!isApplyingQueryState.value && !isSyncingQueryState.value) {
      syncTierListStateToQuery()
    }
  }, COHORT_DIVISION_DEBOUNCE_MS)
}

function toggleDivisionFilter(tier: string) {
  const arr = statsDivisionFilter.value
  const idx = arr.indexOf(tier)
  if (idx >= 0) {
    statsDivisionFilter.value = arr.filter((_, i) => i !== idx)
  } else {
    statsDivisionFilter.value = [...arr, tier]
  }
}

function selectAllDivisions() {
  if (statsDivisionFilter.value.length === 0) return
  statsDivisionFilter.value = []
}

const tierList = useStatisticsTierListPage({
  statsVersionFilter,
  statsDivisionFilter,
  statsRoleFilter,
  statsOtpFilter,
  championSearchQuery,
  championsPageSize,
  progressionFromVersion,
  gameVersion,
  statsFetch,
  championNames,
})

const {
  tierListViewModel,
  setTierListViewModel,
  TIER_DIVERGING_LEGEND,
  toggleTierListChartTier,
  tierListChartTierEnabled,
  championName,
} = tierList

const tierListSiteUrlForJsonLd = useSiteUrl()
useJsonLdHead(
  'tier-list',
  computed(() => {
    const rows = tierList.tierListData.value?.rows ?? []
    if (rows.length === 0) return null
    return itemListJsonLd(tierListSiteUrlForJsonLd, {
      name: t('statisticsPage.tabTierList'),
      description: t('statisticsPage.metaDescription'),
      path: '/statistics/tier-list',
      items: rows.slice(0, 30).map((row, index) => ({
        name: championName(row.championId) ?? `Champion ${row.championId}`,
        url: championStatsDetailPath(row.championId, p => p, championsStore.champions),
        position: index + 1,
      })),
    })
  })
)

type BotlaneTierPayload = {
  version: string | null
  rankTier: string | string[] | null
  rows: BotlaneTierRowWithPatchDelta[]
} | null

const botlanePatchDeltaRefLabel = computed(() => {
  const ref = normalizeVersionToPrefix(progressionFromVersion.value)
  const main = normalizeVersionToPrefix(statsVersionFilter.value)
  if (!ref || !main || ref === main) return null
  return ref
})

function fetchBotlanePayload(
  version: string,
  endpoint: '/api/stats/botlane-vs-botlane' | '/api/stats/botlane-duo-tierlist'
): Promise<BotlaneTierPayload> {
  const params = new URLSearchParams()
  params.set('version', version)
  for (const t of statsDivisionFilter.value) params.append('rankTier', t)
  params.set('otp', statsOtpFilter.value)
  if (endpoint === '/api/stats/botlane-duo-tierlist' && botlaneDuoRoles.value.length > 0) {
    params.set('roles', botlaneDuoRoles.value.join(','))
  }
  const q = params.toString() ? `?${params.toString()}` : ''
  const fetchOpts = {
    timeout: BOTLANE_STATS_TIMEOUT_MS,
    cache: 'no-store' as const,
    headers: { 'cache-control': 'no-cache' },
  }
  return statsFetch<BotlaneTierPayload>(apiUrl(endpoint + q), fetchOpts)
}

function isBotlaneTierListView(vm: string): boolean {
  return vm === 'botlaneMatchups' || vm === 'botlaneDuoRank'
}

const botlaneVsData = ref<BotlaneTierPayload>(null)
/** Rôles du classement duo (`?duoRoles=`) : aucun = tous les duos, 1 = duos avec ce rôle, 2 = cette paire. */
const botlaneDuoRoles = ref<DuoRole[]>([])

function setBotlaneDuoRoles(next: DuoRole[]): void {
  if (next.join() === botlaneDuoRoles.value.join()) return
  botlaneDuoRoles.value = next
  syncTierListStateToQuery()
  loadActiveBotlanePanel().catch(() => undefined)
}
const botlaneRankingData = ref<BotlaneTierPayload>(null)
const botlaneVsPending = ref(false)
const botlaneRankingPending = ref(false)
const botlaneVsError = ref(false)
const botlaneRankingError = ref(false)

async function loadActiveBotlanePanel(): Promise<void> {
  const vm = tierListViewModel.value
  if (!isBotlaneTierListView(vm)) return

  const version = statsVersionFilter.value.trim()
  if (!version) {
    botlaneVsData.value = null
    botlaneRankingData.value = null
    botlaneVsPending.value = false
    botlaneRankingPending.value = false
    botlaneVsError.value = false
    botlaneRankingError.value = false
    return
  }

  const refPatch = botlanePatchDeltaRefLabel.value
  const mode = vm === 'botlaneMatchups' ? 'vs' : 'duo'
  const endpoint =
    vm === 'botlaneMatchups' ? '/api/stats/botlane-vs-botlane' : '/api/stats/botlane-duo-tierlist'

  if (vm === 'botlaneMatchups') {
    botlaneRankingPending.value = false
    botlaneVsPending.value = true
    botlaneVsError.value = false
    try {
      const data = await fetchBotlanePayload(version, endpoint)
      let rows: BotlaneTierRowWithPatchDelta[] = data?.rows ?? []
      if (refPatch && rows.length > 0) {
        try {
          const refData = await fetchBotlanePayload(refPatch, endpoint)
          if (refData?.rows?.length) {
            rows = enrichBotlaneRowsWithPatchDeltas(rows, refData.rows, mode)
          }
        } catch {
          /* patch de référence optionnel */
        }
      }
      botlaneVsData.value = data ? { ...data, rows } : null
      botlaneVsError.value = false
    } catch {
      botlaneVsData.value = null
      botlaneVsError.value = true
    } finally {
      botlaneVsPending.value = false
    }
  } else {
    botlaneVsPending.value = false
    botlaneRankingPending.value = true
    botlaneRankingError.value = false
    try {
      const data = await fetchBotlanePayload(version, endpoint)
      let rows: BotlaneTierRowWithPatchDelta[] = data?.rows ?? []
      if (refPatch && rows.length > 0) {
        try {
          const refData = await fetchBotlanePayload(refPatch, endpoint)
          if (refData?.rows?.length) {
            rows = enrichBotlaneRowsWithPatchDeltas(rows, refData.rows, mode)
          }
        } catch {
          /* patch de référence optionnel */
        }
      }
      botlaneRankingData.value = data ? { ...data, rows } : null
      botlaneRankingError.value = false
    } catch {
      botlaneRankingData.value = null
      botlaneRankingError.value = true
    } finally {
      botlaneRankingPending.value = false
    }
  }
}

const activeTierListTab = computed(() =>
  tierListTabOf(tierList.tierListViewModel.value, tierList.tierListChartType.value)
)

function setTierListMainView(tab: TierListTab) {
  const { view, chartType } = tierListTabState(tab)
  if (chartType) tierList.tierListChartType.value = chartType
  setTierListViewModel(view)
  if (isBotlaneTierListView(view)) {
    loadActiveBotlanePanel().catch(() => undefined)
  }
}

function onStatsFilterChange() {
  if (!isBotlaneTierListView(tierListViewModel.value)) {
    tierList.loadTierList().catch(() => undefined)
  } else {
    loadActiveBotlanePanel().catch(() => undefined)
  }
  if (statsVersionOptions.value.length <= 1) {
    loadOverviewVersionsCatalog().catch(() => undefined)
  }
}

function resetStatsFilters() {
  if (cohortDivisionEffectTimer) {
    clearTimeout(cohortDivisionEffectTimer)
    cohortDivisionEffectTimer = null
  }
  statsVersionFilter.value = ''
  statsDivisionFilter.value = []
  statsRoleFilter.value = ''
  statsOtpFilter.value = 'non'
  progressionFromVersionOverride.value = ''
  championSearchQuery.value = ''
  onStatsFilterChange()
}

function applyTierListStateFromQuery(): void {
  if (isSyncingQueryState.value) return
  const versionRaw = queryFirst(route.query.version as string | string[] | null | undefined)
  const roleRaw = queryFirst(route.query.role as string | string[] | null | undefined).toUpperCase()
  const otpRaw = queryFirst(route.query.otp as string | string[] | null | undefined)
  const divisionsRaw = parseRankTierQuery(
    route.query.rankTier as string | string[] | null | undefined
  )
  const sortRaw = queryFirst(route.query.sort as string | string[] | null | undefined)
  const viewRaw = queryFirst(route.query.view as string | string[] | null | undefined).toLowerCase()
  const displayRaw = queryFirst(route.query.display as string | string[] | null | undefined)

  isApplyingQueryState.value = true
  botlaneDuoRoles.value = parseDuoRolesQuery(route.query)
  statsVersionFilter.value = versionRaw
  statsRoleFilter.value = roleRaw
  if (!rankTierSelectionsEqual(statsDivisionFilter.value, divisionsRaw)) {
    statsDivisionFilter.value = divisionsRaw
  }
  statsOtpFilter.value = otpRaw === 'oui' || otpRaw === 'solo' || otpRaw === 'non' ? otpRaw : 'non'
  tierPresentation.value = isTierPresentation(displayRaw) ? displayRaw : DEFAULT_TIER_PRESENTATION
  if (sortRaw === 'winrate' || sortRaw === 'pickrate') {
    tierList.tierListSortColumn.value = sortRaw
    tierList.tierListSortDir.value = 'desc'
    tierList.tierListViewModel.value = 'table'
  } else if (viewRaw === 'botlane-matchups') {
    tierList.tierListViewModel.value = 'botlaneMatchups'
  } else if (viewRaw === 'botlane-duos' || viewRaw === 'botlane-ranking') {
    tierList.tierListViewModel.value = 'botlaneDuoRank'
  } else if (viewRaw === 'botlane') {
    tierList.tierListViewModel.value = 'botlaneDuoRank'
  } else if (tierListViewFromQuery(viewRaw)) {
    const { view, chartType } = tierListTabState(tierListViewFromQuery(viewRaw)!)
    tierList.tierListViewModel.value = view
    if (chartType) tierList.tierListChartType.value = chartType
  } else if (viewRaw === 'table') {
    tierList.tierListViewModel.value = 'table'
  }
  isApplyingQueryState.value = false
  if (import.meta.client) {
    syncProgressionDeltaToVersionBeforeFilter()
  }
}

function syncTierListStateToQuery(): void {
  if (!import.meta.client) return
  if (isApplyingQueryState.value) return
  const nextQuery = { ...route.query } as Record<string, string | string[]>

  if (statsVersionFilter.value) nextQuery.version = statsVersionFilter.value
  else delete nextQuery.version

  if (statsRoleFilter.value) nextQuery.role = statsRoleFilter.value
  else delete nextQuery.role

  if (statsOtpFilter.value !== 'non') nextQuery.otp = statsOtpFilter.value
  else delete nextQuery.otp

  if (tierPresentation.value !== DEFAULT_TIER_PRESENTATION) {
    nextQuery.display = tierPresentation.value
  } else delete nextQuery.display

  if (statsDivisionFilter.value.length > 0) nextQuery.rankTier = [...statsDivisionFilter.value]
  else delete nextQuery.rankTier

  const sortCol = tierList.tierListSortColumn.value
  if (sortCol === 'winrate' || sortCol === 'pickrate') nextQuery.sort = sortCol
  else delete nextQuery.sort

  if (tierList.tierListViewModel.value === 'chart') {
    nextQuery.view = tierList.tierListChartType.value === 'bubble' ? 'meta' : 'chart'
    delete nextQuery.botlaneMode
  } else if (tierList.tierListViewModel.value === 'botlaneMatchups') {
    nextQuery.view = 'botlane-matchups'
    delete nextQuery.botlaneMode
  } else if (tierList.tierListViewModel.value === 'botlaneDuoRank') {
    nextQuery.view = 'botlane-duos'
    delete nextQuery.botlaneMode
    delete nextQuery.duoType
    if (botlaneDuoRoles.value.length > 0) nextQuery.duoRoles = botlaneDuoRoles.value.join(',')
    else delete nextQuery.duoRoles
  } else {
    delete nextQuery.view
    delete nextQuery.botlaneMode
  }
  if (tierList.tierListViewModel.value !== 'botlaneDuoRank') {
    delete nextQuery.duoType
    delete nextQuery.duoRoles
  }

  isSyncingQueryState.value = true
  router.replace({ path: route.path, query: nextQuery }).finally(() => {
    isSyncingQueryState.value = false
  })
}

watch(
  () => route.query,
  () => {
    if (!import.meta.client) return
    if (isSyncingQueryState.value) return
    applyTierListStateFromQuery()
    // Même instance de page : changement de query sans clic → recharger l’API botlane active.
    if (isBotlaneTierListView(tierListViewModel.value)) {
      loadActiveBotlanePanel().catch(() => undefined)
    }
  }
)

/** Hydrate filtres / vue depuis l’URL avant les effets async (évite une sync query qui enlève `version` avant le premier fetch botlane). */
if (import.meta.client) {
  applyTierListStateFromQuery()
}

watch(
  [
    statsVersionFilter,
    statsRoleFilter,
    statsOtpFilter,
    tierPresentation,
    progressionFromVersion,
    () => tierList.tierListSortColumn.value,
    () => tierList.tierListSortDir.value,
    () => tierList.tierListViewModel.value,
    () => tierList.tierListChartType.value,
  ],
  () => {
    syncTierListStateToQuery()
  }
)

watch(
  statsDivisionFilter,
  () => {
    if (isApplyingQueryState.value) return
    scheduleDivisionCohortEffects()
  },
  { deep: true }
)

watch([progressionFromVersion, statsVersionFilter, statsRoleFilter, statsOtpFilter], () => {
  if (isBotlaneTierListView(tierListViewModel.value)) {
    loadActiveBotlanePanel().catch(() => undefined)
  }
})

watch(
  () => tierListViewModel.value,
  (v, prev) => {
    if (isBotlaneTierListView(prev) && !isBotlaneTierListView(v)) {
      tierList.loadTierList().catch(() => undefined)
    }
  }
)

async function bootstrapTierListPage(): Promise<number> {
  if (!isBotlaneTierListView(tierListViewModel.value)) {
    tierList.tierListPending.value = true
  }
  if (import.meta.server) {
    applyTierListStateFromQuery()
  }
  const championsPromise = championsStore.loadChampions(riotLocale.value)
  if (!versionStore.currentVersion) {
    await versionStore.loadCurrentVersion()
  }
  await loadVersionsWithMatches()
  applyDefaultVersionFiltersFromKnownVersions()
  if (isBotlaneTierListView(tierListViewModel.value)) {
    await Promise.all([loadActiveBotlanePanel(), championsPromise])
  } else {
    await Promise.all([tierList.loadTierList(), championsPromise])
  }
  return tierList.tierListData.value?.rows?.length ?? 0
}

/** Filtres API uniquement — pas la vue ni l’URL complète (évite de réappliquer ?view=chart après un clic onglet). */
const tierListBootstrapKey = computed(() =>
  [
    riotLocale.value,
    statsVersionFilter.value,
    statsDivisionFilter.value.join(','),
    statsRoleFilter.value,
    statsOtpFilter.value,
    progressionFromVersion.value,
  ].join('|')
)

useAsyncData(() => `tier-list-bootstrap-${tierListBootstrapKey.value}`, bootstrapTierListPage, {
  watch: [tierListBootstrapKey],
  lazy: true,
})

onMounted(() => {
  if (import.meta.client) statisticsUiStore.init()
})

// Contexte des onglets (inject 'statisticsPageCtx') : champs explicites ; `reactive` déréférence
// les refs à la lecture et écrit dans `.value` à l'affectation (v-model des onglets).
const statisticsPageCtx = reactive({
  PAGE_SIZE_OPTIONS: tierList.PAGE_SIZE_OPTIONS,
  botlaneDuoRoles,
  botlanePatchDeltaRefLabel,
  botlaneRankingData,
  botlaneRankingError,
  botlaneRankingPending,
  botlaneVsData,
  botlaneVsError,
  botlaneVsPending,
  championByKey: tierList.championByKey,
  championName: tierList.championName,
  championSearchQuery,
  cycleTierListSort: tierList.cycleTierListSort,
  effectiveTierListPatch: tierList.effectiveTierListPatch,
  formatMatchupScore: tierList.formatMatchupScore,
  formatTierListPatchDeltaGames: tierList.formatTierListPatchDeltaGames,
  formatTierListPatchDeltaPp: tierList.formatTierListPatchDeltaPp,
  formatTierListPatchDeltaRank: tierList.formatTierListPatchDeltaRank,
  gameVersion: tierList.gameVersion,
  getChampionImageUrl: tierList.getChampionImageUrl,
  hasTierListHighElo: tierList.hasTierListHighElo,
  mainRoleIconSrc: tierList.mainRoleIconSrc,
  mainRoleLabel: tierList.mainRoleLabel,
  onTierListChartBarEnter: tierList.onTierListChartBarEnter,
  onTierListChartBarLeave: tierList.onTierListChartBarLeave,
  onTierListChartBarMove: tierList.onTierListChartBarMove,
  paginatedTierList: tierList.paginatedTierList,
  scaleMatchupScore: tierList.scaleMatchupScore,
  setBotlaneDuoRoles,
  setTierListSort: tierList.setTierListSort,
  setTierListViewModel: tierList.setTierListViewModel,
  t,
  tierListChartBarColor: tierList.tierListChartBarColor,
  tierListChartBarHeightPct: tierList.tierListChartBarHeightPct,
  tierListChartChampionImage: tierList.tierListChartChampionImage,
  tierListChartFilterSummary: tierList.tierListChartFilterSummary,
  tierListChartHeading: tierList.tierListChartHeading,
  tierListChartHorizontalBarStyle: tierList.tierListChartHorizontalBarStyle,
  tierListChartReferenceRows: tierList.tierListChartReferenceRows,
  tierListChartScoreBottomPct: tierList.tierListChartScoreBottomPct,
  tierListChartTooltip: tierList.tierListChartTooltip,
  tierListChartTooltipRow: tierList.tierListChartTooltipRow,
  tierListChartType: tierList.tierListChartType,
  tierListChartVisibleRows: tierList.tierListChartVisibleRows,
  tierListChartYBandSegments: tierList.tierListChartYBandSegments,
  tierListChartYScale: tierList.tierListChartYScale,
  tierListChartYTickBottomPct: tierList.tierListChartYTickBottomPct,
  tierListChartYTickLabelStyle: tierList.tierListChartYTickLabelStyle,
  tierListChartZeroBottomPct: tierList.tierListChartZeroBottomPct,
  tierListDisplayRankByChampionId: tierList.tierListDisplayRankByChampionId,
  tierListError: tierList.tierListError,
  tierListPage: tierList.tierListPage,
  tierListPageSizeModel: tierList.tierListPageSizeModel,
  tierListPatchDeltaClass: tierList.tierListPatchDeltaClass,
  tierListPatchDeltaGamesClass: tierList.tierListPatchDeltaGamesClass,
  tierListPatchDeltaRankClass: tierList.tierListPatchDeltaRankClass,
  tierListPatchDeltaRefLabel: tierList.tierListPatchDeltaRefLabel,
  tierListPatchHighEloRankDelta: tierList.tierListPatchHighEloRankDelta,
  tierListPatchRankDelta: tierList.tierListPatchRankDelta,
  tierPresentation,
  tierGridGroups: computed(() => groupRowsByTier(tierList.sortedTierListRows.value)),
  tierListPending: tierList.tierListPending,
  tierListSortColumn: tierList.tierListSortColumn,
  tierListSortDir: tierList.tierListSortDir,
  tierListSortIcon: tierList.tierListSortIcon,
  tierListViewModel: tierList.tierListViewModel,
  tierListWinrateClass: tierList.tierListWinrateClass,
  totalTierListCount: tierList.totalTierListCount,
  totalTierListPages: tierList.totalTierListPages,
})
provide('statisticsPageCtx', statisticsPageCtx)
defineExpose({ statisticsPageCtx })

await championNamesRequest
</script>

<style>
/* width/overflow scroll rules in app.vue */
.statistics-tabs-scroll-wrap::before,
.statistics-tabs-scroll-wrap::after {
  content: '';
  position: absolute;
  top: 0;
  bottom: 8px;
  width: 28px;
  z-index: 2;
  pointer-events: none;
}
.statistics-tabs-scroll-wrap::before {
  left: 0;
  background: linear-gradient(to right, rgb(8 16 31 / 0.95), transparent);
}
.statistics-tabs-scroll-wrap::after {
  right: 0;
  background: linear-gradient(to left, rgb(8 16 31 / 0.95), transparent);
}
@media (max-width: 767px) {
  .statistics .statistics-tab-btn {
    font-size: 13px;
    padding-left: 12px;
    padding-right: 12px;
  }
}
@media (max-width: 1023px) {
  .statistics-filters-panel .flex.min-h-0.flex-1 {
    overflow-y: auto;
  }
}

.statistics .statistics-champion-detail-link {
  touch-action: manipulation;
  -webkit-tap-highlight-color: rgb(var(--rgb-accent) / 0.2);
  cursor: pointer;
  text-decoration: none;
  color: inherit;
  position: relative;
  z-index: 2;
}
.statistics .statistics-champion-stats-mobile-identity .statistics-champion-detail-link {
  min-height: 2.75rem;
  min-width: 2.75rem;
}
.statistics .statistics-champion-detail-link :is(img, .champion-portrait, .champion-portrait *) {
  pointer-events: none;
}
</style>
