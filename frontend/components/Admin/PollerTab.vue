<template>
  <div class="space-y-6">
    <AdminSection
      title="Poller par région"
      subtitle="Joueurs et matchs ingérés par plateforme Riot (base statistiques). Statut : live ≤ 15 min, lent ≤ 2 h, arrêté au-delà."
    >
      <template #actions>
        <span class="text-xs text-text/60">{{ formatAdminRelative(regionsAt) }}</span>
        <AdminBtn :busy="regionsLoading" @click="loadRegions">Rafraîchir</AdminBtn>
      </template>

      <p v-if="regionsError" class="text-sm text-error">{{ regionsError }}</p>
      <p v-else-if="regionsLoading && regions.length === 0" class="text-text/70">Chargement…</p>
      <template v-else>
        <div class="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-8">
          <AdminStat :value="regions.length" label="Régions" />
          <AdminStat :value="statusCount.live" label="Live" tone="ok" />
          <AdminStat
            :value="statusCount.slow"
            label="Lentes"
            :tone="statusCount.slow ? 'warn' : 'default'"
          />
          <AdminStat
            :value="statusCount.stopped"
            label="Arrêtées"
            :tone="statusCount.stopped ? 'error' : 'default'"
          />
          <AdminStat :value="formatAdminCount(totals.matches1h)" label="Matchs 1 h" />
          <AdminStat :value="formatAdminCount(totals.matches24h)" label="Matchs 24 h" />
          <AdminStat :value="formatAdminCount(totals.playersNew1h)" label="Nouveaux joueurs 1 h" />
          <AdminStat :value="formatAdminCount(totals.playersTotal)" label="Joueurs" />
        </div>

        <div class="overflow-x-auto rounded border border-primary/20">
          <table class="w-full min-w-[720px] text-left text-sm">
            <thead class="border-b border-primary/20 bg-background/40 text-text/80">
              <tr>
                <th class="px-3 py-2">Région</th>
                <th class="px-3 py-2">Cluster</th>
                <th class="px-3 py-2">Statut</th>
                <th class="px-3 py-2 text-right">Matchs 1 h</th>
                <th class="px-3 py-2 text-right">Matchs 24 h</th>
                <th class="px-3 py-2 text-right">Matchs total</th>
                <th class="px-3 py-2 text-right">Joueurs vus 1 h</th>
                <th class="px-3 py-2 text-right">Nouveaux 1 h</th>
                <th class="px-3 py-2 text-right">Joueurs</th>
                <th class="px-3 py-2">Dernier match</th>
              </tr>
            </thead>
            <tbody>
              <tr v-if="regions.length === 0">
                <td colspan="10" class="px-3 py-4 text-center text-text/60">Aucune donnée.</td>
              </tr>
              <tr v-for="r in regions" :key="r.region" class="border-t border-primary/10">
                <td class="px-3 py-1.5 font-mono text-xs font-semibold uppercase">
                  {{ r.region }}
                </td>
                <td class="px-3 py-1.5 text-xs text-text/70">{{ r.cluster }}</td>
                <td class="px-3 py-1.5">
                  <AdminBadge :tone="STATUS_TONE[r.status]">{{
                    STATUS_LABEL[r.status]
                  }}</AdminBadge>
                </td>
                <td class="px-3 py-1.5 text-right font-semibold">
                  {{ formatAdminCount(r.matches1h) }}
                </td>
                <td class="px-3 py-1.5 text-right">{{ formatAdminCount(r.matches24h) }}</td>
                <td class="px-3 py-1.5 text-right text-text/70">
                  {{ formatAdminCount(r.matchesTotal) }}
                </td>
                <td class="px-3 py-1.5 text-right">{{ formatAdminCount(r.playersSeen1h) }}</td>
                <td class="px-3 py-1.5 text-right">{{ formatAdminCount(r.playersNew1h) }}</td>
                <td class="px-3 py-1.5 text-right text-text/70">
                  {{ formatAdminCount(r.playersTotal) }}
                </td>
                <td class="whitespace-nowrap px-3 py-1.5 text-xs" :title="r.lastMatchAt ?? ''">
                  {{
                    r.lastMatchAgeSec == null ? '—' : `il y a ${formatAdminAge(r.lastMatchAgeSec)}`
                  }}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </template>
    </AdminSection>

    <AdminSection
      title="Observabilité poller"
      subtitle="Process PM2 lelanation-poller-v2 — snapshots poller-observability.json et files BullMQ live."
    >
      <template #actions>
        <AdminBadge :tone="obs?.stale ? 'warn' : 'ok'">{{
          obs?.stale ? 'stale' : 'live'
        }}</AdminBadge>
        <AdminBtn :busy="logsLoading && logsKind === 'unified'" @click="openLogs('unified')">
          Logs unifiés
        </AdminBtn>
        <AdminBtn :busy="logsLoading && logsKind === 'pm2'" @click="openLogs('pm2')">
          Logs PM2
        </AdminBtn>
      </template>

      <p v-if="obs?.stale" class="text-xs text-warning">
        Snapshot &gt; 15 min — process arrêté ou fichier absent
        <template v-if="obs.ageMs != null">(âge {{ formatAdminAge(obs.ageMs / 1000) }})</template>.
        Source : <code>{{ obs.filePath ?? 'poller-observability.json' }}</code>
      </p>

      <div v-if="obs?.live" class="grid grid-cols-2 gap-2 sm:grid-cols-5">
        <AdminStat :value="formatAdminAge(obs.live.dataLagSeconds)" label="Lag données" />
        <AdminStat
          v-for="q in queues"
          :key="q.label"
          :value="`${q.waiting} / ${q.active}`"
          :label="`${q.label} (attente / actifs)`"
          :tone="q.failed > 0 ? 'warn' : 'default'"
        />
      </div>

      <div class="grid gap-3 lg:grid-cols-3">
        <div
          v-for="w in windows"
          :key="w.label"
          class="rounded border border-primary/20 bg-background/30 p-3 text-xs"
        >
          <div class="mb-2 font-semibold text-text">{{ w.label }}</div>
          <dl v-if="w.snap" class="grid grid-cols-2 gap-1.5">
            <dt class="text-text/70">HTTP / 429</dt>
            <dd class="font-medium">
              {{ w.snap.gateway?.total_requests ?? 0 }} / {{ w.snap.gateway?.total_429s ?? 0 }}
            </dd>
            <dt class="text-text/70">Tokens %</dt>
            <dd class="font-medium">{{ formatRate(w.snap.gateway?.avg_token_pct_120s) }}%</dd>
            <dt class="text-text/70">Joueurs</dt>
            <dd class="font-medium">{{ w.snap.poll?.players_polled ?? 0 }}</dd>
            <dt class="text-text/70">Matchs OK</dt>
            <dd class="font-medium">{{ w.snap.poll?.matches_fetched_success ?? 0 }}</dd>
            <dt class="text-text/70">Ingestion</dt>
            <dd class="font-medium">
              {{ w.snap.ingestion?.matches_ingested ?? 0 }}
              <span class="text-[10px] text-text/55">
                ({{ w.snap.ingestion?.ingested_processed ?? 0 }}n /
                {{ w.snap.ingestion?.ingested_already_done ?? 0 }}d)
              </span>
            </dd>
          </dl>
          <p v-else class="text-text/55">Pas encore de rapport.</p>
          <ul
            v-if="w.snap?.active_alerts?.length"
            class="mt-2 list-inside list-disc text-[10px] text-warning"
          >
            <li v-for="(a, i) in w.snap.active_alerts" :key="i">{{ a.type }} — {{ a.message }}</li>
          </ul>
        </div>
      </div>
    </AdminSection>

    <AppModal
      :open="logsKind !== null"
      size="lg"
      scrollable
      body-class="max-h-[60vh] overflow-auto whitespace-pre-wrap break-all p-4 font-mono text-xs text-text/90"
      @close="logsKind = null"
    >
      <template #header>
        <div>
          <h2 class="text-lg font-semibold text-accent md:text-xl">
            {{ logsKind === 'pm2' ? 'Logs PM2 poller' : 'Logs unifiés poller' }}
          </h2>
          <p class="mt-1 text-sm text-text/70">{{ logsSource }}</p>
        </div>
      </template>
      <p v-if="logsLoading" class="text-text/70">Chargement…</p>
      <p v-else-if="logsError" class="text-error">{{ logsError }}</p>
      <template v-else-if="logLines.length === 0">Aucun log.</template>
      <div v-for="(line, i) in logLines" v-else :key="i">{{ line }}</div>
    </AppModal>
  </div>
</template>

<script setup lang="ts">
import { computed, onActivated, onDeactivated, ref } from 'vue'
import { useAdminApi } from '~/composables/useAdminApi'
import {
  formatAdminAge,
  formatAdminCount,
  formatAdminRelative,
  pollerRegionTotals,
  summarizePollerRegions,
  type PollerRegionRow,
  type PollerRegionStatus,
} from '~/utils/adminFormat'

const { adminJson, errorOf } = useAdminApi()

const STATUS_LABEL: Record<PollerRegionStatus, string> = {
  live: 'live',
  slow: 'lent',
  stopped: 'arrêté',
  idle: 'aucun match',
}
const STATUS_TONE: Record<PollerRegionStatus, 'ok' | 'warn' | 'error' | 'default'> = {
  live: 'ok',
  slow: 'warn',
  stopped: 'error',
  idle: 'default',
}

const regions = ref<PollerRegionRow[]>([])
const regionsAt = ref<string | null>(null)
const regionsLoading = ref(false)
const regionsError = ref<string | null>(null)
const totals = computed(() => pollerRegionTotals(regions.value))
const statusCount = computed(() => summarizePollerRegions(regions.value))

async function loadRegions() {
  regionsLoading.value = true
  try {
    const r = await adminJson<{ generatedAt: string; regions: PollerRegionRow[] }>(
      '/api/admin/poller/regions'
    )
    if (!r) return
    if (!r.ok || !r.data) {
      regionsError.value = errorOf(r, `Erreur ${r.status}`)
      return
    }
    regionsError.value = null
    regions.value = r.data.regions
    regionsAt.value = r.data.generatedAt
  } catch {
    regionsError.value = 'Erreur réseau'
  } finally {
    regionsLoading.value = false
  }
}

type Snapshot = {
  gateway?: { total_requests?: number; total_429s?: number; avg_token_pct_120s?: number }
  poll?: { players_polled?: number; matches_fetched_success?: number }
  ingestion?: {
    matches_ingested?: number
    ingested_processed?: number
    ingested_already_done?: number
  }
  active_alerts?: Array<{ type?: string; message?: string }>
}
type QueueCounts = { waiting: number; active: number; failed: number }
type Observability = {
  stale: boolean
  ageMs: number | null
  filePath: string | null
  latest10m: Snapshot | null
  latest30m: Snapshot | null
  latest1h: Snapshot | null
  live: {
    dataLagSeconds: number | null
    queue: Record<'discovery' | 'hydration' | 'ingestion' | 'rank', QueueCounts>
  } | null
}

const obs = ref<Observability | null>(null)
const windows = computed(() => [
  { label: '10 min', snap: obs.value?.latest10m ?? null },
  { label: '30 min', snap: obs.value?.latest30m ?? null },
  { label: '1 h', snap: obs.value?.latest1h ?? null },
])
const queues = computed(() => {
  const q = obs.value?.live?.queue
  if (!q) return []
  return [
    { label: 'Discovery', ...q.discovery },
    { label: 'Hydratation', ...q.hydration },
    { label: 'Ingestion', ...q.ingestion },
    { label: 'Rang', ...q.rank },
  ]
})

function formatRate(n: number | undefined | null): string {
  if (n == null || !Number.isFinite(n)) return '—'
  return String(Math.round(n * 10) / 10)
}

async function loadObservability() {
  try {
    const r = await adminJson<Observability>('/api/admin/poller/observability')
    if (r?.ok) obs.value = r.data
  } catch {
    // garde la valeur précédente
  }
}

const logsKind = ref<'unified' | 'pm2' | null>(null)
const logsLoading = ref(false)
const logsError = ref<string | null>(null)
const logLines = ref<string[]>([])
const logsSource = ref('')

async function openLogs(kind: 'unified' | 'pm2') {
  logsKind.value = kind
  logsLoading.value = true
  logsError.value = null
  logLines.value = []
  logsSource.value =
    kind === 'pm2' ? 'logs/poller-v2-*.log' : 'logs/lelanation-unified.log (résumés poller_v3_*)'
  try {
    const r = await adminJson<{ log?: string[]; files?: string[] }>(
      kind === 'pm2'
        ? '/api/admin/riot-poller/process-logs?lines=400&stream=both'
        : '/api/admin/riot-poller/logs?lines=300&sort=desc'
    )
    if (!r) return
    if (Array.isArray(r.data?.log)) {
      logLines.value = r.data.log
      if (r.data.files?.length) logsSource.value = r.data.files.join(', ')
    } else {
      logsError.value = errorOf(r, r.ok ? 'Format de réponse inattendu' : `Erreur ${r.status}`)
    }
  } catch (e) {
    logsError.value = e instanceof Error ? e.message : 'Impossible de charger les logs'
  } finally {
    logsLoading.value = false
  }
}

const REFRESH_MS = 15_000
let timer: ReturnType<typeof setInterval> | null = null

function refresh() {
  return Promise.all([loadRegions(), loadObservability()])
}

onActivated(() => {
  refresh()
  timer ??= setInterval(refresh, REFRESH_MS)
})
onDeactivated(() => {
  if (timer) clearInterval(timer)
  timer = null
})
</script>
