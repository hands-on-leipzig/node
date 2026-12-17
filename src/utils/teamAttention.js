/**
 * Red dots of a team: which tabs of the team page still need the coach (Team, Event,
 * Rechnung & Versand). The team page and the main navigation use this one rule, so a dot on a
 * tab always shows on the team in the navigation as well.
 */
import { isTeklaCancelled } from './enrollmentDisplay.js'
import { formHasOpenQuestions } from './eventQuestions.js'
import { formatOverviewAddress } from './formatOverviewAddress.js'
import { consentPersonsByKey } from './photoConsent.js'
import { describeTeamDataGaps } from './teamDataGaps.js'

/**
 * FLOW forms of this team. The coach's forms of an event are matched by team number; with no
 * match (no number yet) all of them are kept, as the team page did before.
 *
 * @param {object|null} team DRAHT team card
 * @param {Array<object>} forms FLOW forms of the coach for the team's event
 */
export function formsForTeam(team, forms) {
  const list = Array.isArray(forms) ? forms : []
  const ref = String(team?.ref ?? '')
  const matching = list.filter((form) => ref === '' || String(form?.team?.team_number_hot ?? '') === ref)
  return matching.length ? matching : list
}

/** The one FLOW form of exactly this team (its people and their Fotoerlaubnis), or null. */
export function consentFormForTeam(team, forms) {
  const list = Array.isArray(forms) ? forms : []
  const ref = String(team?.ref ?? '')
  if (ref !== '') return list.find((form) => String(form?.team?.team_number_hot ?? '') === ref) || null
  return list.length === 1 ? list[0] : null
}

export function cardHasDeliveryAddress(card) {
  if (!card) return false
  if (card.shipmentSchedule?.hasDeliveryAddress === false) return false
  if (Number(card.delivery_adr) > 0) return true
  const addr = card.overview?.delivery_address
  return !!(addr && formatOverviewAddress(addr, 'de'))
}

/** Team data gaps the coach still has to fill (same lines the team page lists). */
export function teamDataHasGaps(team, players = team?.players) {
  const gaps = describeTeamDataGaps(team?.label, players)
  if (gaps.placeholderName || gaps.tooFew || gaps.players.length) return true
  const confirms = !!team && Object.prototype.hasOwnProperty.call(team, 'playersComplete')
  return confirms && team.playersComplete !== true
}

/**
 * @param {object|null} team DRAHT team card (getTeam)
 * @param {Array<object>} [forms] FLOW forms of the coach for this team, see formsForTeam
 * @param {{ players?: Array<object> }} [options] players being edited on the page
 * @returns {{ team: boolean, event: boolean, billing: boolean }}
 */
export function teamTabAttention(team, forms = [], options = {}) {
  if (!team || isTeklaCancelled(team)) return { team: false, event: false, billing: false }
  const canEditAnswers = !team.answersLocked
  const consentForm = consentFormForTeam(team, forms)
  const consentOpen = canEditAnswers
    && [...consentPersonsByKey(consentForm ? [consentForm] : []).values()].some((person) => !person.photo_consent)
  const players = options.players ?? team.players
  return {
    team: (!team.teamDataLocked && teamDataHasGaps(team, players)) || consentOpen,
    event: canEditAnswers && (forms || []).some((form) => formHasOpenQuestions(form)),
    billing: !cardHasDeliveryAddress(team),
  }
}

export function hasAttention(attention) {
  return !!attention && (attention.team || attention.event || attention.billing)
}
