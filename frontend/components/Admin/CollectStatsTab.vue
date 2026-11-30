<template>
  <div class="space-y-6">
    <AdminSection
      :title="t('admin.data.stats.title')"
      subtitle="Instantané base statistiques : players, matchs, match_aggregated."
    >
      <template #actions>
        <AdminBtn :busy="snapshotLoading" @click="loadSnapshot">{{
          t('admin.stats.refresh')
        }}</AdminBtn>
      </template>
      <p v-if="snapshotError" class="text-sm text-error">{{ snapshotError }}</p>
      <p v-else-if="snapshotLoading && !snapshot" class="text-text/70">{{ t('admin.loading') }}</p>
      <div v-else-if="snapshot" class="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
        <AdminStat
          :value="formatAdminCount(snapshot.totalPlayers)"
          :label="t('admin.data.stats.totalPlayers')"
        />
        <AdminStat
          :value="formatAdminCount(snapshot.playersCreatedLast1h)"
          :label="t('admin.data.stats.playersCreated1h')"
        />
        <AdminStat
          :value="formatAdminCount(snapshot.playersLastSeenLast1h)"
          :label="t('admin.data.stats.playersLastSeen1h')"
        />
        <AdminStat
          :value="formatAdminCount(snapshot.playersUpdatedLast1h)"
          label="Joueurs mis à jour (1 h)"
        />
        <AdminStat
          :value="formatAdminCount(snapshot.playersWrongKeyVersion)"
          label="Joueurs clé/version ≠ config"
          :tone="snapshot.playersWrongKeyVersion > 0 ? 'warn' : 'default'"
        />
        <AdminStat
          :value="formatAdminCount(snapshot.totalTrackedMatches)"
          label="Matchs normalisés"
        />
        <AdminStat
          :value="formatAdminCount(snapshot.trackedMatchesCreatedLast1h)"
          label="Matchs créés (1 h)"
        />
        <AdminStat
          :value="formatAdminCount(snapshot.trackedMatchesPendingNow)"
          label="En attente d’agrégation"
        />
        <AdminStat
          :value="formatAdminCount(snapshot.trackedMatchesPendingOver1h)"
          label="En attente > 1 h"
          :tone="snapshot.trackedMatchesPendingOver1h > 0 ? 'warn' : 'default'"
        />
        <AdminStat
          small
          :value="formatAdminRelative(snapshot.trackedOldestPendingCreatedAt)"
          label="Plus ancien en attente"
        />
        <AdminStat
          small
          :value="formatAdminRelative(snapshot.lastNewPlayerAt)"
          :label="t('admin.data.stats.lastNewPlayerAt')"
        />
        <AdminStat
          small
          :value="formatAdminRelative(snapshot.lastPlayerLastSeenAt)"
          :label="t('admin.data.stats.lastPlayerLastSeen')"
        />
      </div>
    </AdminSection>

    <AdminSection :title="t('admin.stats.title')" :subtitle="t('admin.stats.subtitle')">
      <template #actions>
        <AdminBtn :busy="loading" @click="loadSeries">{{ t('admin.stats.refresh') }}</AdminBtn>
      </template>

      <p v-if="loading && !data" class="text-text/70">{{ t('admin.loading') }}</p>
      <p v-else-if="error" class="text-sm text-error">{{ error }}</p>
      <p v-else-if="data && !data.configured" class="text-sm text-text/70">
        {{ t('admin.stats.notConfigured') }}
      </p>
      <template v-else-if="data">
        <p class="text-xs text-text/60">
          {{ t('admin.stats.range', { days: data.range.days, hourDays: data.range.hourDays }) }}
        </p>
        <template v-for="block in blocks" :key="block.key">
          <h3 class="text-base font-semibold text-text">{{ block.title }}</h3>
          <div class="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <AdminStat v-for="c in block.cards" :key="c.label" :value="c.value" :label="c.label" />
          </div>
          <CollectStatsBucketTable :buckets="block.buckets" :granularity="block.key" />
        </template>
      </template>
    </AdminSection>
  </div>
</template>

<script setup lang="ts">
import { computed, onActivated, ref } from 'vue'
import CollectStatsBucketTable from '~/components/Admin/CollectStatsBucketTable.vue'
import { useAdminApi } from '~/composables/useAdminApi'
import { formatAdminCount, formatAdminRelative } from '~/utils/adminFormat'

type Bucket = {
  bucket: string
  newPlayers: number
  playersWithMatches: number
  matchesIngested: number
  matchesPerPlayer: number | null
}
type SeriesView = {
  averages: {
    newPlayers: number
    playersWithMatches: number
    matchesIngested: number
    matchesPerPlayer: number | null
  }
  buckets: Bucket[]
}
type SeriesResponse = {
  configured: boolean
  range: { days: number; hourDays: number }
  byDay: SeriesView | null
  byHour: SeriesView | null
  error?: string
}
type Snapshot = {
  totalPlayers: number
  playersWrongKeyVersion: number
  lastNewPlayerAt: string | null
  lastPlayerLastSeenAt: string | null
  totalTrackedMatches: number
  trackedMatchesCreatedLast1h: number
  trackedMatchesPendingNow: number
  trackedMatchesPendingOver1h: number
  trackedOldestPendingCreatedAt: string | null
  playersCreatedLast1h: number
  playersLastSeenLast1h: number
  playersUpdatedLast1h: number
}

const { t } = useI18n()
const { adminJson, errorOf } = useAdminApi()

const snapshot = ref<Snapshot | null>(null)
const snapshotLoading = ref(false)
const snapshotError = ref<string | null>(null)

async function loadSnapshot() {
  snapshotLoading.value = true
  try {
    const r = await adminJson<Snapshot>('/api/admin/data-stats')
    if (!r) return
    snapshotError.value = r.ok ? null : errorOf(r, 'Échec du chargement')
    snapshot.value = r.ok ? r.data : null
  } catch {
    snapshotError.value = 'Erreur réseau'
  } finally {
    snapshotLoading.value = false
  }
}

const loading = ref(false)
const error = ref<string | null>(null)
const data = ref<SeriesResponse | null>(null)

function fmt(n: number | null): string {
  return n == null ? '—' : n.toLocaleString('fr-FR', { maximumFractionDigits: 2 })
}

function cards(view: SeriesView, suffix: 'Day' | 'Hour') {
  return [
    { label: t(`admin.stats.avgNewPlayers${suffix}`), value: fmt(view.averages.newPlayers) },
    {
      label: t(`admin.stats.avgPlayersWithMatches${suffix}`),
      value: fmt(view.averages.playersWithMatches),
    },
    { label: t(`admin.stats.avgMatches${suffix}`), value: fmt(view.averages.matchesIngested) },
    {
      label: t(`admin.stats.avgMatchesPerPlayer${suffix}`),
      value: fmt(view.averages.matchesPerPlayer),
    },
  ]
}

const blocks = computed(() => {
  const d = data.value
  const out: Array<{
    key: 'day' | 'hour'
    title: string
    cards: ReturnType<typeof cards>
    buckets: Bucket[]
  }> = []
  if (d?.byDay)
    out.push({
      key: 'day',
      title: t('admin.stats.byDayTitle'),
      cards: cards(d.byDay, 'Day'),
      buckets: d.byDay.buckets,
    })
  if (d?.byHour)
    out.push({
      key: 'hour',
      title: t('admin.stats.byHourTitle'),
      cards: cards(d.byHour, 'Hour'),
      buckets: d.byHour.buckets.slice(-72),
    })
  return out
})

async function loadSeries() {
  loading.value = true
  error.value = null
  try {
    const r = await adminJson<SeriesResponse>('/api/admin/collect-timeseries')
    if (!r) return
    if (!r.ok || !r.data) {
      error.value = `${t('admin.stats.loadError')} (HTTP ${r.status})`
      data.value = null
      return
    }
    data.value = r.data
    if (r.data.error && !r.data.byDay && !r.data.byHour) error.value = r.data.error
  } catch {
    error.value = t('admin.stats.loadError')
    data.value = null
  } finally {
    loading.value = false
  }
}

onActivated(() => {
  loadSnapshot()
  loadSeries()
})
</script>
