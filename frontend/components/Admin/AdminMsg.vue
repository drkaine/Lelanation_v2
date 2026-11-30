<template>
  <p v-if="text" class="text-sm" :class="error ? 'text-error' : 'text-success'">{{ text }}</p>
</template>

<script setup lang="ts">
defineProps<{ text: string | null | undefined; error?: boolean }>()
</script>
