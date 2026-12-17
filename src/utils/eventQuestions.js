/** Questions the regional partner asks the whole team (FLOW public team form, kind "custom"). */
export function customQuestionColumns(form) {
  return (form?.columns || []).filter((column) => column.kind === 'custom')
}

export function questionKind(field) {
  return field.type || field.editor || 'text'
}

export function questionOpen(field, value) {
  const kind = questionKind(field)
  if (kind === 'boolean') return value !== true && value !== false
  if (kind === 'number') return value === null || value === undefined || value === ''
  return value == null || String(value).trim() === ''
}

/** Essen is asked as a count per option for the whole team (coaches included). */
export function formAsksMeal(form) {
  return (form?.columns || []).some((column) => column.kind === 'meal')
}

export function mealSum(meals) {
  return Object.values(meals || {}).reduce((sum, value) => sum + (Number(value) || 0), 0)
}

/** Meal counts do not add up to the people of the team yet. */
export function mealOpen(form, meals = form?.meals || {}) {
  const people = form?.team?.people_count
  return formAsksMeal(form) && people != null && mealSum(meals) !== Number(people)
}

/** True when Essen or a team question of the form has no (complete) answer yet. */
export function formHasOpenQuestions(form, answers = form?.custom || {}, meals = form?.meals || {}) {
  return mealOpen(form, meals)
    || customQuestionColumns(form).some((field) => questionOpen(field, answers[field.field_key]))
}

/** The form asks the team anything at all (Essen or own questions). */
export function formHasQuestions(form) {
  return formAsksMeal(form) || customQuestionColumns(form).length > 0
}

/** How many questions still need an answer; Essen counts as one question. */
export function openQuestionCount(form, answers = form?.custom || {}, meals = form?.meals || {}) {
  const custom = customQuestionColumns(form).filter((field) => questionOpen(field, answers[field.field_key])).length
  return custom + (mealOpen(form, meals) ? 1 : 0)
}

/** Answers or meal counts differ from what is saved in FLOW. */
export function answersChanged(form, answers = {}, meals = {}) {
  const same = (a, b) => (a ?? null) === (b ?? null)
  const savedAnswers = form?.custom || {}
  const savedMeals = form?.meals || {}
  const customKeys = customQuestionColumns(form).map((field) => field.field_key)
  if (customKeys.some((key) => !same(answers[key], savedAnswers[key]))) return true
  const mealKeys = new Set([...Object.keys(savedMeals), ...Object.keys(meals)])
  return [...mealKeys].some((key) => (Number(meals[key]) || 0) !== (Number(savedMeals[key]) || 0))
}
