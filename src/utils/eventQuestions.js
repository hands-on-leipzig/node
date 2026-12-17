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

/** True when at least one team question of the form has no answer yet. */
export function formHasOpenQuestions(form, answers = form?.custom || {}) {
  return customQuestionColumns(form).some((field) => questionOpen(field, answers[field.field_key]))
}
