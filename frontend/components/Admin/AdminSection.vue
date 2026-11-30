<template>
  <section class="rounded-lg border border-primary/30 bg-surface/30">
    <header
      class="flex flex-wrap items-center justify-between gap-3 p-4"
      :class="{ 'cursor-pointer select-none': collapsible }"
      @click="collapsible && (open = !open)"
    >
      <div class="min-w-0">
        <h2 class="text-lg font-semibold text-text">
          <span v-if="collapsible" class="mr-1 inline-block w-4 text-text/60">{{
            open ? '▾' : '▸'
          }}</span>
          {{ title }}
        </h2>
        <p v-if="subtitle" class="mt-1 text-xs text-text/70">{{ subtitle }}</p>
      </div>
      <div v-if="$slots.actions" class="flex flex-wrap items-center gap-2" @click.stop>
        <slot name="actions" />
      </div>
    </header>
    <div v-show="open" class="space-y-4 border-t border-primary/20 p-4">
      <slot />
    </div>
  </section>
</template>

<script setup lang="ts">
import { ref } from 'vue'

const props = withDefaults(
  defineProps<{ title: string; subtitle?: string; collapsible?: boolean; defaultOpen?: boolean }>(),
  { subtitle: undefined, collapsible: false, defaultOpen: true }
)
const open = ref(props.collapsible ? props.defaultOpen : true)
</script>
