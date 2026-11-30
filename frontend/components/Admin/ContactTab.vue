<template>
  <div class="space-y-6">
    <AdminSection :title="t('admin.contact.title')">
      <template #actions>
        <AdminBtn :busy="loading" @click="load">Rafraîchir</AdminBtn>
      </template>
      <p v-if="error" class="text-sm text-error">{{ error }}</p>
      <p v-else-if="loading && !byCategory" class="text-text/70">{{ t('admin.loading') }}</p>
      <p v-else-if="isEmpty" class="text-text/70">{{ t('admin.contact.empty') }}</p>
      <template v-else>
        <div v-for="type in CONTACT_TYPES" :key="type">
          <template v-if="byCategory?.[type]?.length">
            <h3 class="mb-2 text-sm font-semibold capitalize text-text">
              {{ type }} ({{ byCategory[type].length }})
            </h3>
            <ul class="space-y-2">
              <li
                v-for="(entry, idx) in byCategory[type]"
                :key="`${type}-${idx}`"
                class="flex flex-wrap items-start justify-between gap-2 rounded border border-primary/20 bg-background/30 p-3"
              >
                <div class="min-w-0 flex-1 text-sm">
                  <span class="font-medium text-text">{{ entry.name }}</span>
                  <span v-if="entry.contact" class="ml-2 text-text/70">· {{ entry.contact }}</span>
                  <p class="mt-1 whitespace-pre-line text-text/80">{{ entry.message }}</p>
                  <p class="mt-1 text-xs text-text/60">{{ entry.date }}</p>
                </div>
                <AdminBtn
                  variant="danger"
                  size="sm"
                  :busy="deleting === `${type}-${idx}`"
                  @click="remove(type, idx)"
                >
                  {{ t('admin.contact.delete') }}
                </AdminBtn>
              </li>
            </ul>
          </template>
        </div>
      </template>
    </AdminSection>
  </div>
</template>

<script setup lang="ts">
import { computed, onActivated, ref } from 'vue'
import { useAdminApi } from '~/composables/useAdminApi'

const { t } = useI18n()
const { adminJson, adminFetch } = useAdminApi()

const CONTACT_TYPES = ['suggestion', 'bug', 'reclamation', 'autre'] as const
type ContactType = (typeof CONTACT_TYPES)[number]
type ContactEntry = { name: string; message: string; date: string; contact?: string }

const byCategory = ref<Record<ContactType, ContactEntry[]> | null>(null)
const loading = ref(false)
const error = ref<string | null>(null)
const deleting = ref<string | null>(null)
const isEmpty = computed(() => CONTACT_TYPES.every(k => !byCategory.value?.[k]?.length))

async function load() {
  loading.value = true
  try {
    const r = await adminJson<Record<ContactType, ContactEntry[]>>('/api/admin/contact')
    if (!r) return
    error.value = r.ok ? null : t('admin.login.error')
    if (r.ok) byCategory.value = r.data
  } catch {
    error.value = t('admin.login.error')
  } finally {
    loading.value = false
  }
}

async function remove(type: ContactType, index: number) {
  if (!window.confirm(t('admin.contact.delete') + ' ?')) return
  deleting.value = `${type}-${index}`
  try {
    const res = await adminFetch(`/api/admin/contact/${type}/${index}`, { method: 'DELETE' })
    if (res?.ok) await load()
  } finally {
    deleting.value = null
  }
}

onActivated(load)
</script>
