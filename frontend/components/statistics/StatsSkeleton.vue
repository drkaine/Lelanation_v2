<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { statsSkeletonLayout, type StatsSkeletonVariant } from '~/utils/statistics/statsSkeleton'

const props = withDefaults(defineProps<{ variant?: StatsSkeletonVariant; count?: number }>(), {
  variant: 'table',
  count: 8,
})
const { t } = useI18n()
const layout = computed(() => statsSkeletonLayout(props.variant, props.count))
</script>

<template>
  <div role="status" aria-busy="true" class="w-full py-2">
    <span class="sr-only">{{ t('statisticsPage.loading') }}</span>
    <div v-if="variant === 'chart'" class="flex h-40 items-end gap-1" aria-hidden="true">
      <div
        v-for="(h, i) in layout.bars"
        :key="i"
        class="flex-1 animate-pulse rounded-t bg-text-secondary/20"
        :style="{ height: `${h}%` }"
      />
    </div>
    <div v-else class="flex flex-col gap-2" aria-hidden="true">
      <div v-for="(row, r) in layout.rows" :key="r" class="flex gap-3">
        <div v-for="(w, c) in row" :key="c" class="flex-1">
          <div class="h-4 animate-pulse rounded bg-text-secondary/20" :style="{ width: `${w}%` }" />
        </div>
      </div>
    </div>
  </div>
</template>
