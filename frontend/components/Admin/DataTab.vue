<template>
  <div class="space-y-6">
    <AdminSection
      :title="t('admin.data.crons.title')"
      subtitle="Synchronisations Data Dragon, CommunityDragon et YouTube."
    >
      <template #actions>
        <AdminBtn :busy="syncBusy" @click="triggerSyncAll">
          Sync tout (DDragon + Community + YouTube)
        </AdminBtn>
      </template>
      <p v-if="cronLoading && cronRows.length === 0" class="text-text/70">
        {{ t('admin.loading') }}
      </p>
      <p v-else-if="cronRows.length === 0" class="text-text/70">
        {{ t('admin.cronStatus.noData') }}
      </p>
      <div v-else class="overflow-x-auto rounded border border-primary/20">
        <table class="w-full min-w-[560px] text-left text-sm">
          <thead class="border-b border-primary/20 bg-background/40 text-text/80">
            <tr>
              <th class="px-3 py-2">Job</th>
              <th class="px-3 py-2">{{ t('admin.cronStatus.lastStart') }}</th>
              <th class="px-3 py-2">{{ t('admin.cronStatus.lastSuccess') }}</th>
              <th class="px-3 py-2">{{ t('admin.cronStatus.lastFailure') }}</th>
              <th class="px-3 py-2">{{ t('admin.data.crons.status') }}</th>
              <th class="px-3 py-2">{{ t('admin.data.crons.actions') }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="c in cronRows" :key="c.script" class="border-t border-primary/10">
              <td class="px-3 py-1.5 font-mono text-xs">{{ c.script }}</td>
              <td class="px-3 py-1.5 text-xs">{{ formatAdminRelative(c.lastStartAt) }}</td>
              <td class="px-3 py-1.5 text-xs">{{ formatAdminRelative(c.lastSuccessAt) }}</td>
              <td class="px-3 py-1.5 text-xs" :title="c.lastFailureMessage ?? ''">
                {{ formatAdminRelative(c.lastFailureAt) }}
              </td>
              <td class="px-3 py-1.5">
                <AdminBadge :tone="CRON_TONE[cronRunStatus(c)]">
                  {{ t(CRON_LABEL[cronRunStatus(c)]) }}
                </AdminBadge>
              </td>
              <td class="px-3 py-1.5">
                <AdminBtn size="sm" :busy="cronTriggering[c.script]" @click="triggerCron(c.script)">
                  {{ t('admin.data.crons.runNow') }}
                </AdminBtn>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <AdminMsg :text="cronMessage" :error="cronError" />
    </AdminSection>

    <AdminSection
      title="Règles Balance Framework"
      subtitle="Seuils de l’onglet statistiques Balance (Average / Skilled / Elite)."
    >
      <template #actions>
        <AdminBtn variant="primary" :busy="rulesSaving" @click="saveRules">Sauvegarder</AdminBtn>
        <AdminBtn :busy="rulesLoading" @click="loadRules">Recharger</AdminBtn>
      </template>
      <div v-for="group in RULE_GROUPS" :key="group.label">
        <h3 class="mb-2 text-sm font-semibold text-text">{{ group.label }}</h3>
        <div class="grid grid-cols-2 gap-3 md:grid-cols-5">
          <label v-for="f in group.fields" :key="f.key" class="text-xs text-text/80">
            {{ f.label }}
            <input
              v-model.number="rules[f.key]"
              type="number"
              step="0.1"
              class="mt-1 w-full rounded border border-primary/30 bg-background px-2 py-1.5 text-sm text-text"
            />
          </label>
        </div>
      </div>
      <AdminMsg :text="rulesMessage" :error="rulesError" />
    </AdminSection>
  </div>
</template>

<script setup lang="ts">
import { computed, onActivated, ref } from 'vue'
import { useAdminApi } from '~/composables/useAdminApi'
import { cronRunStatus, formatAdminRelative, type CronRunStatus } from '~/utils/adminFormat'

const { t } = useI18n()
const { adminJson, errorOf } = useAdminApi()

/* ---- Crons ---- */
const CRON_KEYS = ['dataDragonSync', 'communityDragonSync', 'youtubeSync'] as const
const CRON_TONE: Record<CronRunStatus, 'ok' | 'error' | 'default'> = {
  success: 'ok',
  failed: 'error',
  unknown: 'default',
}
const CRON_LABEL: Record<CronRunStatus, string> = {
  success: 'admin.data.crons.statusSuccess',
  failed: 'admin.data.crons.statusFailed',
  unknown: 'admin.data.crons.statusUnknown',
}

type CronJob = {
  lastStartAt?: string | null
  lastSuccessAt?: string | null
  lastFailureAt?: string | null
  lastFailureMessage?: string | null
}

const cronJobs = ref<Record<string, CronJob> | null>(null)
const cronLoading = ref(false)
const cronTriggering = ref<Record<string, boolean>>({})
const cronMessage = ref('')
const cronError = ref(false)
const syncBusy = ref(false)

const cronRows = computed(() => {
  const jobs = cronJobs.value
  if (!jobs) return []
  return CRON_KEYS.map(script => ({
    script,
    lastStartAt: jobs[script]?.lastStartAt ?? null,
    lastSuccessAt: jobs[script]?.lastSuccessAt ?? null,
    lastFailureAt: jobs[script]?.lastFailureAt ?? null,
    lastFailureMessage: jobs[script]?.lastFailureMessage ?? null,
  }))
})

function setCronMessage(text: string, isError: boolean) {
  cronMessage.value = text
  cronError.value = isError
}

async function loadCron() {
  cronLoading.value = true
  try {
    const r = await adminJson<{ cronJobs?: Record<string, CronJob> }>('/api/admin/cron')
    if (r?.ok) cronJobs.value = r.data?.cronJobs ?? {}
  } catch {
    setCronMessage('Erreur réseau', true)
  } finally {
    cronLoading.value = false
  }
}

async function triggerCron(script: string) {
  setCronMessage('', false)
  cronTriggering.value = { ...cronTriggering.value, [script]: true }
  try {
    const r = await adminJson(`/api/admin/cron/trigger/${script}`, { method: 'POST' })
    if (!r) return
    if (r.ok && r.data?.success) {
      setCronMessage(t('admin.data.crons.runSuccess'), false)
      await loadCron()
    } else setCronMessage(errorOf(r, t('admin.data.crons.runError')), true)
  } catch {
    setCronMessage(t('admin.data.crons.runError'), true)
  } finally {
    cronTriggering.value = { ...cronTriggering.value, [script]: false }
  }
}

async function triggerSyncAll() {
  syncBusy.value = true
  try {
    const r = await adminJson('/api/admin/sync-data', { method: 'POST' })
    if (!r) return
    if (r.data?.success) setCronMessage(r.data?.message ?? 'Sync lancé.', false)
    else setCronMessage(errorOf(r, 'Erreur'), true)
  } catch {
    setCronMessage('Erreur réseau', true)
  } finally {
    syncBusy.value = false
  }
}

/* ---- Balance rules ---- */
type RulesForm = {
  averageWinrateHigh: number
  averageWinrateLow: number
  averageBanrateMultiplier: number
  averageWinrateMax: number
  skilledWinrateHigh: number
  skilledWinrateLow: number
  skilledBanrateMultiplier: number
  skilledWinrateMax: number
  eliteWinrateHigh: number
  eliteWinrateLow: number
  eliteBanrateMultiplier: number
  eliteBanrateTwoPatchAvgMin: number
  elitePresenceMax: number
}

const RULE_GROUPS: Array<{
  label: string
  fields: Array<{ key: keyof RulesForm; label: string }>
}> = [
  {
    label: 'Average (Iron → Gold)',
    fields: [
      { key: 'averageWinrateHigh', label: 'WR haut' },
      { key: 'averageWinrateLow', label: 'WR bas' },
      { key: 'averageBanrateMultiplier', label: 'Multiplicateur ban' },
      { key: 'averageWinrateMax', label: 'UP : WR max' },
    ],
  },
  {
    label: 'Skilled (Platine → Diamant)',
    fields: [
      { key: 'skilledWinrateHigh', label: 'WR haut' },
      { key: 'skilledWinrateLow', label: 'WR bas' },
      { key: 'skilledBanrateMultiplier', label: 'Multiplicateur ban' },
      { key: 'skilledWinrateMax', label: 'UP : WR max' },
    ],
  },
  {
    label: 'Elite (Diamant → Challenger)',
    fields: [
      { key: 'eliteWinrateHigh', label: 'WR haut' },
      { key: 'eliteWinrateLow', label: 'WR bas' },
      { key: 'eliteBanrateMultiplier', label: 'Multiplicateur ban' },
      { key: 'eliteBanrateTwoPatchAvgMin', label: 'Ban min (2 patchs)' },
      { key: 'elitePresenceMax', label: 'UP : présence max' },
    ],
  },
]

const rules = ref<RulesForm>(rulesFromApi({}))
const rulesLoading = ref(false)
const rulesSaving = ref(false)
const rulesMessage = ref('')
const rulesError = ref(false)

function rulesFromApi(data: any): RulesForm {
  const avg = data?.levels?.average
  const sk = data?.levels?.skilled
  const el = data?.levels?.elite
  return {
    averageWinrateHigh: Number(avg?.overpowered?.winrateHigh ?? 54),
    averageWinrateLow: Number(avg?.overpowered?.winrateLow ?? 52.5),
    averageBanrateMultiplier: Number(avg?.overpowered?.banrateMultiplier ?? 5),
    averageWinrateMax: Number(avg?.underpowered?.winrateMax ?? 49),
    skilledWinrateHigh: Number(sk?.overpowered?.winrateHigh ?? 53.5),
    skilledWinrateLow: Number(sk?.overpowered?.winrateLow ?? 52),
    skilledBanrateMultiplier: Number(sk?.overpowered?.banrateMultiplier ?? 5),
    skilledWinrateMax: Number(sk?.underpowered?.winrateMax ?? 49),
    eliteWinrateHigh: Number(el?.overpowered?.winrateHigh ?? 54),
    eliteWinrateLow: Number(el?.overpowered?.winrateLow ?? 52.5),
    eliteBanrateMultiplier: Number(el?.overpowered?.banrateMultiplier ?? 5),
    eliteBanrateTwoPatchAvgMin: Number(el?.overpowered?.banrateTwoPatchAvgMin ?? 50),
    elitePresenceMax: Number(el?.underpowered?.presenceMax ?? 7.5),
  }
}

function rulesToApi(f: RulesForm) {
  return {
    levels: {
      average: {
        tiers: ['IRON', 'BRONZE', 'SILVER', 'GOLD'],
        overpowered: {
          winrateHigh: f.averageWinrateHigh,
          winrateLow: f.averageWinrateLow,
          banrateMultiplier: f.averageBanrateMultiplier,
          minGames: 50,
        },
        underpowered: { winrateMax: f.averageWinrateMax },
      },
      skilled: {
        tiers: ['PLATINUM', 'EMERALD', 'DIAMOND'],
        overpowered: {
          winrateHigh: f.skilledWinrateHigh,
          winrateLow: f.skilledWinrateLow,
          banrateMultiplier: f.skilledBanrateMultiplier,
          minGames: 50,
        },
        underpowered: { winrateMax: f.skilledWinrateMax },
      },
      elite: {
        tiers: ['DIAMOND', 'MASTER', 'GRANDMASTER', 'CHALLENGER'],
        overpowered: {
          winrateHigh: f.eliteWinrateHigh,
          winrateLow: f.eliteWinrateLow,
          banrateMultiplier: f.eliteBanrateMultiplier,
          minGames: 30,
          banrateTwoPatchAvgMin: f.eliteBanrateTwoPatchAvgMin,
        },
        underpowered: { presenceMax: f.elitePresenceMax },
      },
    },
  }
}

async function loadRules() {
  rulesLoading.value = true
  try {
    const r = await adminJson('/api/admin/balance-rules')
    if (r?.ok) rules.value = rulesFromApi(r.data?.rules)
  } catch {
    // valeurs par défaut conservées
  } finally {
    rulesLoading.value = false
  }
}

async function saveRules() {
  rulesMessage.value = ''
  rulesError.value = false
  rulesSaving.value = true
  try {
    const r = await adminJson('/api/admin/balance-rules', {
      method: 'PUT',
      json: { rules: rulesToApi(rules.value) },
    })
    if (!r) return
    if (!r.ok) {
      rulesError.value = true
      rulesMessage.value = errorOf(r, 'Erreur')
      return
    }
    rules.value = rulesFromApi(r.data?.rules)
    rulesMessage.value = 'Règles balance sauvegardées.'
  } catch {
    rulesError.value = true
    rulesMessage.value = 'Erreur réseau'
  } finally {
    rulesSaving.value = false
  }
}

onActivated(() => {
  loadCron()
  loadRules()
})
</script>
