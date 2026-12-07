<script setup lang="ts">
import { computed } from 'vue'
import { useTableSort } from '~/composables/useTableSort'
import { isLowSample } from '~/utils/statistics/lowSample'
import { normalizeStatsRoleKey, roles } from '~/utils/statistics/statisticsTableFormat'
import {
  afkByRole,
  afkViewState,
  sortAfkLines,
  type AfkSortKey,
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
const afkLines = computed(() =>
  sortAfkLines(afkByRole(data.value.afk, tiers.value), afkSort.sortBy.value, afkSort.sortDir.value)
)
const state = computed(() => afkViewState(data.value, afkLines.value.length))

type SortColumn<K> = { key: K; label: string; cls: string }
const afkColumns = computed<SortColumn<AfkSortKey>[]>(() => [
  { key: 'role', label: p.t('statisticsPage.teamMiscRole'), cls: 'text-left' },
  { key: 'games', label: p.t('statisticsPage.teamMiscGames'), cls: 'text-right' },
  { key: 'afk', label: p.t('statisticsPage.teamMiscAfkCount'), cls: 'text-right' },
  { key: 'rate', label: p.t('statisticsPage.teamMiscAfkRate'), cls: 'text-right' },
  { key: 'blue', label: p.t('statisticsPage.teamMiscBlue'), cls: 'text-right text-sky-400' },
  { key: 'red', label: p.t('statisticsPage.teamMiscRed'), cls: 'text-right text-red-400' },
])

function ariaSort(active: string | null, key: string, dir: 'asc' | 'desc') {
  if (active !== key) return 'none'
  return dir === 'asc' ? 'ascending' : 'descending'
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
  <div class="statistics-afk-tab space-y-4">
    <div v-if="p.teamMiscPending" class="text-sm text-text/70">
      {{ p.t('statisticsPage.teamMiscLoading') }}
    </div>
    <section v-else class="rounded-lg border border-white/10 bg-surface p-3">
      <h3 class="text-sm font-semibold">{{ p.t('statisticsPage.teamMiscAfkTitle') }}</h3>
      <p class="mb-2 text-xs text-text/60">{{ p.t('statisticsPage.teamMiscAfkHint') }}</p>
      <p v-if="state === 'pending'" class="text-sm text-text/70">
        {{ p.t('statisticsPage.teamMiscAfkPending') }}
      </p>
      <p v-else-if="state === 'empty'" class="text-sm text-text/70">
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
  </div>
</template>
