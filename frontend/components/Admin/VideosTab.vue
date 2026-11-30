<template>
  <div class="space-y-6">
    <AdminSection
      :title="t('admin.videos.title')"
      subtitle="Statut du cron youtubeSync : onglet Données."
    >
      <template #actions>
        <AdminBtn variant="primary" :busy="triggering" @click="triggerSync">
          {{ t('admin.videos.trigger') }}
        </AdminBtn>
      </template>
      <AdminMsg :text="triggerMessage" :error="triggerError" />

      <form class="flex flex-wrap items-end gap-2" @submit.prevent="addChannel">
        <label class="flex flex-col gap-1 text-xs text-text/80">
          {{ t('admin.videos.addChannel') }}
          <input
            v-model="newHandle"
            type="text"
            :placeholder="t('admin.videos.addChannelPlaceholder')"
            class="min-w-[240px] rounded border border-primary/30 bg-background px-2 py-1.5 text-sm text-text"
          />
        </label>
        <AdminBtn type="submit" :busy="adding" :disabled="!newHandle.trim()">
          {{ t('admin.videos.addChannel') }}
        </AdminBtn>
      </form>
      <AdminMsg :text="addMessage" :error="addError" />

      <div class="overflow-x-auto rounded border border-primary/20">
        <table class="w-full text-left text-sm">
          <thead class="border-b border-primary/20 bg-background/40 text-text/80">
            <tr>
              <th class="px-3 py-2">{{ t('admin.videos.channels') }}</th>
              <th class="px-3 py-2 text-right">Vidéos</th>
              <th class="px-3 py-2">Dernière sync</th>
            </tr>
          </thead>
          <tbody>
            <tr v-if="channels.length === 0">
              <td colspan="3" class="px-3 py-4 text-center text-text/60">
                {{ loading ? t('admin.loading') : 'Aucune chaîne.' }}
              </td>
            </tr>
            <tr v-for="c in channels" :key="c.channelId" class="border-t border-primary/10">
              <td class="px-3 py-1.5">{{ c.channelName ?? c.channelId }}</td>
              <td class="px-3 py-1.5 text-right">{{ c.videoCount ?? 0 }}</td>
              <td class="px-3 py-1.5 text-xs">{{ formatAdminRelative(c.lastSync) }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </AdminSection>
  </div>
</template>

<script setup lang="ts">
import { onActivated, ref } from 'vue'
import { useAdminApi } from '~/composables/useAdminApi'
import { formatAdminRelative } from '~/utils/adminFormat'

const { t } = useI18n()
const { adminJson, errorOf } = useAdminApi()

type Channel = {
  channelId: string
  channelName?: string | null
  videoCount?: number | null
  lastSync?: string | null
}

const channels = ref<Channel[]>([])
const loading = ref(false)
const triggering = ref(false)
const triggerMessage = ref('')
const triggerError = ref(false)
const newHandle = ref('')
const adding = ref(false)
const addMessage = ref('')
const addError = ref(false)

async function load() {
  loading.value = true
  try {
    const r = await adminJson<{ youtube?: { channels?: Channel[] } }>('/api/admin/cron')
    if (r?.ok) channels.value = r.data?.youtube?.channels ?? []
  } finally {
    loading.value = false
  }
}

async function triggerSync() {
  triggerMessage.value = ''
  triggering.value = true
  try {
    const r = await adminJson('/api/admin/youtube/trigger', { method: 'POST' })
    if (!r) return
    triggerError.value = !r.ok
    triggerMessage.value = r.ok
      ? t('admin.videos.triggerSuccess')
      : errorOf(r, t('admin.videos.triggerError'))
    if (r.ok) await load()
  } catch {
    triggerError.value = true
    triggerMessage.value = t('admin.videos.triggerError')
  } finally {
    triggering.value = false
  }
}

async function addChannel() {
  const handle = newHandle.value.trim()
  if (!handle) return
  addMessage.value = ''
  adding.value = true
  try {
    const r = await adminJson('/api/admin/youtube/channels', { method: 'POST', json: { handle } })
    if (!r) return
    addError.value = !r.ok
    addMessage.value = r.ok
      ? t('admin.videos.addChannelSuccess')
      : errorOf(r, t('admin.videos.addChannelError'))
    if (r.ok) {
      newHandle.value = ''
      await load()
    }
  } catch {
    addError.value = true
    addMessage.value = t('admin.videos.addChannelError')
  } finally {
    adding.value = false
  }
}

onActivated(load)
</script>
