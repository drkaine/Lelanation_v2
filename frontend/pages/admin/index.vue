<template>
  <div class="admin-dashboard min-h-screen p-4 text-text">
    <div class="mx-auto w-full max-w-screen-2xl">
      <header class="mb-6 flex flex-wrap items-center justify-between gap-4">
        <h1 class="text-3xl font-bold text-text-accent">Admin</h1>
        <AdminBtn @click="logout">{{ t('admin.logout') }}</AdminBtn>
      </header>

      <nav class="mb-6 border-b border-primary/30 pb-2">
        <select
          v-model="activeTab"
          class="w-full rounded border border-primary/30 bg-background px-3 py-2 text-sm text-text sm:hidden"
          aria-label="Onglet admin"
        >
          <option v-for="tab in ADMIN_TABS" :key="tab" :value="tab">
            {{ t(`admin.tabs.${tab}`) }}
          </option>
        </select>
        <div class="hidden flex-wrap gap-2 sm:flex">
          <button
            v-for="tab in ADMIN_TABS"
            :key="tab"
            type="button"
            :class="[
              'rounded px-4 py-2 text-sm font-medium transition-colors',
              activeTab === tab
                ? 'bg-accent text-background'
                : 'bg-chrome text-text/80 hover:bg-primary/20 hover:text-text',
            ]"
            @click="activeTab = tab"
          >
            {{ t(`admin.tabs.${tab}`) }}
          </button>
        </div>
      </nav>

      <ClientOnly>
        <KeepAlive>
          <component :is="TAB_COMPONENTS[activeTab]" :key="activeTab" />
        </KeepAlive>
      </ClientOnly>
    </div>
  </div>
</template>

<script setup lang="ts">
import { onMounted, ref, watch } from 'vue'
import { useAdminAuth } from '~/composables/useAdminAuth'
import { ADMIN_TABS, resolveAdminTab, type AdminTab } from '~/utils/adminTabs'
import AdminBuildEngagementTab from '~/components/Admin/BuildEngagementTab.vue'
import AdminCollectStatsTab from '~/components/Admin/CollectStatsTab.vue'
import AdminContactTab from '~/components/Admin/ContactTab.vue'
import AdminDataTab from '~/components/Admin/DataTab.vue'
import AdminLogsTab from '~/components/Admin/LogsTab.vue'
import AdminMonitoringTab from '~/components/Admin/MonitoringTab.vue'
import AdminPollerTab from '~/components/Admin/PollerTab.vue'
import AdminPurgeTab from '~/components/Admin/PurgeTab.vue'
import AdminVideosTab from '~/components/Admin/VideosTab.vue'

definePageMeta({ layout: false })

const TAB_COMPONENTS: Record<AdminTab, unknown> = {
  monitoring: AdminMonitoringTab,
  poller: AdminPollerTab,
  stats: AdminCollectStatsTab,
  data: AdminDataTab,
  logs: AdminLogsTab,
  buildEngagement: AdminBuildEngagementTab,
  contact: AdminContactTab,
  videos: AdminVideosTab,
  purge: AdminPurgeTab,
}

const { t } = useI18n()
const localePath = useLocalePath()
const route = useRoute()
const { clearAuth, checkLoggedIn } = useAdminAuth()

const activeTab = ref<AdminTab>(resolveAdminTab(route.query.tab))

async function logout() {
  clearAuth()
  await navigateTo(localePath('/admin/login'))
}

onMounted(async () => {
  if (!checkLoggedIn()) await navigateTo(localePath('/admin/login'))
})

// Onglet ↔ URL (rafraîchissement et précédent/suivant)
watch(activeTab, tab => {
  if (route.query.tab !== tab) {
    navigateTo({ path: route.path, query: { ...route.query, tab } }, { replace: true })
  }
})
watch(
  () => route.query.tab,
  tab => {
    activeTab.value = resolveAdminTab(tab)
  }
)
</script>
