import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { answersChanged, formHasOpenQuestions, openQuestionCount } from './eventQuestions.js'

const form = {
  team: { people_count: 4 },
  columns: [
    { kind: 'meal' },
    { kind: 'custom', field_key: 'arrival', type: 'text' },
    { kind: 'custom', field_key: 'parking', type: 'boolean' },
  ],
  meals: { standard: 2, vegan: 1 },
  custom: { arrival: 'Freitag' },
}

describe('openQuestionCount', () => {
  it('counts open own questions and Essen as one', () => {
    assert.equal(openQuestionCount(form), 2)
  })
  it('is zero when everything is answered and the meals add up', () => {
    assert.equal(openQuestionCount(form, { arrival: 'Freitag', parking: false }, { standard: 3, vegan: 1 }), 0)
    assert.equal(formHasOpenQuestions(form, { arrival: 'Freitag', parking: false }, { standard: 3, vegan: 1 }), false)
  })
})

describe('answersChanged', () => {
  it('sees no change for the saved values', () => {
    assert.equal(answersChanged(form, { ...form.custom }, { ...form.meals }), false)
    assert.equal(answersChanged(form, { arrival: 'Freitag', parking: null }, { standard: 2, vegan: 1, vegetarisch: 0 }), false)
  })
  it('sees a changed answer or meal count', () => {
    assert.equal(answersChanged(form, { arrival: 'Samstag' }, { ...form.meals }), true)
    assert.equal(answersChanged(form, { ...form.custom }, { standard: 3, vegan: 1 }), true)
  })
})
