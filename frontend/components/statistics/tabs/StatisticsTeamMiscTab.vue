<script setup lang="ts">
import { computed, ref } from 'vue'
import { useTableSort } from '~/composables/useTableSort'
import { isLowSample } from '~/utils/statistics/lowSample'
import { normalizeStatsRoleKey, roles } from '~/utils/statistics/statisticsTableFormat'
import {
  afkByRole,
  DUO_OBJECTIVES,
  duoBansByPair,
  duoPairKey,
  duoPicksByPair,
  duosByRolePair,
  sortAfkLines,
  sortDuoLines,
  type AfkSortKey,
  type DuoSortKey,
} from '~/utils/statistics/teamMiscTable'
import {
  injectStatisticsPageCtx,
  type StatisticsIndexPageCtx,
} from '~/composables/statistics/statisticsPageCtx'

const p = injectStatisticsPageCtx<StatisticsIndexPageCtx>()

const data = computed(() => p.teamMiscData ?? { afk: [], duos: [] })
/** Rangs du panneau filtres ; vide = tous rangs. */
const tiers = computed(() => p.statsDivisionFilter ?? [])
const afkSort = useTableSort<AfkSortKey>({
  resettable: true,
  defaultDir: k => (k === 'role' ? 'asc' : 'desc'),
})
const duoSort = useTableSort<DuoSortKey>({
  resettable: true,
  defaultDir: k => (k === 'pair' ? 'asc' : 'desc'),
})
const afkLines = computed(() =>
  sortAfkLines(afkByRole(data.value.afk, tiers.value), afkSort.sortBy.value, afkSort.sortDir.value)
)
const duoRows = computed(() => duosByRolePair(data.value.duos, tiers.value))
const duoLines = computed(() =>
  sortDuoLines(duoRows.value, duoSort.sortBy.value, duoSort.sortDir.value)
)

type SortColumn<K> = { key: K; label: string; cls: string }
const afkColumns = computed<SortColumn<AfkSortKey>[]>(() => [
  { key: 'role', label: p.t('statisticsPage.teamMiscRole'), cls: 'text-left' },
  { key: 'games', label: p.t('statisticsPage.teamMiscGames'), cls: 'text-right' },
  { key: 'afk', label: p.t('statisticsPage.teamMiscAfkCount'), cls: 'text-right' },
  { key: 'rate', label: p.t('statisticsPage.teamMiscAfkRate'), cls: 'text-right' },
  { key: 'blue', label: p.t('statisticsPage.teamMiscBlue'), cls: 'text-right text-sky-400' },
  { key: 'red', label: p.t('statisticsPage.teamMiscRed'), cls: 'text-right text-red-400' },
])
const duoColumns = computed<SortColumn<DuoSortKey>[]>(() => [
  { key: 'pair', label: p.t('statisticsPage.teamMiscDuoPair'), cls: 'text-left' },
  { key: 'games', label: p.t('statisticsPage.teamMiscGames'), cls: 'text-right' },
  { key: 'winrate', label: p.t('statisticsPage.teamMiscWinrate'), cls: 'text-right' },
  { key: 'share', label: p.t('statisticsPage.teamMiscDuoShare'), cls: 'text-right' },
  { key: 'blue', label: p.t('statisticsPage.teamMiscBlue'), cls: 'text-right text-sky-400' },
  { key: 'red', label: p.t('statisticsPage.teamMiscRed'), cls: 'text-right text-red-400' },
  { key: 'surrenderFor', label: p.t('statisticsPage.teamMiscSurrenderFor'), cls: 'text-right' },
  {
    key: 'surrenderAgainst',
    label: p.t('statisticsPage.teamMiscSurrenderAgainst'),
    cls: 'text-right',
  },
  { key: 'afk', label: p.t('statisticsPage.teamMiscAfkRate'), cls: 'text-right' },
])

function ariaSort(active: string | null, key: string, dir: 'asc' | 'desc') {
  if (active !== key) return 'none'
  return dir === 'asc' ? 'ascending' : 'descending'
}
const duoPicks = computed(() => duoPicksByPair(data.value.duoPicks ?? [], tiers.value, 5))
const duoBans = computed(() =>
  duoBansByPair(
    data.value.duoBans ?? [],
    tiers.value,
    new Map(duoRows.value.map(l => [duoPairKey(l.roleA, l.roleB), l.games])),
    5
  )
)
/** Paire dépliée (détail picks, bans, objectifs). */
const openPair = ref<string | null>(null)
function togglePair(key: string) {
  openPair.value = openPair.value === key ? null : key
}

function championSrc(championId: number): string | null {
  const champ = p.championByKey(championId)
  if (!p.gameVersion || !champ) return null
  return p.getChampionImageUrl(p.gameVersion, champ.image.full)
}

function championName(championId: number): string {
  return p.championByKey(championId)?.name ?? String(championId)
}

function avg(value: number): string {
  return value.toFixed(2)
}

function role(value: string) {
  const key = normalizeStatsRoleKey(value)
  return roles.find(r => r.value === key) ?? { value, label: value, icon: '' }
}

function pct(value: number): string {
  return `${value.toFixed(2)}%`
}

function count(value: number): string {
  return Math.round(value)
    .toLocaleString('fr-FR')
    .replace(/\u202F/g, ' ')
}
</script>

<template>
  <div class="statistics-team-misc-tab space-y-4">
    <div v-if="p.teamMiscPending" class="text-sm text-text/70">
      {{ p.t('statisticsPage.teamMiscLoading') }}
    </div>
    <div v-else class="grid gap-4 lg:grid-cols-2">
      <section class="rounded-lg border border-white/10 bg-surface p-3">
        <h3 class="text-sm font-semibold">{{ p.t('statisticsPage.teamMiscAfkTitle') }}</h3>
        <p class="mb-2 text-xs text-text/60">{{ p.t('statisticsPage.teamMiscAfkHint') }}</p>
        <p v-if="afkLines.length === 0" class="text-sm text-text/70">
          {{ p.t('statisticsPage.teamMiscEmpty') }}
        </p>
        <table v-else class="w-full text-sm">
          <thead class="text-xs text-text/60">
            <tr>
              <th
                v-for="col in afkColumns"
                :key="col.key"
                :class="['font-normal', col.cls]"
                :aria-sort="ariaSort(afkSort.sortBy.value, col.key, afkSort.sortDir.value)"
              >
                <button
                  type="button"
                  class="cursor-pointer whitespace-nowrap hover:text-text"
                  @click="afkSort.toggleSort(col.key)"
                >
                  {{ col.label }}{{ afkSort.sortIcon(col.key) }}
                </button>
              </th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="line in afkLines"
              :key="line.role"
              class="border-t border-primary/15"
              :class="{ 'opacity-60': isLowSample(line.games) }"
            >
              <td class="py-1">
                <span class="inline-flex items-center gap-1.5">
                  <img
                    v-if="role(line.role).icon"
                    :src="role(line.role).icon"
                    alt=""
                    class="h-4 w-4 object-contain"
                  />
                  {{ role(line.role).label }}
                </span>
              </td>
              <td class="text-right tabular-nums">{{ count(line.games) }}</td>
              <td class="text-right tabular-nums">{{ count(line.afk) }}</td>
              <td class="text-right font-semibold tabular-nums">{{ pct(line.rate) }}</td>
              <td class="text-right tabular-nums text-sky-400" :title="count(line.blue.games)">
                {{ pct(line.blue.rate) }}
              </td>
              <td class="text-right tabular-nums text-red-400" :title="count(line.red.games)">
                {{ pct(line.red.rate) }}
              </td>
            </tr>
          </tbody>
        </table>
      </section>

      <section class="rounded-lg border border-white/10 bg-surface p-3 lg:col-span-2">
        <h3 class="text-sm font-semibold">{{ p.t('statisticsPage.teamMiscDuosTitle') }}</h3>
        <p class="mb-2 text-xs text-text/60">{{ p.t('statisticsPage.teamMiscDuosHint') }}</p>
        <p v-if="duoLines.length === 0" class="text-sm text-text/70">
          {{ p.t('statisticsPage.teamMiscEmpty') }}
        </p>
        <table v-else class="w-full text-sm">
          <thead class="text-xs text-text/60">
            <tr>
              <th
                v-for="col in duoColumns"
                :key="col.key"
                :class="['font-normal', col.cls]"
                :aria-sort="ariaSort(duoSort.sortBy.value, col.key, duoSort.sortDir.value)"
              >
                <button
                  type="button"
                  class="cursor-pointer whitespace-nowrap hover:text-text"
                  @click="duoSort.toggleSort(col.key)"
                >
                  {{ col.label }}{{ duoSort.sortIcon(col.key) }}
                </button>
              </th>
            </tr>
          </thead>
          <tbody>
            <template v-for="line in duoLines" :key="duoPairKey(line.roleA, line.roleB)">
              <tr
                class="cursor-pointer border-t border-primary/15 transition-colors hover:bg-accent/5"
                :class="{
                  'opacity-60': isLowSample(line.games),
                  'bg-accent/10': openPair === duoPairKey(line.roleA, line.roleB),
                }"
                :aria-expanded="openPair === duoPairKey(line.roleA, line.roleB)"
                @click="togglePair(duoPairKey(line.roleA, line.roleB))"
              >
                <td class="py-1">
                  <span class="inline-flex items-center gap-1.5">
                    <span class="w-3 text-[10px] text-accent" aria-hidden="true">
                      {{ openPair === duoPairKey(line.roleA, line.roleB) ? '▾' : '▸' }}
                    </span>
                    <img
                      v-if="role(line.roleA).icon"
                      :src="role(line.roleA).icon"
                      alt=""
                      class="h-4 w-4 object-contain"
                    />
                    <img
                      v-if="role(line.roleB).icon"
                      :src="role(line.roleB).icon"
                      alt=""
                      class="h-4 w-4 object-contain"
                    />
                    {{ role(line.roleA).label }} + {{ role(line.roleB).label }}
                  </span>
                </td>
                <td class="text-right tabular-nums">{{ count(line.games) }}</td>
                <td class="text-right font-semibold tabular-nums">{{ pct(line.winrate) }}</td>
                <td class="text-right tabular-nums">{{ pct(line.share) }}</td>
                <td class="text-right tabular-nums text-sky-400" :title="count(line.blue.games)">
                  {{ pct(line.blue.winrate) }}
                </td>
                <td class="text-right tabular-nums text-red-400" :title="count(line.red.games)">
                  {{ pct(line.red.winrate) }}
                </td>
                <td class="text-right tabular-nums">{{ pct(line.surrenderForRate) }}</td>
                <td class="text-right tabular-nums">{{ pct(line.surrenderAgainstRate) }}</td>
                <td class="text-right tabular-nums">{{ pct(line.afkRate) }}</td>
              </tr>
              <tr v-if="openPair === duoPairKey(line.roleA, line.roleB)">
                <td colspan="9" class="border-b border-accent/30 bg-background/40 p-3">
                  <div class="grid gap-3 md:grid-cols-3">
                    <article class="statistics-panel-surface p-3">
                      <h4 class="team-misc-detail-title">
                        {{ p.t('statisticsPage.teamMiscDuoObjectives') }}
                      </h4>
                      <table class="w-full text-xs">
                        <thead class="text-[10px] uppercase tracking-wide text-text/50">
                          <tr>
                            <th class="pb-1 text-left font-normal"></th>
                            <th class="pb-1 text-right font-normal">
                              {{ p.t('statisticsPage.teamMiscDuoOwn') }}
                            </th>
                            <th class="pb-1 text-right font-normal">
                              {{ p.t('statisticsPage.teamMiscDuoEnemy') }}
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          <tr
                            v-for="o in DUO_OBJECTIVES"
                            :key="o"
                            class="border-t border-primary/15"
                          >
                            <td class="py-1 text-text/80">
                              {{ p.t(`statisticsPage.teamMiscObjective.${o}`) }}
                            </td>
                            <td
                              class="py-1 text-right tabular-nums"
                              :class="
                                line.objectives[o].own > line.objectives[o].enemy
                                  ? 'font-semibold text-success'
                                  : 'text-text/80'
                              "
                            >
                              {{ avg(line.objectives[o].own) }}
                            </td>
                            <td
                              class="py-1 text-right tabular-nums"
                              :class="
                                line.objectives[o].enemy > line.objectives[o].own
                                  ? 'font-semibold text-error/80'
                                  : 'text-text/80'
                              "
                            >
                              {{ avg(line.objectives[o].enemy) }}
                            </td>
                          </tr>
                        </tbody>
                      </table>
                    </article>
                    <article class="statistics-panel-surface p-3">
                      <h4 class="team-misc-detail-title">
                        {{ p.t('statisticsPage.teamMiscDuoPicks') }}
                      </h4>
                      <div
                        v-for="r in [line.roleA, line.roleB]"
                        :key="r"
                        class="flex items-start gap-2 border-t border-primary/15 py-2 first-of-type:border-t-0 first-of-type:pt-0"
                      >
                        <img
                          v-if="role(r).icon"
                          :src="role(r).icon"
                          :alt="role(r).label"
                          :title="role(r).label"
                          class="mt-2 h-4 w-4 shrink-0 object-contain"
                        />
                        <div class="flex flex-wrap gap-1.5">
                          <span
                            v-for="pick in duoPicks.get(duoPairKey(line.roleA, line.roleB))?.[r] ??
                            []"
                            :key="pick.championId"
                            class="team-misc-champ"
                            :title="`${championName(pick.championId)} · ${count(pick.games)} · ${pct(pick.winrate)}`"
                          >
                            <img
                              v-if="championSrc(pick.championId)"
                              :src="championSrc(pick.championId) ?? ''"
                              :alt="championName(pick.championId)"
                              class="team-misc-champ-img"
                            />
                            <span class="tabular-nums">{{ pct(pick.winrate) }}</span>
                          </span>
                          <span
                            v-if="!duoPicks.get(duoPairKey(line.roleA, line.roleB))?.[r]?.length"
                            class="text-xs text-text/50"
                            >—</span
                          >
                        </div>
                      </div>
                    </article>
                    <article class="statistics-panel-surface p-3">
                      <h4 class="team-misc-detail-title">
                        {{ p.t('statisticsPage.teamMiscDuoBans') }}
                      </h4>
                      <div class="flex flex-wrap gap-1.5">
                        <span
                          v-for="ban in duoBans.get(duoPairKey(line.roleA, line.roleB)) ?? []"
                          :key="ban.championId"
                          class="team-misc-champ"
                          :title="`${championName(ban.championId)} · ${count(ban.bans)}`"
                        >
                          <img
                            v-if="championSrc(ban.championId)"
                            :src="championSrc(ban.championId) ?? ''"
                            :alt="championName(ban.championId)"
                            class="team-misc-champ-img grayscale-[35%]"
                          />
                          <span class="tabular-nums">{{ pct(ban.rate) }}</span>
                        </span>
                        <span
                          v-if="!duoBans.get(duoPairKey(line.roleA, line.roleB))?.length"
                          class="text-xs text-text/50"
                          >—</span
                        >
                      </div>
                    </article>
                  </div>
                </td>
              </tr>
            </template>
          </tbody>
        </table>
      </section>
    </div>
  </div>
</template>

<style scoped>
.team-misc-detail-title {
  @apply mb-2 text-[10px] font-semibold uppercase tracking-wide text-accent;
}

.team-misc-champ {
  @apply inline-flex w-11 flex-col items-center gap-0.5 text-[10px] text-text/80;
}

.team-misc-champ-img {
  @apply h-8 w-8 rounded border border-accent/40 object-cover;
}
</style>
