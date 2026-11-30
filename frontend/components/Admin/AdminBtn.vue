<template>
  <button
    :type="type"
    :disabled="disabled || busy"
    class="rounded font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50"
    :class="[SIZE[size], VARIANT[variant]]"
  >
    <template v-if="busy">…</template>
    <slot v-else />
  </button>
</template>

<script setup lang="ts">
type Variant = 'primary' | 'secondary' | 'danger'
type Size = 'sm' | 'md'

withDefaults(
  defineProps<{
    variant?: Variant
    size?: Size
    busy?: boolean
    disabled?: boolean
    type?: 'button' | 'submit'
  }>(),
  { variant: 'secondary', size: 'md', busy: false, disabled: false, type: 'button' }
)

const SIZE: Record<Size, string> = {
  sm: 'px-2 py-1 text-xs',
  md: 'px-3 py-1.5 text-sm',
}
const VARIANT: Record<Variant, string> = {
  primary: 'bg-accent text-background hover:opacity-90',
  secondary: 'border border-primary/40 bg-chrome text-text hover:bg-primary/20',
  danger: 'border border-error/50 text-error hover:bg-error/20',
}
</script>
