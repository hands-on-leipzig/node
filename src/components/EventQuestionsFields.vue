<script setup>
/**
 * Questions of the regional partner to the whole team (FLOW public team form): Essen as counts per
 * option, plus the partner's own questions (text, number, choice, yes/no). One answer per team.
 */
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import GlassInput from '@hands-on/glass/input'
import CustomSelect from '@/components/CustomSelect.vue'
import { saveTeamForm } from '@/services/flowPublicForm'
import {
  answersChanged,
  customQuestionColumns,
  formAsksMeal,
  formHasQuestions,
  mealOpen,
  mealSum,
  openQuestionCount,
  questionKind,
  questionOpen,
} from '@/utils/eventQuestions'

const props = defineProps({
  slug: { type: String, required: true },
  email: { type: String, required: true },
  formToken: { type: String, default: '' },
  form: { type: Object, required: true },
  participantHref: { type: String, default: '' },
  /** Name the team above the questions (when a page lists several teams). */
  showTeam: { type: Boolean, default: true },
  /** Answers can no longer be changed (deadline passed, team deregistered). */
  disabled: { type: Boolean, default: false },
})

const emit = defineEmits(['saved'])
const { t } = useI18n()

const meals = ref({})
const custom = ref({})
const saving = ref(false)
const error = ref('')
const saved = ref(false)

const uid = `eq-${Math.random().toString(36).slice(2, 8)}`
const customColumns = computed(() => customQuestionColumns(props.form))
const hasMeal = computed(() => formAsksMeal(props.form))
const hasQuestions = computed(() => formHasQuestions(props.form))
const mealOptions = computed(() => props.form?.meal_options || [])
const peopleCount = computed(() => {
  const n = props.form?.team?.people_count
  return n == null ? null : Number(n)
})
const mealTotal = computed(() => mealSum(meals.value))
const mealMismatch = computed(() => mealOpen(props.form, meals.value))
const mealOver = computed(() => peopleCount.value != null && mealTotal.value > peopleCount.value)
const mealPercent = computed(() => {
  if (!peopleCount.value) return mealTotal.value > 0 ? 100 : 0
  return Math.min(100, Math.round((mealTotal.value / peopleCount.value) * 100))
})
const openCount = computed(() => openQuestionCount(props.form, custom.value, meals.value))
const dirty = computed(() => answersChanged(props.form, custom.value, meals.value))
const canSave = computed(() => !props.disabled && !saving.value && dirty.value && !mealMismatch.value)

watch(() => props.form, (form) => {
  meals.value = { ...(form?.meals || {}) }
  custom.value = { ...(form?.custom || {}) }
  error.value = ''
}, { immediate: true })

watch([custom, meals], () => {
  if (dirty.value) saved.value = false
}, { deep: true })

function mealValue(key) {
  return Number(meals.value[key]) || 0
}

function setMeal(key, raw) {
  const n = Number.parseInt(raw, 10)
  meals.value = { ...meals.value, [key]: Number.isFinite(n) && n >= 0 ? n : 0 }
}

function stepMeal(key, delta) {
  setMeal(key, mealValue(key) + delta)
}

function setCustom(key, value) {
  custom.value = { ...custom.value, [key]: value }
}

function onNumber(key, raw) {
  setCustom(key, raw === '' || raw === null ? null : Number(raw))
}

function onText(key, raw) {
  setCustom(key, raw ? raw : null)
}

/** Yes / No; choosing the active one again clears the answer. */
function toggleBool(key, value) {
  setCustom(key, custom.value[key] === value ? null : value)
}

function isOpen(field) {
  return questionOpen(field, custom.value[field.field_key])
}

function selectOptions(field) {
  return (field.options || []).map((option) => ({ value: option.value, label: option.label }))
}

async function submit() {
  if (!canSave.value || !props.form?.team?.id) return
  saving.value = true
  error.value = ''
  saved.value = false
  try {
    const next = await saveTeamForm(
      props.slug,
      props.email,
      props.form.team.id,
      hasMeal.value ? meals.value : undefined,
      custom.value,
      props.formToken,
    )
    if (next) emit('saved', next)
    saved.value = true
  } catch (e) {
    error.value = e?.response?.data?.error || e?.message || t('errors.loadFailed')
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <form v-if="hasQuestions" class="eq" :aria-busy="saving" @submit.prevent="submit">
    <header class="eq-head">
      <p v-if="showTeam && form.team?.name" class="eq-team">
        {{ form.team.name }}
        <span v-if="form.team.team_number_hot != null" class="eq-team-ref">{{ form.team.team_number_hot }}</span>
      </p>
      <span class="eq-status" :class="openCount ? 'eq-status--open' : 'eq-status--done'" role="status">
        <span v-if="openCount" class="eq-dot" aria-hidden="true"></span>
        <i v-else class="bi bi-check-circle-fill" aria-hidden="true"></i>
        {{ openCount ? t('detail.eventQuestionsOpenCount', { count: openCount }, openCount) : t('detail.eventQuestionsFilled') }}
      </span>
    </header>

    <fieldset v-if="hasMeal" class="eq-card" :disabled="disabled">
      <legend class="eq-card-title">
        {{ t('detail.eventQuestionsMealTitle') }}
        <span v-if="mealMismatch" class="eq-dot" :title="t('teamDetail.tabAttention')"></span>
      </legend>
      <p class="eq-sub">
        {{ peopleCount != null
          ? t('detail.eventQuestionsMealHint', { people: peopleCount }, peopleCount)
          : t('detail.eventQuestionsMealHintNoCount') }}
      </p>
      <ul class="eq-meals">
        <li v-for="option in mealOptions" :key="option.value" class="eq-meal">
          <label class="eq-meal-label" :for="`${uid}-meal-${option.value}`">{{ option.label }}</label>
          <div class="eq-stepper">
            <button
              type="button"
              class="glass-btn-icon"
              :aria-label="t('detail.eventQuestionsLess', { option: option.label })"
              :disabled="disabled || mealValue(option.value) <= 0"
              @click="stepMeal(option.value, -1)"
            >
              <i class="bi bi-dash-lg" aria-hidden="true"></i>
            </button>
            <input
              :id="`${uid}-meal-${option.value}`"
              type="number"
              min="0"
              inputmode="numeric"
              class="eq-stepper-input"
              :value="mealValue(option.value)"
              :disabled="disabled"
              @input="setMeal(option.value, $event.target.value)"
              @focus="$event.target.select()"
            >
            <button
              type="button"
              class="glass-btn-icon"
              :aria-label="t('detail.eventQuestionsMore', { option: option.label })"
              :disabled="disabled"
              @click="stepMeal(option.value, 1)"
            >
              <i class="bi bi-plus-lg" aria-hidden="true"></i>
            </button>
          </div>
        </li>
      </ul>
      <div
        v-if="peopleCount != null"
        class="eq-progress"
        :class="{ 'eq-progress--done': !mealMismatch, 'eq-progress--over': mealOver }"
      >
        <span class="eq-progress-bar" aria-hidden="true"><span :style="{ width: `${mealPercent}%` }"></span></span>
        <span class="eq-progress-text">
          <i v-if="!mealMismatch" class="bi bi-check-lg" aria-hidden="true"></i>
          {{ t('detail.eventQuestionsMealSum', { sum: mealTotal, people: peopleCount }) }}
        </span>
      </div>
    </fieldset>

    <div v-if="customColumns.length" class="eq-card eq-list">
      <div v-for="field in customColumns" :key="field.field_key" class="eq-row">
        <component
          :is="questionKind(field) === 'boolean' ? 'span' : 'label'"
          :id="`${uid}-label-${field.field_key}`"
          class="eq-label"
          :for="questionKind(field) === 'boolean' ? undefined : `${uid}-${field.field_key}`"
        >
          {{ field.label }}
          <span v-if="isOpen(field)" class="eq-dot" :title="t('teamDetail.tabAttention')"></span>
        </component>
        <div class="eq-control">
          <div
            v-if="questionKind(field) === 'boolean'"
            class="glass-segment eq-segment"
            role="group"
            :aria-labelledby="`${uid}-label-${field.field_key}`"
          >
            <button
              v-for="choice in [true, false]"
              :key="String(choice)"
              type="button"
              class="glass-segment__btn"
              :class="{ 'glass-segment__btn--active': custom[field.field_key] === choice }"
              :aria-pressed="custom[field.field_key] === choice"
              :disabled="disabled"
              @click="toggleBool(field.field_key, choice)"
            >
              {{ choice ? t('enroll.yes') : t('enroll.no') }}
            </button>
          </div>
          <CustomSelect
            v-else-if="questionKind(field) === 'select'"
            :id="`${uid}-${field.field_key}`"
            :model-value="custom[field.field_key] ?? ''"
            size="sm"
            :options="selectOptions(field)"
            :placeholder="t('detail.chooseOption')"
            :disabled="disabled"
            @update:model-value="setCustom(field.field_key, $event || null)"
          />
          <GlassInput
            v-else-if="questionKind(field) === 'number'"
            :id="`${uid}-${field.field_key}`"
            type="number"
            size="sm"
            inputmode="decimal"
            :model-value="custom[field.field_key] ?? ''"
            :disabled="disabled"
            @update:model-value="onNumber(field.field_key, $event)"
          />
          <GlassInput
            v-else
            :id="`${uid}-${field.field_key}`"
            size="sm"
            :model-value="custom[field.field_key] ?? ''"
            :disabled="disabled"
            @update:model-value="onText(field.field_key, $event)"
          />
        </div>
      </div>
    </div>

    <footer class="eq-actions">
      <button type="submit" class="glass-btn-accent glass-btn--sm" :disabled="!canSave">
        <i v-if="saving" class="bi bi-arrow-repeat eq-spin" aria-hidden="true"></i>
        {{ saving ? t('detail.eventQuestionsSaving') : t('detail.eventQuestionsSave') }}
      </button>
      <p v-if="error" class="eq-feedback eq-feedback--error" role="alert">
        <i class="bi bi-exclamation-circle" aria-hidden="true"></i>{{ error }}
      </p>
      <p v-else-if="disabled" class="eq-feedback">{{ t('detail.eventQuestionsLocked') }}</p>
      <p v-else-if="dirty && mealMismatch" class="eq-feedback eq-feedback--error">
        {{ t('detail.eventQuestionsMealFix', { people: peopleCount ?? '—' }) }}
      </p>
      <p v-else-if="saved && !dirty" class="eq-feedback eq-feedback--ok" role="status">
        <i class="bi bi-check-lg" aria-hidden="true"></i>{{ t('detail.eventQuestionsSaved') }}
      </p>
      <RouterLink v-if="participantHref" class="glass-btn-text glass-btn--sm eq-actions-link" :to="participantHref">
        {{ t('detail.eventEntryParticipants') }}
        <i class="bi bi-arrow-right" aria-hidden="true"></i>
      </RouterLink>
    </footer>
  </form>
</template>

<style scoped>
.eq {
  display: flex;
  flex-direction: column;
  gap: 1rem;
}

/* Head: team (when several) + how much is still open */
.eq-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem 1rem;
}
.eq-team {
  margin: 0;
  font-weight: 700;
  color: var(--color-text);
}
.eq-team-ref {
  margin-left: 0.35rem;
  font-weight: 500;
  color: var(--color-text-muted);
}
.eq-status {
  display: inline-flex;
  align-items: center;
  gap: 0.4rem;
  padding: 0.25rem 0.7rem;
  border-radius: 999px;
  font-size: var(--text-sm);
  font-weight: 600;
}
.eq-status--open {
  background: color-mix(in srgb, #ef4444 10%, transparent);
  color: var(--color-danger, #dc2626);
}
.eq-status--done {
  background: color-mix(in srgb, var(--color-success, #16a34a) 12%, transparent);
  color: var(--color-success, #16a34a);
}

/* Same red dot as the tabs */
.eq-dot {
  display: inline-block;
  flex-shrink: 0;
  width: 0.5rem;
  height: 0.5rem;
  border-radius: 999px;
  background: #ef4444;
}

/* Cards */
.eq-card {
  margin: 0;
  padding: 1rem 1.1rem;
  min-width: 0;
  border: 1px solid var(--liquid-border, var(--color-border));
  border-radius: var(--radius-lg);
  background: var(--liquid-tile-bg-inner, var(--color-bg-muted));
  box-shadow: var(--shadow-sm);
}
.eq-card-title {
  display: inline-flex;
  align-items: center;
  gap: 0.45rem;
  float: left;
  width: 100%;
  margin: 0 0 0.2rem;
  padding: 0;
  font-weight: 700;
  font-size: var(--text-base);
  color: var(--color-text);
}
.eq-card-title + * {
  clear: both;
}
.eq-sub {
  margin: 0 0 0.75rem;
  font-size: var(--text-sm);
  color: var(--color-text-muted);
}

/* Essen */
.eq-meals {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(14rem, 1fr));
  gap: 0.5rem 1.25rem;
  margin: 0;
  padding: 0;
  list-style: none;
}
.eq-meal {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  min-height: 2.5rem;
}
.eq-meal-label {
  font-size: var(--text-sm);
  color: var(--color-text);
}
.eq-stepper {
  display: inline-flex;
  align-items: center;
  gap: 0.15rem;
  padding: 0.15rem;
  border: 1px solid var(--color-border);
  border-radius: var(--radius);
  background: var(--color-bg, transparent);
}
.eq-stepper .glass-btn-icon {
  width: 2rem;
  height: 2rem;
}
.eq-stepper-input {
  width: 2.75rem;
  padding: 0.25rem 0;
  border: 0;
  background: transparent;
  font: inherit;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  text-align: center;
  color: var(--color-text);
  -moz-appearance: textfield;
  appearance: textfield;
}
.eq-stepper-input::-webkit-outer-spin-button,
.eq-stepper-input::-webkit-inner-spin-button {
  -webkit-appearance: none;
  margin: 0;
}
.eq-stepper-input:focus-visible {
  outline: 2px solid var(--color-accent);
  outline-offset: 1px;
  border-radius: 6px;
}
.eq-progress {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  margin-top: 0.9rem;
}
.eq-progress-bar {
  position: relative;
  flex: 1;
  height: 0.4rem;
  overflow: hidden;
  border-radius: 999px;
  background: var(--color-bg-muted, rgba(0, 0, 0, 0.06));
}
.eq-progress-bar > span {
  position: absolute;
  inset: 0 auto 0 0;
  border-radius: inherit;
  background: var(--color-accent);
  transition: width 0.2s ease, background 0.2s ease;
}
.eq-progress--done .eq-progress-bar > span {
  background: var(--color-success, #16a34a);
}
.eq-progress--over .eq-progress-bar > span {
  background: var(--color-danger, #dc2626);
}
.eq-progress-text {
  display: inline-flex;
  align-items: center;
  gap: 0.25rem;
  font-size: var(--text-sm);
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  color: var(--color-text-muted);
  white-space: nowrap;
}
.eq-progress--done .eq-progress-text {
  color: var(--color-success, #16a34a);
}
.eq-progress--over .eq-progress-text {
  color: var(--color-danger, #dc2626);
}

/* Own questions: label left, answer right; stacked on phones */
.eq-list {
  padding-top: 0.25rem;
  padding-bottom: 0.25rem;
}
.eq-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(12rem, 18rem);
  align-items: center;
  gap: 0.5rem 1.25rem;
  padding: 0.75rem 0;
}
.eq-row + .eq-row {
  border-top: 1px solid var(--color-border);
}
.eq-label {
  display: inline-flex;
  align-items: center;
  gap: 0.45rem;
  font-size: var(--text-sm);
  font-weight: 600;
  color: var(--color-text);
  line-height: 1.35;
}
.eq-control {
  min-width: 0;
}
.eq-segment {
  display: flex;
  width: 100%;
}
.eq-segment .glass-segment__btn {
  flex: 1;
  min-height: 2.25rem;
  font-weight: 600;
}
.eq-segment .glass-segment__btn:disabled {
  cursor: not-allowed;
  opacity: 0.6;
}

/* Save */
.eq-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.5rem 1rem;
}
.eq-actions .glass-btn-accent:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}
.eq-actions-link {
  margin-left: auto;
}
.eq-feedback {
  display: inline-flex;
  align-items: center;
  gap: 0.35rem;
  margin: 0;
  font-size: var(--text-sm);
  color: var(--color-text-muted);
}
.eq-feedback--ok {
  color: var(--color-success, #16a34a);
  font-weight: 600;
}
.eq-feedback--error {
  color: var(--color-danger, #dc2626);
}
.eq-spin {
  animation: eq-spin 0.8s linear infinite;
}
@keyframes eq-spin {
  to { transform: rotate(360deg); }
}

@media (max-width: 640px) {
  .eq-card {
    padding: 0.85rem 0.9rem;
  }
  .eq-row {
    grid-template-columns: minmax(0, 1fr);
    gap: 0.45rem;
  }
  .eq-meals {
    grid-template-columns: minmax(0, 1fr);
  }
  .eq-actions .glass-btn-accent {
    flex: 1 1 100%;
  }
  .eq-actions-link {
    margin-left: 0;
  }
}

@media (prefers-reduced-motion: reduce) {
  .eq-progress-bar > span {
    transition: none;
  }
}
</style>
