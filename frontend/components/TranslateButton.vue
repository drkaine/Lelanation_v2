<template>
  <div class="translate-button">
    <button
      type="button"
      class="ui-build-card-button translate-button__btn"
      :class="{ 'is-active': translated }"
      :disabled="loading"
      :aria-pressed="translated"
      @click.stop="emit('toggle')"
    >
      {{ label }}
    </button>
    <span v-if="translated" class="translate-button__hint">
      {{ t('userTextTranslation.automatic') }}
    </span>
    <span v-if="error" class="translate-button__error" role="alert">
      {{ t('userTextTranslation.unavailable') }}
    </span>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'

const props = defineProps<{
  translated: boolean
  loading: boolean
  error: boolean
}>()

const emit = defineEmits<{ toggle: [] }>()

const { t } = useI18n()

const label = computed(() => {
  if (props.loading) return t('userTextTranslation.loading')
  return props.translated
    ? t('userTextTranslation.showOriginal')
    : t('userTextTranslation.translate')
})
</script>

<style scoped>
.translate-button {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.5rem;
  pointer-events: auto;
}

.translate-button__btn {
  padding: 0.25rem 0.7rem;
  font-size: 0.75rem;
  font-weight: 700;
}

.translate-button__btn:disabled {
  cursor: progress;
  opacity: 0.7;
}

.translate-button__hint {
  font-size: 0.7rem;
  color: rgba(255, 255, 255, 0.6);
}

.translate-button__error {
  font-size: 0.75rem;
  color: rgb(252, 165, 165);
}
</style>
