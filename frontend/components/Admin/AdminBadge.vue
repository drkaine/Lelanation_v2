<template>
  <span class="inline-block rounded px-2 py-0.5 text-xs font-medium" :class="TONE[tone]">
    <slot />
  </span>
</template>

<script setup lang="ts">
type Tone = 'default' | 'ok' | 'warn' | 'error'

withDefaults(defineProps<{ tone?: Tone }>(), { tone: 'default' })

const TONE: Record<Tone, string> = {
  default: 'bg-text/10 text-text/70',
  ok: 'bg-success/20 text-success',
  warn: 'bg-warning/20 text-warning',
  error: 'bg-error/20 text-error',
}
</script>
