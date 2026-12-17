import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { consentFormForTeam, formsForTeam, hasAttention, teamTabAttention } from './teamAttention.js'

const player = (firstname) => ({ firstname, name: 'Beispiel', gender: 'F', birthday: '2014-05-02' })
const team = {
  ref: 'T-1',
  label: 'Robo Rangers',
  players: [player('Lea'), player('Mia')],
  playersComplete: true,
  delivery_adr: 7,
}
const form = (persons, extra = {}) => ({ team: { id: 1, team_number_hot: 'T-1' }, persons, ...extra })

describe('teamTabAttention', () => {
  it('has no dot when everything is done', () => {
    const att = teamTabAttention(team, [form([{ key: 'a', photo_consent: { status: 'granted' } }])])
    assert.deepEqual(att, { team: false, event: false, billing: false })
    assert.equal(hasAttention(att), false)
  })

  it('marks the team tab for an open Fotoerlaubnis, also of a coach', () => {
    const att = teamTabAttention(team, [form([{ key: 'c:coach@x.de', kind: 'coach', photo_consent: null }])])
    assert.equal(att.team, true)
    assert.equal(hasAttention(att), true)
  })

  it('ignores open consents once answers are locked, and team data gaps once team data is locked', () => {
    const locked = { ...team, answersLocked: true, teamDataLocked: true, players: [] }
    assert.equal(teamTabAttention(locked, [form([{ key: 'a', photo_consent: null }])]).team, false)
  })

  it('marks the team tab for missing team data and an unconfirmed list', () => {
    assert.equal(teamTabAttention({ ...team, players: [player('Lea')] }).team, true)
    assert.equal(teamTabAttention({ ...team, playersComplete: false }).team, true)
    assert.equal(teamTabAttention({ ...team, players: [player('Lea'), { firstname: 'Mia' }] }).team, true)
  })

  it('uses the players being edited on the page', () => {
    assert.equal(teamTabAttention(team, [], { players: [player('Lea')] }).team, true)
  })

  it('marks billing without a delivery address', () => {
    assert.equal(teamTabAttention({ ...team, delivery_adr: null }).billing, true)
  })

  it('shows nothing for a cancelled team', () => {
    const att = teamTabAttention({ ...team, delivery_adr: null, players: [], status_team: 3 })
    assert.equal(hasAttention(att), false)
  })
})

describe('formsForTeam / consentFormForTeam', () => {
  const other = { team: { id: 2, team_number_hot: 'T-2' }, persons: [] }
  it('picks the form of this team by number', () => {
    assert.deepEqual(formsForTeam(team, [other, form([])]).map((f) => f.team.id), [1])
    assert.equal(consentFormForTeam(team, [other])?.team?.id, undefined)
  })
  it('keeps all forms when none matches, but lends no people', () => {
    assert.equal(formsForTeam(team, [other]).length, 1)
    assert.equal(consentFormForTeam(team, [other]), null)
  })
})
