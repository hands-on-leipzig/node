<script setup>
/**
 * Fotoerlaubnis of one person (team member or coach): Offen / Liegt vor / Nicht erteilt.
 * Kept in FLOW; the parent saves on change.
 */
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import CustomSelect from '@/components/CustomSelect.vue'

const props = defineProps({
  /** `{ status: 'granted'|'denied', source, has_document }` or null (open) */
  consent: { type: Object, default: null },
  label: { type: String, default: '' },
  id: { type: String, default: '' },
  disabled: { type: Boolean, default: false },
  saving: { type: Boolean, default: false },
})

const emit = defineEmits(['change'])
const { t } = useI18n()

const options = computed(() => [
  { value: '', label: t('detail.photoConsentOpen') },
  { value: 'granted', label: t('detail.photoConsentGranted') },
  { value: 'denied', label: t('detail.photoConsentDenied') },
])

const hasDocument = computed(() => props.consent?.has_document === true)
const value = computed(() => props.consent?.status || '')

function onChange(next) {
  if (next === value.value) return
  emit('change', next === 'granted' || next === 'denied' ? next : null)
}
</script>

<template>
  <span
    class="photo-consent-field"
    :class="{
      'photo-consent-field--open': !consent,
      'photo-consent-field--denied': consent?.status === 'denied',
    }"
    :title="hasDocument ? t('detail.photoConsentDocument') : undefined"
  >
    <span class="photo-consent-field-sr">{{ t('detail.photoConsent') }}{{ label ? `: ${label}` : '' }}</span>
    <CustomSelect
      :id="id"
      :model-value="value"
      size="sm"
      class="detail-player-select-wrap"
      :options="options"
      :disabled="disabled || saving || hasDocument"
      @update:model-value="onChange"
    />
    <i v-if="hasDocument" class="bi bi-file-earmark-check" aria-hidden="true"></i>
  </span>
</template>

<style scoped>
.photo-consent-field {
  display: inline-flex;
  align-items: center;
  gap: 0.35rem;
  min-width: 9.5rem;
}
.photo-consent-field-sr {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip: rect(0 0 0 0);
  white-space: nowrap;
}
.photo-consent-field--open :deep(.custom-select-trigger),
.photo-consent-field--open :deep(button) {
  color: var(--color-text-muted);
}
.photo-consent-field--denied :deep(.custom-select-trigger),
.photo-consent-field--denied :deep(button) {
  color: var(--color-danger, #b91c1c);
}
</style>
