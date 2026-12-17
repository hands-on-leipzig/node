/**
 * Red dots of the coach's teams for the main navigation, shared with the team page.
 *
 * The navigation loads each team once in the background (DRAHT card + FLOW forms of its event).
 * The open team page writes its own, newer result, so a dot disappears as soon as the coach has
 * fixed the cause, without waiting for the next background load.
 */
import { reactive } from 'vue'
import { getTeam } from '@/services/draht'
import { loadCoachEventForms } from '@/services/flowPublicForm'
import { isTeklaCancelled } from '@/utils/enrollmentDisplay'
import { formsForTeam, hasAttention, teamTabAttention } from '@/utils/teamAttention'

/** team id (string) -> { team, event, billing } */
const attentionById = reactive(new Map())
/** team id -> time of the last result; older background loads must not overwrite a newer one. */
const updatedAt = new Map()

export function setTeamAttention(teamId, attention) {
  const key = String(teamId)
  updatedAt.set(key, Date.now())
  attentionById.set(key, { team: !!attention?.team, event: !!attention?.event, billing: !!attention?.billing })
}

export function teamNeedsAttention(teamId) {
  return hasAttention(attentionById.get(String(teamId)))
}

export function anyTeamNeedsAttention(teamIds) {
  return (teamIds || []).some((id) => teamNeedsAttention(id))
}

/** FLOW forms of the coach per DRAHT event; [] when the event does not collect team data in JOIN. */
async function formsOfEvent(eventId) {
  if (!eventId) return []
  try {
    const data = await loadCoachEventForms(eventId)
    return data?.enabled && Array.isArray(data.forms) ? data.forms : []
  } catch {
    return []
  }
}

/**
 * Load the dots of the given teams (sidebar list rows). Cancelled teams get none.
 *
 * @param {Array<{ id: number|string }>} rows
 */
export async function refreshTeamAttention(rows) {
  const startedAt = Date.now()
  const active = (rows || []).filter((row) => row?.id != null && !isTeklaCancelled(row))
  const known = new Set(active.map((row) => String(row.id)))
  for (const key of [...attentionById.keys()]) {
    if (!known.has(key)) attentionById.delete(key)
  }

  const cards = await Promise.allSettled(active.map((row) => getTeam(row.id)))
  const eventForms = new Map()
  await Promise.all(
    cards.map(async (result, index) => {
      if (result.status !== 'fulfilled') return
      const card = result.value?.data
      if (!card) return
      const eventId = card.event?.id ?? null
      if (eventId && !eventForms.has(eventId)) eventForms.set(eventId, formsOfEvent(eventId))
      const forms = eventId ? await eventForms.get(eventId) : []
      const key = String(active[index].id)
      if ((updatedAt.get(key) || 0) > startedAt) return
      updatedAt.set(key, startedAt)
      attentionById.set(key, teamTabAttention(card, formsForTeam(card, forms)))
    }),
  )
}
