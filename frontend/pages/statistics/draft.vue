<template>
  <div class="statistics flex min-h-screen min-w-0 flex-col overflow-x-hidden text-text">
    <header class="stats-head">
      <div class="stats-head-inner">
        <div class="stats-head-top">
          <div class="flex min-w-0 flex-col gap-1">
            <span class="stats-eyebrow">{{ t('statisticsPage.draftEyebrow') }}</span>
            <h1 class="stats-h1">{{ t('statisticsPage.navDraft') }}</h1>
          </div>
        </div>
        <nav :aria-label="t('statisticsPage.navAria')" class="stats-nav">
          <NuxtLink
            v-for="group in STATISTICS_NAV_GROUPS"
            :key="group.id"
            :to="localePath(group.route ?? `/statistics?tab=${group.tabs[0]}`)"
            :aria-current="group.id === 'draft' ? 'page' : undefined"
            :class="['stats-nav-link', group.id === 'draft' ? 'is-active' : '']"
          >
            {{ t(group.labelKey) }}
          </NuxtLink>
        </nav>
      </div>
    </header>

    <main class="stats-body flex flex-col gap-4">
      <!-- Filtres : patchs et divisions (multi), région et OTP (partagés avec les stats) -->
      <section class="statistics-panel-surface grid gap-3 rounded p-3 md:grid-cols-2">
        <div>
          <div class="mb-1 text-sm font-medium text-text">
            {{ t('statisticsPage.draftPatches') }}
          </div>
          <div class="flex flex-wrap gap-1">
            <button
              v-for="v in versions.slice(0, 12)"
              :key="v"
              type="button"
              class="draft-chip"
              :class="patches.includes(v) ? CHIP_ON : CHIP_OFF"
              :aria-pressed="patches.includes(v)"
              @click="togglePatch(v)"
            >
              {{ v }}
            </button>
          </div>
        </div>
        <div>
          <div class="mb-1 text-sm font-medium text-text">{{ t('statisticsPage.draftRank') }}</div>
          <div class="flex flex-wrap gap-1">
            <button
              type="button"
              class="draft-chip"
              :class="ranks.length === 0 ? CHIP_ON : CHIP_OFF"
              :aria-pressed="ranks.length === 0"
              @click="ranks = []"
            >
              {{ t('statisticsPage.draftRankAll') }}
            </button>
            <button
              v-for="tier in RANK_TIERS"
              :key="tier"
              type="button"
              class="draft-chip"
              :class="ranks.includes(tier) ? CHIP_ON : CHIP_OFF"
              :aria-pressed="ranks.includes(tier)"
              @click="ranks = toggleDraftValue(ranks, tier)"
            >
              {{ tier }}
            </button>
          </div>
        </div>
        <StatisticsRegionFilter />
        <StatisticsOtpPlayersFilter />
      </section>

      <p v-if="error" class="statistics-panel-surface rounded p-4 text-error">
        {{ t('statisticsPage.draftError') }}
      </p>
      <p v-else-if="pending && !index" class="statistics-panel-surface rounded p-4 text-text/70">
        {{ t('statisticsPage.draftLoading') }}
      </p>
      <template v-else-if="index">
        <p
          v-if="index.payload.enemies.length === 0"
          class="statistics-panel-surface rounded p-3 text-sm text-text/70"
        >
          {{ t('statisticsPage.draftNoMatchups') }}
        </p>

        <!-- Probabilité de victoire -->
        <section
          class="statistics-panel-surface flex flex-col gap-2 rounded p-4"
          aria-live="polite"
        >
          <div class="flex items-baseline justify-between gap-2">
            <span class="draft-team-label draft-ally">{{ t('statisticsPage.draftAlly') }}</span>
            <span class="text-xs text-text/60">
              {{ t('statisticsPage.draftGames', { n: index.payload.totalGames.toLocaleString() }) }}
            </span>
            <span class="draft-team-label draft-enemy">{{ t('statisticsPage.draftEnemy') }}</span>
          </div>
          <div
            class="draft-bar"
            role="img"
            :aria-label="formatDraftPercent(evaluation.winProbability)"
          >
            <div class="draft-bar-ally" :style="{ width: `${evaluation.winProbability * 100}%` }">
              {{ formatDraftPercent(evaluation.winProbability) }}
            </div>
            <div class="draft-bar-enemy">
              {{ formatDraftPercent(1 - evaluation.winProbability) }}
            </div>
          </div>
          <div class="flex justify-end gap-2">
            <button type="button" class="draft-btn" @click="copyLink">
              {{ copied ? t('statisticsPage.draftCopied') : t('statisticsPage.draftShare') }}
            </button>
            <button type="button" class="draft-btn" @click="resetDraft">
              {{ t('statisticsPage.draftReset') }}
            </button>
          </div>
        </section>

        <div class="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_minmax(0,1fr)]">
          <!-- Équipes -->
          <section
            v-for="team in TEAMS"
            :key="team"
            :class="[
              'statistics-panel-surface flex flex-col gap-2 rounded p-3',
              team === 'enemy' ? 'lg:order-3' : '',
            ]"
          >
            <h2 :class="['draft-team-label', team === 'ally' ? 'draft-ally' : 'draft-enemy']">
              {{ team === 'ally' ? t('statisticsPage.draftAlly') : t('statisticsPage.draftEnemy') }}
            </h2>
            <div
              v-for="(champId, role) in draft[team]"
              :key="role"
              :class="['draft-slot', isSelected(team, role) ? 'is-selected' : '']"
            >
              <button
                type="button"
                class="flex min-w-0 flex-1 items-center gap-2 text-left"
                :aria-pressed="isSelected(team, role)"
                @click="selectSlot(team, role)"
              >
                <img
                  :src="statsRoleIconPath(roles[role])"
                  :alt="statsRoleLabel(roles[role])"
                  class="h-5 w-5 opacity-80"
                />
                <ChampionPortrait
                  v-if="champId != null"
                  :src="championImage(champId)"
                  :champion-id="champId"
                  :champion-name="championName(champId)"
                  :size="36"
                  rounded="sm"
                />
                <span v-else class="draft-slot-empty">+</span>
                <span class="min-w-0 flex-1 truncate text-sm">
                  {{ champId != null ? championName(champId) : t('statisticsPage.draftPick') }}
                </span>
                <span v-if="champId != null" class="text-xs text-text/60">
                  {{ formatDraftPercent(championWinrate(index, champId, role)) }}
                </span>
              </button>
              <button
                v-if="champId != null"
                type="button"
                class="draft-clear"
                :aria-label="t('statisticsPage.draftClear')"
                @click="setPick(team, role, null)"
              >
                ×
              </button>
            </div>
          </section>

          <!-- Sélecteur -->
          <section
            class="statistics-panel-surface flex min-h-[24rem] flex-col gap-3 rounded p-3 lg:order-2"
          >
            <div class="flex items-center gap-2">
              <img :src="statsRoleIconPath(roles[selected.role])" alt="" class="h-5 w-5" />
              <h2 class="text-sm font-semibold text-[var(--color-gold-100)]">
                {{
                  t('statisticsPage.draftSuggestFor', {
                    team:
                      selected.team === 'ally'
                        ? t('statisticsPage.draftAlly')
                        : t('statisticsPage.draftEnemy'),
                    role: statsRoleLabel(roles[selected.role]),
                  })
                }}
              </h2>
            </div>
            <input
              v-model="search"
              type="search"
              class="draft-search"
              :placeholder="t('statisticsPage.draftSearch')"
            />
            <ul class="flex max-h-[28rem] flex-col gap-1 overflow-y-auto">
              <li v-for="s in pickerRows" :key="s.championId">
                <button
                  type="button"
                  class="draft-row"
                  @click="setPick(selected.team, selected.role, s.championId)"
                >
                  <ChampionPortrait
                    :src="championImage(s.championId)"
                    :champion-id="s.championId"
                    :champion-name="championName(s.championId)"
                    :size="32"
                    rounded="sm"
                  />
                  <span class="min-w-0 flex-1 truncate text-sm">{{
                    championName(s.championId)
                  }}</span>
                  <span :class="['draft-delta', `is-${draftDeltaTone(s.delta)}`]">{{
                    formatDraftDelta(s.delta)
                  }}</span>
                  <span class="w-14 text-right text-xs text-text/70">{{
                    formatDraftPercent(s.winProbability)
                  }}</span>
                  <span class="hidden w-16 text-right text-xs text-text/50 sm:inline">{{
                    s.games.toLocaleString()
                  }}</span>
                </button>
              </li>
              <li v-if="pickerRows.length === 0" class="p-2 text-sm text-text/60">
                {{ t('statisticsPage.draftNoSuggestion') }}
              </li>
            </ul>
          </section>
        </div>

        <!-- Winrates croisés -->
        <section v-if="hasCross" class="statistics-panel-surface flex flex-col gap-3 rounded p-3">
          <h2 class="text-sm font-semibold text-[var(--color-gold-100)]">
            {{ t('statisticsPage.draftCross') }}
          </h2>
          <div v-if="allyPicks.length && enemyPicks.length" class="overflow-x-auto">
            <table class="draft-cross">
              <caption class="sr-only">
                {{
                  t('statisticsPage.draftCrossMatchups')
                }}
              </caption>
              <thead>
                <tr>
                  <th scope="col" class="text-left text-xs text-text/60">
                    {{ t('statisticsPage.draftCrossMatchups') }}
                  </th>
                  <th v-for="e in enemyPicks" :key="e.role" scope="col">
                    <ChampionPortrait
                      :src="championImage(e.championId)"
                      :champion-id="e.championId"
                      :champion-name="championName(e.championId)"
                      :size="28"
                      rounded="sm"
                    />
                  </th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="a in allyPicks" :key="a.role">
                  <th scope="row">
                    <div class="flex items-center gap-2">
                      <ChampionPortrait
                        :src="championImage(a.championId)"
                        :champion-id="a.championId"
                        :champion-name="championName(a.championId)"
                        :size="28"
                        rounded="sm"
                      />
                      <span class="hidden truncate text-xs sm:inline">{{
                        championName(a.championId)
                      }}</span>
                    </div>
                  </th>
                  <td
                    v-for="e in enemyPicks"
                    :key="e.role"
                    :class="[
                      'draft-cross-cell',
                      `is-${cellTone(cross.matchups[a.role]?.[e.role])}`,
                    ]"
                    :title="`${championName(a.championId)} vs ${championName(e.championId)}`"
                  >
                    <template v-if="cross.matchups[a.role]?.[e.role]?.winrate != null">
                      <span class="block font-semibold">{{
                        formatDraftPercent(cross.matchups[a.role]![e.role]!.winrate!)
                      }}</span>
                      <span class="block text-[0.65rem] text-text/50">{{
                        cross.matchups[a.role]![e.role]!.games.toLocaleString()
                      }}</span>
                    </template>
                    <span v-else class="text-text/40">—</span>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <div class="grid gap-3 md:grid-cols-2">
            <div v-for="side in duoSides" :key="side.team">
              <h3
                :class="[
                  'draft-team-label mb-1 text-sm',
                  side.team === 'ally' ? 'draft-ally' : 'draft-enemy',
                ]"
              >
                {{ t('statisticsPage.draftCrossDuos') }} ·
                {{
                  side.team === 'ally'
                    ? t('statisticsPage.draftAlly')
                    : t('statisticsPage.draftEnemy')
                }}
              </h3>
              <ul class="flex flex-col gap-1">
                <li v-for="d in side.duos" :key="`${d.a.role}-${d.b.role}`" class="draft-row">
                  <ChampionPortrait
                    v-for="p in [d.a, d.b]"
                    :key="p.role"
                    :src="championImage(p.championId)"
                    :champion-id="p.championId"
                    :champion-name="championName(p.championId)"
                    :size="24"
                    rounded="sm"
                  />
                  <span class="min-w-0 flex-1 truncate text-xs text-text/70">
                    {{ championName(d.a.championId) }} + {{ championName(d.b.championId) }}
                  </span>
                  <span class="text-xs text-text/50">{{ d.cell.games.toLocaleString() }}</span>
                  <span :class="['draft-delta', `is-${cellTone(d.cell)}`]">
                    {{ d.cell.winrate != null ? formatDraftPercent(d.cell.winrate) : '—' }}
                  </span>
                </li>
                <li v-if="side.duos.length === 0" class="text-xs text-text/50">—</li>
              </ul>
            </div>
          </div>
        </section>

        <!-- Détail -->
        <section
          v-if="evaluation.contributions.length"
          class="statistics-panel-surface flex flex-col gap-2 rounded p-3"
        >
          <h2 class="text-sm font-semibold text-[var(--color-gold-100)]">
            {{ t('statisticsPage.draftBreakdown') }}
          </h2>
          <ul class="grid gap-1 md:grid-cols-2">
            <li v-for="(c, i) in evaluation.contributions.slice(0, 16)" :key="i" class="draft-row">
              <span class="draft-kind">{{ kindLabel(c.kind) }}</span>
              <ChampionPortrait
                v-for="p in c.picks"
                :key="`${p.championId}-${p.role}`"
                :src="championImage(p.championId)"
                :champion-id="p.championId"
                :champion-name="championName(p.championId)"
                :size="24"
                rounded="sm"
              />
              <span class="min-w-0 flex-1 truncate text-xs text-text/70">
                {{
                  c.picks
                    .map(p => championName(p.championId))
                    .join(c.kind === 'matchup' ? ' vs ' : ' + ')
                }}
              </span>
              <span class="text-xs text-text/50"
                >{{ formatDraftPercent(c.winrate) }} · {{ c.games.toLocaleString() }}</span
              >
              <span :class="['draft-delta', `is-${draftDeltaTone(c.delta)}`]">{{
                formatDraftDelta(c.delta)
              }}</span>
            </li>
          </ul>
        </section>
      </template>
    </main>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'
import ChampionPortrait from '~/components/statistics/ChampionPortrait.vue'
import StatisticsRegionFilter from '~/components/statistics/StatisticsRegionFilter.vue'
import StatisticsOtpPlayersFilter from '~/components/statistics/StatisticsOtpPlayersFilter.vue'
import { STATISTICS_NAV_GROUPS } from '~/utils/statistics/statisticsNavGroups'
import { RANK_TIERS } from '~/utils/rankTiers'
import { statsFetch } from '~/utils/statsFetch'
import { apiUrl } from '~/utils/apiUrl'
import { statsRoleIconPath, statsRoleLabel } from '~/utils/statsRoleDisplay'
import { getChampionImageUrl } from '~/utils/imageUrl'
import { riotLanguage } from '~/utils/riotLanguage'
import { useChampionsStore } from '~/stores/ChampionsStore'
import { useGameVersion } from '~/composables/useGameVersion'
import {
  buildDraftIndex,
  championWinrate,
  crossWinrates,
  evaluateDraft,
  suggestPicks,
  type DraftCrossCell,
  type DraftIndex,
  type DraftPayload,
  type DraftState,
  type DraftTeam,
} from '~/utils/draft/draftModel'
import { draftFromQuery, draftToQuery } from '~/utils/draft/draftQuery'
import { draftDeltaTone, formatDraftDelta, formatDraftPercent } from '~/utils/draft/draftFormat'
import {
  draftApiQuery,
  draftFiltersQuery,
  parseDraftList,
  toggleDraftValue,
} from '~/utils/draft/draftFilters'

definePageMeta({ layout: 'default' })

const TEAMS: DraftTeam[] = ['ally', 'enemy']
const ROLES = ['TOP', 'JUNGLE', 'MIDDLE', 'BOTTOM', 'UTILITY']
const CHIP_ON = 'bg-info/20 ring-1 ring-info/60 text-text'
const CHIP_OFF = 'bg-chrome text-text/80 hover:bg-white/10'

const { t, locale } = useI18n()
const localePath = useLocalePath()
const route = useRoute()
const router = useRouter()
const championsStore = useChampionsStore()
const { version: gameVersion } = useGameVersion()

useSeoMeta({
  title: () => t('statisticsPage.draftMetaTitle'),
  description: () => t('statisticsPage.draftMetaDescription'),
})

const versions = ref<string[]>([])
const patches = ref<string[]>(parseDraftList(route.query.version))
const ranks = ref<string[]>(parseDraftList(route.query.rank, RANK_TIERS))
const draft = ref<DraftState>(draftFromQuery(route.query))
const selected = ref<{ team: DraftTeam; role: number }>({ team: 'ally', role: 0 })
const search = ref('')
const index = ref<DraftIndex | null>(null)
const pending = ref(false)
const error = ref(false)
const copied = ref(false)

const roles = computed(() => index.value?.payload.roles ?? ROLES)

const championsById = computed(() => {
  const m = new Map<number, { name: string; image: string }>()
  for (const c of championsStore.champions)
    m.set(Number(c.key), { name: c.name, image: c.image.full })
  return m
})
const championName = (id: number) => championsById.value.get(id)?.name ?? `#${id}`
const championImage = (id: number) => {
  const c = championsById.value.get(id)
  return c && gameVersion.value ? getChampionImageUrl(gameVersion.value, c.image) : null
}

const evaluation = computed(() =>
  index.value ? evaluateDraft(index.value, draft.value) : { winProbability: 0.5, contributions: [] }
)

const pickerRows = computed(() => {
  if (!index.value) return []
  const { team, role } = selected.value
  const q = search.value.trim().toLowerCase()
  const rows = suggestPicks(index.value, draft.value, team, role, {
    minGames: q ? 1 : 100,
    limit: q ? 500 : 40,
  })
  return q
    ? rows.filter(r => championName(r.championId).toLowerCase().includes(q)).slice(0, 40)
    : rows
})

const cross = computed(() =>
  index.value
    ? crossWinrates(index.value, draft.value)
    : { matchups: [], synergies: [], enemySynergies: [] }
)
const picksOf = (slots: (number | null)[]) =>
  slots.flatMap((c, role) => (c != null ? [{ championId: c, role }] : []))
const allyPicks = computed(() => picksOf(draft.value.ally))
const enemyPicks = computed(() => picksOf(draft.value.enemy))
const duosOf = (picks: { championId: number; role: number }[], grid: (DraftCrossCell | null)[][]) =>
  picks.flatMap((a, i) =>
    picks.slice(i + 1).flatMap(b => {
      const c = grid[a.role]?.[b.role]
      return c ? [{ a, b, cell: c }] : []
    })
  )
const duoSides = computed(() => [
  { team: 'ally' as const, duos: duosOf(allyPicks.value, cross.value.synergies) },
  { team: 'enemy' as const, duos: duosOf(enemyPicks.value, cross.value.enemySynergies) },
])
const hasCross = computed(
  () =>
    (allyPicks.value.length > 0 && enemyPicks.value.length > 0) ||
    allyPicks.value.length > 1 ||
    enemyPicks.value.length > 1
)
const cellTone = (c: DraftCrossCell | null | undefined) =>
  c?.winrate == null ? 'neutral' : draftDeltaTone(c.winrate - 0.5)

function togglePatch(v: string) {
  const next = toggleDraftValue(patches.value, v)
  if (next.length) patches.value = next
}

const kindLabel = (kind: 'champion' | 'synergy' | 'matchup') =>
  kind === 'synergy'
    ? t('statisticsPage.draftKind_synergy')
    : kind === 'matchup'
      ? t('statisticsPage.draftKind_matchup')
      : t('statisticsPage.draftKind_champion')

const isSelected = (team: DraftTeam, role: number) =>
  selected.value.team === team && selected.value.role === role

function selectSlot(team: DraftTeam, role: number) {
  selected.value = { team, role }
  search.value = ''
}

/** Après un pick, passe au prochain slot vide de la même équipe (puis de l'autre). */
function nextEmptySlot(from: DraftTeam) {
  for (const team of from === 'ally' ? TEAMS : [...TEAMS].reverse()) {
    const role = draft.value[team].findIndex(x => x == null)
    if (role >= 0) return selectSlot(team, role)
  }
}

function setPick(team: DraftTeam, role: number, championId: number | null) {
  const next = { ally: [...draft.value.ally], enemy: [...draft.value.enemy] }
  if (championId != null) {
    for (const tm of TEAMS) next[tm] = next[tm].map(x => (x === championId ? null : x))
  }
  next[team][role] = championId
  draft.value = next
  if (championId != null) nextEmptySlot(team)
  else selectSlot(team, role)
}

function resetDraft() {
  draft.value = { ally: [null, null, null, null, null], enemy: [null, null, null, null, null] }
  selectSlot('ally', 0)
}

async function copyLink() {
  if (!import.meta.client) return
  await navigator.clipboard?.writeText(window.location.href)
  copied.value = true
  setTimeout(() => (copied.value = false), 1500)
}

watch([draft, patches, ranks], () => {
  router.replace({
    query: {
      ...draftToQuery(draft.value),
      ...draftFiltersQuery({ patches: patches.value, ranks: ranks.value }),
    },
  })
})

async function loadDraft() {
  if (!patches.value.length) return
  pending.value = true
  error.value = false
  try {
    const query = draftApiQuery({ patches: patches.value, ranks: ranks.value })
    const payload = await statsFetch<DraftPayload>(apiUrl(`/api/stats/draft?${query}`))
    index.value = buildDraftIndex(payload)
  } catch {
    error.value = true
  } finally {
    pending.value = false
  }
}

watch([patches, ranks], loadDraft)

onMounted(async () => {
  championsStore.loadChampions(riotLanguage(locale.value)).catch(() => {})
  try {
    const res = await statsFetch<{ versions: { version: string; matchCount: number }[] }>(
      apiUrl('/api/stats/versions-with-matches')
    )
    versions.value = res.versions.map(v => v.version)
  } catch {
    error.value = true
  }
  const known = patches.value.filter(v => versions.value.includes(v))
  if (known.length !== patches.value.length || !known.length) {
    patches.value = known.length ? known : versions.value.slice(0, 1)
  } else {
    await loadDraft()
  }
  const firstEmpty = draft.value.ally.findIndex(x => x == null)
  if (firstEmpty >= 0) selectSlot('ally', firstEmpty)
})
</script>

<style scoped>
.draft-chip {
  border-radius: 0.25rem;
  padding: 0.125rem 0.375rem;
  font-size: 0.75rem;
  font-weight: 600;
  transition: background-color 0.15s;
}
.draft-cross {
  border-collapse: separate;
  border-spacing: 0.25rem;
}
.draft-cross th {
  font-weight: 400;
}
.draft-cross-cell {
  min-width: 4rem;
  padding: 0.25rem 0.375rem;
  border-radius: 0.25rem;
  text-align: center;
  font-size: 0.8rem;
  background: rgb(255 255 255 / 0.04);
}
.draft-cross-cell.is-good {
  background: rgb(34 197 94 / 0.18);
}
.draft-cross-cell.is-bad {
  background: rgb(239 68 68 / 0.18);
}
.draft-team-label {
  font-family: 'Barlow Condensed', sans-serif;
  font-size: 1rem;
  font-weight: 600;
  letter-spacing: 0.06em;
  text-transform: uppercase;
}
.draft-ally {
  color: var(--color-blue-400, #60a5fa);
}
.draft-enemy {
  color: var(--color-red-400, #f87171);
}
.draft-bar {
  display: flex;
  height: 2rem;
  overflow: hidden;
  border-radius: 0.25rem;
  font-size: 0.875rem;
  font-weight: 600;
  background: rgb(220 38 38 / 0.55);
}
.draft-bar-ally {
  display: flex;
  align-items: center;
  padding-left: 0.75rem;
  background: rgb(37 99 235 / 0.75);
  transition: width 0.35s ease;
}
.draft-bar-enemy {
  display: flex;
  flex: 1;
  align-items: center;
  justify-content: flex-end;
  padding-right: 0.75rem;
}
.draft-slot {
  display: flex;
  align-items: center;
  gap: 0.25rem;
  min-height: 3rem;
  padding: 0.375rem 0.5rem;
  border-radius: 0.25rem;
  background: var(--color-chrome);
  transition: background-color 0.15s;
}
.draft-slot:hover {
  background: rgb(255 255 255 / 0.08);
}
.draft-slot.is-selected {
  box-shadow: inset 0 0 0 1px var(--color-gold-500);
  background: rgb(255 255 255 / 0.06);
}
.draft-slot-empty {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 36px;
  height: 36px;
  border: 1px dashed rgb(255 255 255 / 0.25);
  border-radius: 0.25rem;
  color: rgb(255 255 255 / 0.5);
}
.draft-clear {
  padding: 0 0.5rem;
  font-size: 1.125rem;
  color: rgb(255 255 255 / 0.5);
}
.draft-clear:hover {
  color: var(--color-gold-100);
}
.draft-search {
  width: 100%;
  padding: 0.5rem 0.75rem;
  border-radius: 0.25rem;
  background: var(--color-chrome);
  border: 1px solid rgb(255 255 255 / 0.1);
  font-size: 0.875rem;
}
.draft-search:focus {
  outline: none;
  border-color: var(--color-gold-500);
}
.draft-row {
  display: flex;
  width: 100%;
  align-items: center;
  gap: 0.5rem;
  padding: 0.25rem 0.5rem;
  border-radius: 0.25rem;
  text-align: left;
}
button.draft-row:hover {
  background: rgb(255 255 255 / 0.06);
}
.draft-btn {
  padding: 0.25rem 0.75rem;
  border-radius: 0.25rem;
  font-size: 0.75rem;
  background: var(--color-chrome);
  border: 1px solid rgb(255 255 255 / 0.1);
}
.draft-btn:hover {
  border-color: var(--color-gold-500);
}
.draft-kind {
  width: 4.5rem;
  font-size: 0.625rem;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  color: rgb(255 255 255 / 0.5);
}
.draft-delta {
  width: 3rem;
  text-align: right;
  font-size: 0.75rem;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}
.draft-delta.is-good {
  color: var(--color-success, #4ade80);
}
.draft-delta.is-bad {
  color: var(--color-error, #f87171);
}
.draft-delta.is-neutral {
  color: rgb(255 255 255 / 0.5);
}
</style>
