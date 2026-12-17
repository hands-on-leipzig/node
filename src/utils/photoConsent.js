/**
 * Fotoerlaubnis per person, kept in FLOW (public team form: `form.persons`).
 *
 * FLOW knows people by a key built from their name, because DRAHT has no ids for team members.
 * These helpers build the same key from JOIN's DRAHT data, so a row of the team table finds its
 * consent. Must match App\Support\TeamPhotoConsents::playerKey / coachKey in FLOW:
 *   team member  p:<firstname>|<lastname>|<birthday Y-m-d, Berlin calendar day>
 *   coach        c:<email>, or c:<firstname>|<lastname> without an e-mail
 */

function norm(value) {
  return String(value ?? '').replace(/\s+/gu, ' ').trim().toLowerCase()
}

const berlinDay = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/Berlin',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})

/**
 * Calendar day of a DRAHT birthday as FLOW reads it: Unix seconds are taken in Berlin time,
 * whatever time zone the browser is in.
 *
 * @param {string|number|null|undefined} value
 * @returns {string} `YYYY-MM-DD` or ''
 */
export function birthdayYmdBerlin(value) {
  if (value === null || value === undefined || value === '' || value === false) return ''
  if (typeof value === 'number' || /^\d+$/.test(String(value))) {
    const seconds = Number(value)
    return seconds > 0 ? berlinDay.format(new Date(seconds * 1000)) : ''
  }
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value))
  return match ? `${match[1]}-${match[2]}-${match[3]}` : ''
}

/** @param {{ firstname?: string, name?: string, birthday?: string|number|null }} player */
export function playerConsentKey(player) {
  return `p:${norm(player?.firstname)}|${norm(player?.name)}|${birthdayYmdBerlin(player?.birthday)}`
}

/** @param {{ firstname?: string, lastname?: string, name?: string, email?: string }} coach */
export function coachConsentKey(coach) {
  const email = norm(coach?.email)
  if (email) return `c:${email}`
  return `c:${norm(coach?.firstname)}|${norm(coach?.lastname ?? coach?.name)}`
}

/**
 * Persons of the coach's FLOW form for this team, by key. Empty when the event does not collect
 * team data in JOIN.
 *
 * @param {Array<{ persons?: Array<{ key: string }> }>} forms
 * @returns {Map<string, object>}
 */
export function consentPersonsByKey(forms) {
  const map = new Map()
  for (const form of forms || []) {
    for (const person of form?.persons || []) {
      if (person?.key) map.set(person.key, { ...person, teamFormId: form?.team?.id ?? null })
    }
  }
  return map
}

export const PHOTO_CONSENT_VALUES = ['', 'granted', 'denied']
