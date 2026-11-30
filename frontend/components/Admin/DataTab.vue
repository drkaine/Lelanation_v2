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

    <AdminBalanceRulesTab />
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

onActivated(loadCron)
</script>
