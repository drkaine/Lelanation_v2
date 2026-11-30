<template>
  <div class="space-y-6">
    <AdminSection
      :title="t('admin.tabs.purge')"
      subtitle="Garde les données brutes des matchs joués depuis la date choisie (matchs, participants, teams, player_rank_history) et supprime le reste. Agrégats intacts. Poller arrêté pendant la purge (export, TRUNCATE, réimport) puis relancé."
    >
      <form class="flex flex-wrap items-end gap-3" @submit.prevent="runPurge">
        <label class="flex flex-col gap-1 text-xs text-text/80">
          Garder les matchs depuis le
          <input
            v-model="cutoffDate"
            type="date"
            required
            :max="today"
            class="rounded border border-primary/30 bg-background px-2 py-1.5 text-sm text-text"
            @change="preview = null"
          />
        </label>
        <AdminBtn :disabled="loading" @click="loadPreview">Aperçu</AdminBtn>
        <AdminBtn type="submit" variant="danger" :disabled="loading || status.state === 'running'">
          Purger
        </AdminBtn>
      </form>

      <p v-if="error" class="text-sm text-error">{{ error }}</p>
      <p v-if="preview" class="whitespace-pre-line text-sm text-text/80">
        {{ purgeConfirmMessage(cutoffDate, preview) }}
      </p>
      <p class="text-sm text-text">{{ purgeProgressLabel(status) }}</p>
    </AdminSection>
  </div>
</template>

<script setup lang="ts">
import { ref, onActivated, onDeactivated } from 'vue'
import { apiUrl } from '~/utils/apiUrl'
import { useAdminAuth } from '~/composables/useAdminAuth'
import {
  defaultPurgeCutoffDate,
  purgeConfirmMessage,
  purgeProgressLabel,
  type RawMatchPurgePreview,
  type RawMatchPurgeStatus,
} from '~/utils/rawMatchPurge'

const { t } = useI18n()
const { fetchWithAuth } = useAdminAuth()

const today = new Date().toISOString().slice(0, 10)
const cutoffDate = ref(defaultPurgeCutoffDate())
const loading = ref(false)
const error = ref<string | null>(null)
const preview = ref<RawMatchPurgePreview | null>(null)
const status = ref<RawMatchPurgeStatus>({ state: 'idle' })
let pollTimer: ReturnType<typeof setTimeout> | null = null

async function fetchState(date?: string) {
  const qs = date ? `?date=${encodeURIComponent(date)}` : ''
  const res = await fetchWithAuth(apiUrl(`/api/admin/raw-match-purge${qs}`))
  const body = (await res.json()) as {
    status?: RawMatchPurgeStatus
    preview?: RawMatchPurgePreview
    error?: string
  }
  if (body.status) status.value = body.status
  if (!res.ok) throw new Error(body.error ?? `HTTP ${res.status}`)
  return body
}

function schedulePoll() {
  if (pollTimer) clearTimeout(pollTimer)
  if (status.value.state !== 'running') return
  pollTimer = setTimeout(async () => {
    try {
      await fetchState()
    } catch (e) {
      error.value = e instanceof Error ? e.message : String(e)
    }
    schedulePoll()
  }, 3000)
}

async function loadPreview(): Promise<RawMatchPurgePreview | null> {
  loading.value = true
  error.value = null
  try {
    const body = await fetchState(cutoffDate.value)
    preview.value = body.preview ?? null
    return preview.value
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e)
    return null
  } finally {
    loading.value = false
  }
}

async function runPurge() {
  const p = await loadPreview()
  if (!p || !window.confirm(purgeConfirmMessage(cutoffDate.value, p))) return
  loading.value = true
  try {
    const res = await fetchWithAuth(apiUrl('/api/admin/raw-match-purge'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ date: cutoffDate.value }),
    })
    const body = (await res.json()) as { status?: RawMatchPurgeStatus; error?: string }
    if (body.status) status.value = body.status
    if (!res.ok) throw new Error(body.error ?? `HTTP ${res.status}`)
    schedulePoll()
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e)
  } finally {
    loading.value = false
  }
}

async function activate() {
  try {
    await fetchState()
    schedulePoll()
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e)
  }
}

onDeactivated(() => {
  if (pollTimer) clearTimeout(pollTimer)
})

onActivated(activate)
</script>
