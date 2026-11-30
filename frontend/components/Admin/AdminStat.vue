<template>
  <div class="rounded border bg-background/30 p-3" :class="TONE_BORDER[tone]">
    <div class="font-bold" :class="[small ? 'text-base' : 'text-xl', TONE_TEXT[tone]]">
      {{ value ?? '—' }}
    </div>
    <div class="text-xs text-text/70">{{ label }}</div>
  </div>
</template>

<script setup lang="ts">
type Tone = 'default' | 'ok' | 'warn' | 'error'

withDefaults(
  defineProps<{
    value: string | number | null | undefined
    label: string
    tone?: Tone
    small?: boolean
  }>(),
  { tone: 'default', small: false }
)

const TONE_BORDER: Record<Tone, string> = {
  default: 'border-primary/20',
  ok: 'border-success/40',
  warn: 'border-warning/50',
  error: 'border-error/50',
}
const TONE_TEXT: Record<Tone, string> = {
  default: 'text-text',
  ok: 'text-success',
  warn: 'text-warning',
  error: 'text-error',
}
</script>
