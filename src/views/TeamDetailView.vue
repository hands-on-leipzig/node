<script setup>
import { ref, onMounted, onBeforeUnmount, computed, watch, nextTick } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { getTeam, updateTeamPlayers, updateTeamPlayersComplete, updateTeamVersandaufschub, updateTeamLabel, checkCoCoachEmail, inviteCoCoach } from '@/services/draht'
import DetailDeliveryAddressForm from '@/components/DetailDeliveryAddressForm.vue'
import { formatOverviewAddress } from '@/utils/formatOverviewAddress'
import { isTeklaCancelled } from '@/utils/enrollmentDisplay'
import { timelineHasShipmentStep, unwrapTimelinePayload } from '@/utils/timeline'
import { useTeklaShipmentSchedule } from '@/composables/useTeklaShipmentSchedule'
import TeklaStatusBoard from '@/components/TeklaStatusBoard.vue'
import CustomSelect from '@/components/CustomSelect.vue'
import DetailTeklaHeader from '@/components/DetailTeklaHeader.vue'
import FutureEnrollmentContextBanner from '@/components/FutureEnrollmentContextBanner.vue'
import EventScheduleLink from '@/components/EventScheduleLink.vue'
import { foundersTeamMaxPlayers } from '@/config/foundersEditionConfig'
import { futureTeamMaxPlayers } from '@/config/futureEditionConfig'
import { useCoachProfile } from '@/composables/useCoachProfile'
import { useModalDismiss } from '@/composables/useModalDismiss'
import {
  birthdayToDateStr,
  formatAgeReferenceDate,
  normalizePlayerAgeRule,
  playerAgeOutOfRange,
} from '@/utils/playerAge'
import { describeTeamDataGaps, playerFieldGaps } from '@/utils/teamDataGaps'
import EventQuestionsFields from '@/components/EventQuestionsFields.vue'
import PageTabs from '@hands-on/glass/page-tabs'
import PhotoConsentField from '@/components/PhotoConsentField.vue'
import { formHasOpenQuestions, formHasQuestions } from '@/utils/eventQuestions'
import { coachConsentKey, consentPersonsByKey, playerConsentKey } from '@/utils/photoConsent'
import { getUserProfile } from '@/auth/keycloak'
import { loadCoachEventForms, savePhotoConsents } from '@/services/flowPublicForm'

const route = useRoute()
const router = useRouter()
const { t, locale } = useI18n()
const team = ref(null)
const loading = ref(true)
const error = ref(null)

// Local copy of players for add/edit; null = use team.players
const editingPlayers = ref([])
const editingPlayerIndex = ref(-1)
// photo / meal are old per-person answers in DRAHT; they are passed through untouched until
// DRAHT drops them. Fotoerlaubnis lives in FLOW now, Essen is a team question.
function blankPlayerForm() {
  return { firstname: '', name: '', gender: '', birthdayStr: '', photo: '', meal: '' }
}
const editingPlayer = ref(blankPlayerForm())
const newPlayer = ref(blankPlayerForm())
const isAddingPlayer = ref(false)
const savingPlayers = ref(false)
const savingComplete = ref(false)
const playersError = ref('')
const savingTeamName = ref(false)
const teamNameError = ref('')

const id = computed(() => route.params.id)

/** Deregistered ("abgemeldet"): all editing functions are disabled. */
const cancelled = computed(() => isTeklaCancelled(team.value))

/** Underage coach (day-precise): may view + edit team data (e.g. player names) but not addresses. */
const { isMinorCoach, loadCoachProfile } = useCoachProfile()
void loadCoachProfile()

const displayedPlayers = computed(() => {
  const list = editingPlayers.value.length ? editingPlayers.value : (team.value?.players || [])
  return list
})

const timelinePayload = computed(() => unwrapTimelinePayload(team.value?.timeline))
const timelineSteps = computed(() => timelinePayload.value.steps)
const timelineAlert = computed(() => timelinePayload.value.alert)

const showShipmentSchedule = computed(() => timelineHasShipmentStep(timelineSteps.value))
const shipmentScheduleProp = useTeklaShipmentSchedule(team, showShipmentSchedule)

const teamMaxPlayers = computed(() =>
  foundersTeamMaxPlayers(team.value?.program) ?? futureTeamMaxPlayers(team.value?.program),
)
const teamAtMaxPlayers = computed(() => {
  const max = teamMaxPlayers.value
  if (max == null) return false
  return displayedPlayers.value.length >= max
})

const playerAgeRule = computed(() => normalizePlayerAgeRule(team.value?.playerAgeRule))
const teamDataLocked = computed(() => !!team.value?.teamDataLocked)
const hasTeamDataConfirmation = computed(() => !!team.value && Object.prototype.hasOwnProperty.call(team.value, 'playersComplete'))
const canEditPlayers = computed(() => !cancelled.value && !teamDataLocked.value)
const answersLocked = computed(() => !!team.value?.answersLocked)
const canEditAnswers = computed(() => !cancelled.value && !answersLocked.value)
// Photo consent and meals are no longer edited in the row; only names, gender and birthday.
const canEditPersonRow = canEditPlayers
const answersDeadlineLabel = computed(() => {
  const date = team.value?.answersDeadline
  if (!date) return ''
  return formatAgeReferenceDate({ referenceDate: date }, locale.value)
})
const teamDataDeadlineLabel = computed(() => {
  const date = team.value?.teamDataDeadline
  if (!date) return ''
  return formatAgeReferenceDate({ referenceDate: date }, locale.value)
})
const teamDataLockedText = computed(() =>
  teamDataDeadlineLabel.value
    ? t('detail.teamDataLocked', { date: teamDataDeadlineLabel.value })
    : t('detail.teamDataLockedNoDate'),
)
const eventContacts = computed(() => {
  const list = team.value?.eventContacts
  if (!Array.isArray(list)) return []
  return list
    .map((contact) => ({
      name: String(contact?.name || '').trim(),
      email: String(contact?.email || '').trim(),
      infos: String(contact?.infos || '').trim(),
    }))
    .filter((contact) => contact.name || contact.email || contact.infos)
})

function contactMailHref(email) {
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return ''
  return `mailto:${email}`
}

function apiErrorCode(error) {
  return error?.response?.data?.code || error?.response?.data?.error?.code || ''
}

function playerAgeError(birthday) {
  const rule = playerAgeRule.value
  const age = playerAgeOutOfRange(birthday, rule)
  if (age === null) return ''
  return t('detail.playerAgeInvalid', { age, min: rule.minAge, max: rule.maxAge, date: formatAgeReferenceDate(rule, locale.value) })
}

function playerAgeWarning(p) {
  const rule = playerAgeRule.value
  const age = playerAgeOutOfRange(p.birthday, rule)
  if (age === null) return ''
  return t('detail.playerAgeOutOfRange', { age, date: formatAgeReferenceDate(rule, locale.value) })
}

/** Birthday of the player being edited as loaded; unchanged out-of-range dates are exceptions set by the RP. */
const editingPlayerOriginalBirthday = ref('')
const editingPlayerAgeError = computed(() =>
  editingPlayer.value.birthdayStr === editingPlayerOriginalBirthday.value
    ? ''
    : playerAgeError(editingPlayer.value.birthdayStr),
)
const newPlayerAgeError = computed(() => playerAgeError(newPlayer.value.birthdayStr))

const genderOptions = computed(() => [
  { value: '', label: t('detail.chooseOption') },
  { value: 'M', label: t('detail.genderM') },
  { value: 'F', label: t('detail.genderF') },
  { value: 'D', label: t('detail.genderD') },
])

function statusLabel(obj) {
  if (!obj || typeof obj !== 'object') return ''
  return locale.value === 'de' ? (obj.de || obj.en) : (obj.en || obj.de)
}

function formatAddress(addr) {
  return formatOverviewAddress(addr, locale.value)
}

function cardHasDeliveryAddress(card) {
  if (!card) return false
  if (card.shipmentSchedule?.hasDeliveryAddress === false) return false
  if (Number(card.delivery_adr) > 0) return true
  const addr = card.overview?.delivery_address
  return !!(addr && formatAddress(addr))
}

function onDeliveryAddressSaved(card) {
  if (card && typeof card === 'object') team.value = card
}

function scrollToDeliveryForm() {
  if (typeof window === 'undefined' || window.location.hash !== '#detail-addresses') return
  nextTick(() => {
    document.getElementById('detail-addresses')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  })
}

function formatDate(timestamp) {
  if (!timestamp) return ''
  const d = new Date(typeof timestamp === 'number' ? timestamp * 1000 : timestamp)
  return d.toLocaleDateString(locale.value === 'de' ? 'de-DE' : 'en-GB', { day: '2-digit', month: '2-digit', year: 'numeric' })
}

function playerGenderLabel(p) {
  if (p?.gender === 'M') return t('detail.genderM')
  if (p?.gender === 'F') return t('detail.genderF')
  if (p?.gender === 'D') return t('detail.genderD')
  return ''
}

function playerBirthdayLabel(p) {
  if (!p?.birthday) return ''
  const d = new Date(typeof p.birthday === 'number' ? p.birthday * 1000 : p.birthday)
  if (Number.isNaN(d.getTime())) return ''
  return d.toLocaleDateString(locale.value === 'de' ? 'de-DE' : 'en-GB', { day: '2-digit', month: '2-digit', year: 'numeric' })
}

const FIELD_LABEL_KEY = {
  firstname: 'detail.firstname',
  lastname: 'detail.lastname',
  gender: 'detail.gender',
  birthday: 'detail.dateOfBirth',
}

function joinFieldLabels(labels) {
  if (labels.length <= 1) return labels[0] || ''
  if (labels.length === 2) {
    return locale.value === 'de' ? `${labels[0]} und ${labels[1]}` : `${labels[0]} and ${labels[1]}`
  }
  const head = labels.slice(0, -1).join(', ')
  const last = labels[labels.length - 1]
  return locale.value === 'de' ? `${head} und ${last}` : `${head}, and ${last}`
}

function labelsForFields(fields) {
  return fields.map((field) => t(FIELD_LABEL_KEY[field]))
}

function playerMissingText(p) {
  const fields = playerFieldGaps(p)
  if (!fields.length) return ''
  const joined = joinFieldLabels(labelsForFields(fields))
  return fields.length === 1
    ? t('detail.playerFieldMissing', { field: joined })
    : t('detail.playerFieldsMissing', { fields: joined })
}

const teamDataNotes = computed(() => {
  const gaps = describeTeamDataGaps(team.value?.label, displayedPlayers.value)
  const lines = []
  if (gaps.placeholderName) lines.push(t('detail.teamDataNamePlaceholder'))
  if (gaps.tooFew) lines.push(t('detail.teamDataTooFew'))
  if (hasTeamDataConfirmation.value && team.value?.playersComplete !== true && !gaps.placeholderName && !gaps.tooFew && !gaps.players.length) {
    lines.push(t('detail.teamDataNotConfirmed'))
  }
  for (const player of gaps.players) {
    const joined = joinFieldLabels(labelsForFields(player.fields))
    const name = player.name || t('detail.teamMemberN', { n: player.index + 1 })
    lines.push(
      player.fields.length === 1
        ? t('detail.teamDataPlayerMissing', { name, field: joined })
        : t('detail.teamDataPlayersMissing', { name, fields: joined }),
    )
  }
  return lines
})

function startEditPlayer(idx) {
  const list = displayedPlayers.value
  const p = list[idx] || {}
  editingPlayerIndex.value = idx
  editingPlayer.value = {
    firstname: p.firstname || '',
    name: p.name || '',
    gender: p.gender || '',
    birthdayStr: birthdayToDateStr(p.birthday),
    photo: p.photo === 'yes' || p.photo === 'no' ? p.photo : '',
    meal: ['standard', 'vegetarisch', 'vegan', 'keine'].includes(p.meal) ? p.meal : '',
  }
  editingPlayerOriginalBirthday.value = editingPlayer.value.birthdayStr
}

function saveEditPlayer() {
  const idx = editingPlayerIndex.value
  if (idx < 0 || editingPlayerAgeError.value) return
  const e = editingPlayer.value
  const copy = [...editingPlayers.value]
  if (!copy.length && team.value?.players?.length) {
    copy.push(...team.value.players.map((p) => ({ ...p })))
  }
  const birthday = e.birthdayStr || null
  copy[idx] = { firstname: e.firstname, name: e.name, gender: e.gender, birthday, photo: e.photo || '', meal: e.meal || '' }
  editingPlayers.value = copy
  editingPlayerIndex.value = -1
  editingPlayer.value = blankPlayerForm()
  persistPlayers()
}

function cancelEditPlayer() {
  editingPlayerIndex.value = -1
  editingPlayer.value = blankPlayerForm()
}

function removePlayer(idx) {
  let copy = editingPlayers.value.length ? [...editingPlayers.value] : [...(team.value?.players || [])]
  copy = copy.filter((_, i) => i !== idx)
  editingPlayers.value = copy
  if (editingPlayerIndex.value === idx) cancelEditPlayer()
  else if (editingPlayerIndex.value > idx) editingPlayerIndex.value--
  persistPlayers()
}

function startAddPlayer() {
  if (teamAtMaxPlayers.value) return
  isAddingPlayer.value = true
  newPlayer.value = blankPlayerForm()
}

function addPlayer() {
  if (teamAtMaxPlayers.value || newPlayerAgeError.value) return
  const e = newPlayer.value
  let copy = editingPlayers.value.length ? [...editingPlayers.value] : [...(team.value?.players || [])]
  if (teamMaxPlayers.value != null && copy.length >= teamMaxPlayers.value) return
  const birthday = e.birthdayStr || null
  copy.push({ firstname: e.firstname, name: e.name, gender: e.gender, birthday, photo: e.photo || '', meal: e.meal || '' })
  editingPlayers.value = copy
  isAddingPlayer.value = false
  newPlayer.value = blankPlayerForm()
  persistPlayers()
}

function cancelAddPlayer() {
  isAddingPlayer.value = false
  newPlayer.value = blankPlayerForm()
}

async function saveTeamName(label) {
  if (!id.value) return
  savingTeamName.value = true
  teamNameError.value = ''
  try {
    const res = await updateTeamLabel(id.value, { label })
    team.value = res.data
  } catch (e) {
    teamNameError.value = apiErrorCode(e) === 'team_data_locked'
      ? teamDataLockedText.value
      : (e.response?.data?.message || e.message || t('detail.teamNameSaveFailed'))
  } finally {
    savingTeamName.value = false
  }
}

async function saveVersandaufschub(dateStrOrNull) {
  if (!id.value) return
  try {
    const res = await updateTeamVersandaufschub(id.value, { versandaufschub: dateStrOrNull })
    team.value = res.data
  } catch (e) {
    error.value = e.response?.data?.message || e.message || t('errors.loadFailed')
  }
}

function buildPlayersPayload(list) {
  return list.map((p) => ({
    firstname: p.firstname || '',
    name: p.name || '',
    gender: p.gender || '',
    birthday: birthdayToDateStr(p.birthday) || null,
    photo: p.photo || '',
    meal: p.meal || '',
  }))
}

async function onCompleteChange(event) {
  if (!id.value) return
  const complete = !!event.target.checked
  savingComplete.value = true
  playersError.value = ''
  try {
    const res = await updateTeamPlayersComplete(id.value, { complete })
    team.value = res.data
  } catch (e) {
    event.target.checked = !!team.value?.playersComplete
    const code = apiErrorCode(e)
    playersError.value = code === 'team_data_incomplete'
      ? t('detail.teamDataIncomplete')
      : code === 'team_data_locked'
      ? teamDataLockedText.value
      : (e.response?.data?.error?.message || e.response?.data?.message || e.message || t('errors.loadFailed'))
  } finally {
    savingComplete.value = false
  }
}

async function persistPlayers() {
  if (!id.value) return
  let list = displayedPlayers.value
  const max = teamMaxPlayers.value
  if (max != null && list.length > max) {
    list = list.slice(0, max)
    editingPlayers.value = list
  }
  savingPlayers.value = true
  playersError.value = ''
  try {
    const payload = buildPlayersPayload(list)
    const res = await updateTeamPlayers(id.value, { players: payload })
    team.value = res.data
    editingPlayers.value = []
    // FLOW reads the roster from DRAHT; reload so new or renamed people get their Fotoerlaubnis.
    void loadEventQuestions()
  } catch (e) {
    editingPlayers.value = []
    playersError.value = apiErrorCode(e) === 'team_data_locked'
      ? teamDataLockedText.value
      : (e.response?.data?.error?.message || e.response?.data?.message || e.message || t('errors.loadFailed'))
  } finally {
    savingPlayers.value = false
  }
}

function scrollToCoCoachesSection() {
  if (route.query.focus !== 'coCoaches' || loading.value || !team.value) return
  nextTick(() => {
    document.getElementById('team-co-coaches-anchor')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  })
}

function dismissCoCoachBanner() {
  router.replace({ name: 'team-detail', params: { id: id.value }, query: { tab: 'team' } })
}

const coCoachModalOpen = ref(false)
const coCoachModalEl = ref(null)
const coCoachEmail = ref('')
const coCoachProbe = ref(null)
const coCoachChecking = ref(false)
const coCoachInviteSubmitting = ref(false)
const coCoachInviteSuccess = ref(false)
const coCoachInviteError = ref('')

useModalDismiss(() => coCoachModalOpen.value, {
  dialogRef: coCoachModalEl,
  onClose: closeCoCoachModal,
})

function resetCoCoachInviteForm() {
  coCoachEmail.value = ''
  coCoachProbe.value = null
  coCoachInviteSuccess.value = false
  coCoachInviteError.value = ''
  coCoachInviteSubmitting.value = false
  coCoachChecking.value = false
}

function openCoCoachModal() {
  resetCoCoachInviteForm()
  coCoachModalOpen.value = true
}

function closeCoCoachModal() {
  coCoachModalOpen.value = false
}

const canCheckCoCoachEmail = computed(() => {
  if (coCoachChecking.value || coCoachInviteSuccess.value) return false
  const email = coCoachEmail.value.trim()
  if (!email) return false
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
})

watch(coCoachEmail, () => {
  coCoachProbe.value = null
  coCoachInviteError.value = ''
})

function coCoachErrorMessage(e) {
  const d = e?.response?.data
  const msg =
    (typeof d === 'string' && d) ||
    d?.message ||
    d?.error?.message ||
    (Array.isArray(d?.errors) ? d.errors.join(' ') : '') ||
    e?.message
  return (msg && String(msg).trim()) || t('dashboard.addCoCoachErrorGeneric')
}

async function runCoCoachEmailCheck() {
  coCoachInviteError.value = ''
  if (!id.value || !canCheckCoCoachEmail.value) {
    coCoachInviteError.value = t('common.requiredField')
    return
  }
  coCoachChecking.value = true
  try {
    const res = await checkCoCoachEmail({
      targetType: 'team',
      targetId: Number(id.value),
      email: coCoachEmail.value.trim(),
    })
    const d = res?.data?.data ?? res?.data
    coCoachProbe.value = {
      coachAccountExists: !!d?.coachAccountExists,
      alreadyCoCoach: !!d?.alreadyCoCoach,
    }
  } catch (e) {
    coCoachInviteError.value = coCoachErrorMessage(e)
    coCoachProbe.value = null
  } finally {
    coCoachChecking.value = false
  }
}

async function submitCoCoachInvite(inviteUnregistered) {
  coCoachInviteError.value = ''
  if (!id.value) {
    coCoachInviteError.value = t('dashboard.addCoCoachErrorGeneric')
    return
  }
  const email = coCoachEmail.value.trim()
  if (!email) {
    coCoachInviteError.value = t('common.requiredField')
    return
  }
  coCoachInviteSubmitting.value = true
  try {
    await inviteCoCoach({
      targetType: 'team',
      targetId: Number(id.value),
      email,
      inviteUnregistered: !!inviteUnregistered,
    })
    coCoachInviteSuccess.value = true
    try {
      const res = await getTeam(id.value)
      team.value = res.data
    } catch {
      /* the invitation is sent even if the list cannot be refreshed */
    }
  } catch (e) {
    coCoachInviteError.value = coCoachErrorMessage(e)
  } finally {
    coCoachInviteSubmitting.value = false
  }
}

async function fetchTeam() {
  if (!id.value) return
  loading.value = true
  error.value = null
  team.value = null
  try {
    const res = await getTeam(id.value)
    team.value = res.data
    editingPlayers.value = []
  } catch (e) {
    error.value = e.response?.status === 404 ? t('detail.notFound') : (e.message || t('errors.loadFailed'))
  } finally {
    loading.value = false
    if (team.value) {
      scrollToCoCoachesSection()
      scrollToDeliveryForm()
      loadEventQuestions()
    }
  }
}

const eventQuestionForms = ref([])
const eventQuestionSlug = ref('')

async function loadEventQuestions() {
  const drahtEventId = team.value?.event?.id
  const email = getUserProfile()?.email
  if (!drahtEventId || !email || cancelled.value) {
    eventQuestionForms.value = []
    eventQuestionSlug.value = ''
    return
  }
  try {
    const data = await loadCoachEventForms(drahtEventId)
    if (!data?.enabled || !Array.isArray(data.forms)) {
      eventQuestionForms.value = []
      eventQuestionSlug.value = ''
      return
    }
    const ref = String(team.value?.ref ?? '')
    const forms = data.forms.filter((form) => ref === '' || String(form?.team?.team_number_hot ?? '') === ref)
    eventQuestionSlug.value = data.slug || ''
    eventQuestionForms.value = forms.length ? forms : data.forms
  } catch {
    eventQuestionForms.value = []
  }
}

function onEventQuestionSaved(index, next) {
  eventQuestionForms.value = eventQuestionForms.value.map((form, i) => (i === index ? next : form))
}

const hasEventQuestions = computed(() => eventQuestionForms.value.some((form) => formHasQuestions(form)))

/* ---- Fotoerlaubnis per person, kept in FLOW (only when the event collects team data in JOIN) ---- */

/** The FLOW form of exactly this team; other teams of the coach must not lend their people. */
const consentForm = computed(() => {
  const forms = eventQuestionForms.value
  const ref = String(team.value?.ref ?? '')
  if (ref !== '') return forms.find((form) => String(form?.team?.team_number_hot ?? '') === ref) || null
  return forms.length === 1 ? forms[0] : null
})
const consentPersons = computed(() => consentPersonsByKey(consentForm.value ? [consentForm.value] : []))
const collectsConsent = computed(() => consentPersons.value.size > 0)
const consentSavingKey = ref('')
const consentError = ref('')

function consentKnown(key) {
  return consentPersons.value.has(key)
}

function consentFor(key) {
  return consentPersons.value.get(key)?.photo_consent ?? null
}

function personName(person) {
  if (!person) return ''
  return person.name && !person.lastname && !person.firstname
    ? person.name
    : [person.firstname, person.lastname ?? person.name].filter(Boolean).join(' ')
}

/** Coach, co-coaches (linked and added by hand) with the key FLOW knows them by. */
const coachRows = computed(() => {
  const rows = []
  const coach = team.value?.coach
  if (coach) {
    rows.push({ role: 'coach', label: coach.name || personName(coach), email: coach.email || '', key: coachConsentKey(coach) })
  }
  for (const c of team.value?.co_coaches || []) {
    rows.push({ role: 'co_coach', label: c.name || personName(c), email: c.email || '', key: coachConsentKey(c) })
  }
  for (const c of team.value?.manual_co_coaches || []) {
    rows.push({ role: 'co_coach', label: personName(c), email: '', key: coachConsentKey(c) })
  }
  // FLOW may know a coach JOIN does not list (e.g. an e-mail that changed since); show it too.
  const listed = new Set(rows.map((row) => row.key))
  for (const person of consentPersons.value.values()) {
    if (person.kind === 'coach' && !listed.has(person.key)) {
      rows.push({ role: person.role === 'coach' ? 'coach' : 'co_coach', label: person.label, email: '', key: person.key })
    }
  }
  return rows
})
const hasCoCoaches = computed(() => coachRows.value.some((row) => row.role === 'co_coach'))

const playerColumnCount = computed(() => (collectsConsent.value ? 6 : 5))

async function setPhotoConsent(key, status) {
  const person = consentPersons.value.get(key)
  if (!person || !eventQuestionSlug.value || consentSavingKey.value) return
  consentSavingKey.value = key
  consentError.value = ''
  try {
    const next = await savePhotoConsents(
      eventQuestionSlug.value,
      getUserProfile()?.email || '',
      person.teamFormId,
      [{ key, status }],
    )
    if (next) {
      eventQuestionForms.value = eventQuestionForms.value.map((form) =>
        form?.team?.id === next?.team?.id ? next : form,
      )
    }
  } catch (e) {
    consentError.value = e?.response?.data?.error || t('detail.photoConsentSaveFailed')
  } finally {
    consentSavingKey.value = ''
  }
}

const registeredEventLabel = computed(() => {
  const ev = team.value?.event
  if (!ev) return ''
  return ev.label || ev.ref || (ev.id != null ? `Event ${ev.id}` : '')
})

/* ---- Tabs: Status · Team · Event · Rechnung & Versand ---- */

const TAB_IDS = ['status', 'team', 'event', 'billing']
/** Links from before the tabs pointed at sections; they open the tab that holds the section. */
const LEGACY_HASH_TAB = { '#teilnehmende': 'team', '#detail-addresses': 'billing', '#event-fragen': 'event' }

const activeTab = computed(() => {
  const fromQuery = String(route.query.tab || '')
  if (TAB_IDS.includes(fromQuery)) return fromQuery
  if (route.query.focus === 'coCoaches') return 'team'
  return LEGACY_HASH_TAB[route.hash] || 'status'
})

/** Someone of the team (team member or coach) has no Fotoerlaubnis answer yet. */
const photoConsentOpen = computed(() =>
  canEditAnswers.value
  && [...consentPersons.value.values()].some((person) => !person.photo_consent),
)
const teamTabAttention = computed(() =>
  !cancelled.value
  && ((!teamDataLocked.value && teamDataNotes.value.length > 0) || photoConsentOpen.value),
)
const eventTabAttention = computed(() =>
  canEditAnswers.value && eventQuestionForms.value.some((form) => formHasOpenQuestions(form)),
)
const billingTabAttention = computed(() =>
  !cancelled.value && !!team.value && !cardHasDeliveryAddress(team.value),
)

/** Phones: equal-width compact tabs without icons, so all four fit. */
const NARROW_QUERY = '(max-width: 640px)'
const narrow = ref(typeof window !== 'undefined' && !!window.matchMedia?.(NARROW_QUERY).matches)
let narrowQuery = null
function syncNarrow() {
  narrow.value = !!narrowQuery?.matches
}

const tabs = computed(() => {
  const attention = t('teamDetail.tabAttention')
  return [
    { id: 'status', label: t('teamDetail.tabStatus'), icon: 'bi-flag' },
    { id: 'team', label: t('teamDetail.tabTeam'), icon: 'bi-people', dot: teamTabAttention.value, dotTitle: attention },
    { id: 'event', label: t('teamDetail.tabEvent'), icon: 'bi-calendar-event', dot: eventTabAttention.value, dotTitle: attention },
    { id: 'billing', label: t('teamDetail.tabBilling'), icon: 'bi-truck', dot: billingTabAttention.value, dotTitle: attention },
  ].map((tab) => (narrow.value ? { ...tab, icon: undefined } : tab))
})

const tabsAnchorEl = ref(null)
const tabsStuck = ref(false)
const tabDirection = ref('forward')
/** Scroll offset per tab, so coming back lands where the coach left off. */
const tabScroll = {}
let scrollEl = null
let stuckObserver = null
let restoreScrollOnSwitch = false

function findScrollParent(el) {
  let node = el?.parentElement
  while (node && node !== document.body) {
    const { overflowY } = getComputedStyle(node)
    if (overflowY === 'auto' || overflowY === 'scroll') return node
    node = node.parentElement
  }
  return document.scrollingElement || document.documentElement
}

/** Scroll offset at which the tab bar starts to stick. */
function tabsStickyStart() {
  if (!scrollEl || !tabsAnchorEl.value) return 0
  const isDocument = scrollEl === document.scrollingElement || scrollEl === document.documentElement
  const rootTop = isDocument ? 0 : scrollEl.getBoundingClientRect().top
  return tabsAnchorEl.value.getBoundingClientRect().top - rootTop + scrollEl.scrollTop
}

function selectTab(next) {
  if (!TAB_IDS.includes(next) || next === activeTab.value) return
  tabDirection.value = TAB_IDS.indexOf(next) > TAB_IDS.indexOf(activeTab.value) ? 'forward' : 'back'
  if (scrollEl) {
    tabScroll[activeTab.value] = scrollEl.scrollTop
    // Only jump when the bar is stuck; with the header in view the page stays put.
    restoreScrollOnSwitch = scrollEl.scrollTop >= tabsStickyStart() - 1
  }
  const query = { ...route.query }
  delete query.focus
  if (next === 'status') delete query.tab
  else query.tab = next
  // Switching tabs is not a navigation step: replace, like a native tab bar.
  router.replace({ query, hash: '' })
}

function onStatusNavigate(target) {
  if (target === 'address') selectTab('billing')
  else if (target === 'team') selectTab('team')
}

watch(
  activeTab,
  (tab) => {
    if (!restoreScrollOnSwitch || !scrollEl) return
    restoreScrollOnSwitch = false
    const start = tabsStickyStart()
    scrollEl.scrollTop = Math.max(start, tabScroll[tab] ?? start)
  },
  { flush: 'post' },
)

function observeStuck() {
  stuckObserver?.disconnect()
  stuckObserver = null
  const anchor = tabsAnchorEl.value
  if (!anchor || typeof IntersectionObserver === 'undefined') return
  scrollEl = findScrollParent(anchor)
  const isDocument = scrollEl === document.scrollingElement || scrollEl === document.documentElement
  stuckObserver = new IntersectionObserver(
    ([entry]) => {
      const rootTop = entry.rootBounds?.top ?? 0
      tabsStuck.value = !entry.isIntersecting && entry.boundingClientRect.top < rootTop
    },
    { root: isDocument ? null : scrollEl, threshold: 0 },
  )
  stuckObserver.observe(anchor)
}

watch(tabsAnchorEl, () => observeStuck(), { flush: 'post' })

/* Swipe left / right on the content switches tabs, like a native pager. */
const SWIPE_MIN_X = 64
const SWIPE_EDGE = 24
let swipeStart = null

function onSwipeStart(event) {
  swipeStart = null
  if (event.touches.length !== 1) return
  const target = event.target
  // Inputs keep their own gestures; the player table scrolls sideways on phones.
  if (target instanceof Element && target.closest('input, select, textarea, [contenteditable="true"], .detail-players-wrap')) return
  const touch = event.touches[0]
  // Screen edges belong to the browser's back / forward gesture.
  if (touch.clientX < SWIPE_EDGE || touch.clientX > window.innerWidth - SWIPE_EDGE) return
  swipeStart = { x: touch.clientX, y: touch.clientY, time: Date.now() }
}

function onSwipeEnd(event) {
  const start = swipeStart
  swipeStart = null
  const touch = event.changedTouches?.[0]
  if (!start || !touch) return
  const dx = touch.clientX - start.x
  const dy = touch.clientY - start.y
  if (Math.abs(dx) < SWIPE_MIN_X || Math.abs(dx) < Math.abs(dy) * 1.8 || Date.now() - start.time > 700) return
  if (window.getSelection?.()?.toString()) return
  const next = TAB_IDS[TAB_IDS.indexOf(activeTab.value) + (dx < 0 ? 1 : -1)]
  if (next) selectTab(next)
}

function onSwipeCancel() {
  swipeStart = null
}

onMounted(() => {
  if (typeof window === 'undefined' || !window.matchMedia) return
  narrowQuery = window.matchMedia(NARROW_QUERY)
  syncNarrow()
  narrowQuery.addEventListener('change', syncNarrow)
})

onBeforeUnmount(() => {
  narrowQuery?.removeEventListener('change', syncNarrow)
  stuckObserver?.disconnect()
})

onMounted(fetchTeam)
watch(id, () => {
  for (const key of Object.keys(tabScroll)) delete tabScroll[key]
  fetchTeam()
})

watch(
  () => route.query.focus,
  () => {
    if (team.value && route.query.focus === 'coCoaches') scrollToCoCoachesSection()
  }
)
watch(
  () => route.hash,
  () => {
    if (team.value) scrollToDeliveryForm()
  }
)
</script>

<template>
  <div class="detail-view">
    <div v-if="loading" class="detail-loading">
      <i class="bi bi-arrow-repeat spin"></i>
      <I18nText k="dashboard.loading" />
    </div>
    <div v-else-if="error" class="detail-error">
      <i class="bi bi-exclamation-circle"></i>
      {{ error }}
    </div>
    <template v-else-if="team">
      <!-- 1) Name of tekla + number -->
      <DetailTeklaHeader
        :card="team"
        kind="team"
        :editable-team-name="!teamDataLocked"
        :cancelled="cancelled"
        :saving-team-name="savingTeamName"
        :team-name-error="teamNameError"
        @save-team-name="saveTeamName"
        @clear-team-name-error="teamNameError = ''"
      />
      <p v-if="cancelled" class="detail-cancelled-banner" role="status">
        <i class="bi bi-slash-circle" aria-hidden="true"></i>
        <span><I18nText k="detail.cancelledBanner" /></span>
      </p>
      <div ref="tabsAnchorEl" class="detail-tabs-anchor" aria-hidden="true"></div>
      <div class="detail-tabs-bar" :class="{ 'detail-tabs-bar--stuck': tabsStuck }">
        <PageTabs
          :tabs="tabs"
          :model-value="activeTab"
          :aria-label="t('teamDetail.tabsLabel')"
          :fill="narrow"
          :compact="narrow"
          @update:model-value="selectTab"
        />
      </div>

      <div
        class="detail-tab-panels"
        @touchstart.passive="onSwipeStart"
        @touchend.passive="onSwipeEnd"
        @touchcancel.passive="onSwipeCancel"
      >
        <Transition :name="`detail-tab-${tabDirection}`">
          <div v-if="activeTab === 'status'" key="status" class="detail-tab-panel" role="tabpanel">
            <FutureEnrollmentContextBanner v-if="!cancelled" kind="team" :card="team" />
            <TeklaStatusBoard
              v-if="timelineSteps.length || timelineAlert"
              :steps="timelineSteps"
              :alert="timelineAlert"
              :locale="locale"
              tekla-type="teams"
              :tekla-id="team.id"
              :shipment-schedule="shipmentScheduleProp"
              :versandaufschub="showShipmentSchedule ? (team.versandaufschub ?? null) : undefined"
              :read-only="cancelled"
              :team-data-notes="teamDataNotes"
              class="detail-timeline-first"
              @navigate="onStatusNavigate"
              @versandaufschub-save="saveVersandaufschub"
            />
          </div>

          <div v-else-if="activeTab === 'team'" key="team" class="detail-tab-panel" role="tabpanel">
            <div v-if="teamDataLocked && !cancelled" class="detail-lock" role="status">
              <p>{{ teamDataLockedText }}</p>
              <div v-if="eventContacts.length" class="detail-lock-contacts">
                <p class="detail-lock-contacts-label">{{ t('detail.teamDataLockedContact') }}</p>
                <p v-for="(contact, index) in eventContacts" :key="'event-contact-' + index" class="detail-lock-contact">
                  <span v-if="contact.name">{{ contact.name }}</span>
                  <a v-if="contactMailHref(contact.email)" :href="contactMailHref(contact.email)">{{ contact.email }}</a>
                  <span v-else-if="contact.email">{{ contact.email }}</span>
                  <span v-if="contact.infos" class="detail-lock-contact-infos">{{ contact.infos }}</span>
                </p>
              </div>
              <p v-else class="detail-lock-fallback">{{ t('detail.teamDataContactRpMissing') }}</p>
            </div>

            <section id="team-co-coaches-anchor" class="detail-section">
              <h3 class="detail-section-title">{{ t('teamDetail.sectionCoaches') }}</h3>
              <dl class="detail-meta">
                <dt><I18nText k="detail.coach" /></dt>
                <dd>
                  <template v-if="coachRows.some((row) => row.role === 'coach')">
                    <div
                      v-for="(row, i) in coachRows.filter((r) => r.role === 'coach')"
                      :key="'coach-' + i"
                      class="detail-coach-row"
                    >
                      <span class="detail-coach-name">
                        <template v-if="row.label">{{ row.label }}</template>
                        <I18nText v-else k="detail.noData" />
                        <span v-if="row.email" class="detail-meta-extra">{{ row.email }}</span>
                      </span>
                      <PhotoConsentField
                        v-if="collectsConsent && consentKnown(row.key)"
                        :id="'consent-coach-' + i"
                        :label="row.label"
                        :consent="consentFor(row.key)"
                        :disabled="!canEditAnswers"
                        :saving="consentSavingKey === row.key"
                        @change="setPhotoConsent(row.key, $event)"
                      />
                    </div>
                  </template>
                  <template v-else><I18nText k="detail.noData" /></template>
                </dd>
                <dt><I18nText k="detail.coCoaches" /></dt>
                <dd class="detail-coaches-dd">
                  <div v-if="route.query.focus === 'coCoaches'" class="detail-co-coach-banner" role="note">
                    <p class="detail-co-coach-banner-text"><I18nText k="teamDetail.coCoachFocusBanner" /></p>
                    <button type="button" class="detail-btn detail-btn-ghost detail-co-coach-banner-dismiss" @click="dismissCoCoachBanner">
                      <I18nText k="teamDetail.coCoachFocusDismiss" />
                    </button>
                  </div>
                  <p v-if="!hasCoCoaches" class="detail-coaches-empty">
                    <I18nText k="detail.coCoachesEmpty" />
                  </p>
                  <div v-else class="detail-coaches">
                    <div
                      v-for="(row, i) in coachRows.filter((r) => r.role === 'co_coach')"
                      :key="'c-' + i"
                      class="detail-coach-row"
                    >
                      <span class="detail-coach-name">{{ row.label }}{{ row.email ? ' (' + row.email + ')' : '' }}</span>
                      <PhotoConsentField
                        v-if="collectsConsent && consentKnown(row.key)"
                        :id="'consent-co-coach-' + i"
                        :label="row.label"
                        :consent="consentFor(row.key)"
                        :disabled="!canEditAnswers"
                        :saving="consentSavingKey === row.key"
                        @change="setPhotoConsent(row.key, $event)"
                      />
                    </div>
                  </div>
                  <button
                    v-if="!cancelled"
                    type="button"
                    class="detail-btn detail-btn-primary detail-coaches-add"
                    @click="openCoCoachModal"
                  >
                    <i class="bi bi-person-plus" aria-hidden="true" />
                    <I18nText k="dashboard.addCoCoachButton" />
                  </button>
                </dd>
              </dl>
            </section>

            <section id="teilnehmende" class="detail-section detail-section-wide">
              <h3 class="detail-section-title"><I18nText k="detail.players" /></h3>
              <div class="detail-players-block">
                <i18n-t
                  v-if="teamDataDeadlineLabel && !teamDataLocked && !cancelled"
                  keypath="detail.teamDataDeadline"
                  tag="p"
                  class="detail-hint"
                >
                  <template #date><strong>{{ teamDataDeadlineLabel }}</strong></template>
                </i18n-t>
                <i18n-t
                  v-if="answersDeadlineLabel && !answersLocked && !cancelled"
                  keypath="detail.answersDeadline"
                  tag="p"
                  class="detail-hint"
                >
                  <template #date><strong>{{ answersDeadlineLabel }}</strong></template>
                </i18n-t>
                <label v-if="!cancelled && hasTeamDataConfirmation" class="detail-complete">
                  <input
                    type="checkbox"
                    :checked="!!team.playersComplete"
                    :disabled="teamDataLocked || savingComplete"
                    @change="onCompleteChange"
                  >
                  {{ t('detail.teamDataComplete') }}
                </label>
                <i18n-t
                  v-if="playerAgeRule && !cancelled"
                  keypath="detail.playerAgeHint"
                  tag="p"
                  class="detail-hint"
                >
                  <template #date><strong>{{ formatAgeReferenceDate(playerAgeRule, locale) }}</strong></template>
                  <template #min>{{ playerAgeRule.minAge }}</template>
                  <template #max>{{ playerAgeRule.maxAge }}</template>
                </i18n-t>
                <p v-if="collectsConsent && !cancelled" class="detail-hint">{{ t('detail.photoConsentHint') }}</p>
                <p v-if="consentError" class="detail-message detail-message-error" role="alert">
                  <i class="bi bi-exclamation-circle" aria-hidden="true"></i>{{ consentError }}
                </p>
                <div v-if="displayedPlayers.length || isAddingPlayer" class="detail-players-wrap">
                  <table class="detail-players-table">
                    <thead>
                      <tr>
                        <th scope="col"><I18nText k="detail.firstname" /></th>
                        <th scope="col"><I18nText k="detail.lastname" /></th>
                        <th scope="col"><I18nText k="detail.gender" /></th>
                        <th scope="col"><I18nText k="detail.dateOfBirth" /></th>
                        <th v-if="collectsConsent" scope="col"><I18nText k="detail.photoConsent" /></th>
                        <th scope="col" class="detail-players-actions-col">
                          <span class="detail-sr"><I18nText k="detail.edit" /></span>
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      <template v-for="(p, idx) in displayedPlayers" :key="'p-' + idx">
                        <tr v-if="editingPlayerIndex === idx" class="detail-players-row detail-players-row--edit">
                          <td>
                            <input
                              :id="'player-edit-firstname-' + idx"
                              v-model="editingPlayer.firstname"
                              class="detail-player-input"
                              autocomplete="off"
                              :aria-label="t('detail.firstname')"
                            />
                          </td>
                          <td>
                            <input
                              :id="'player-edit-lastname-' + idx"
                              v-model="editingPlayer.name"
                              class="detail-player-input"
                              autocomplete="off"
                              :aria-label="t('detail.lastname')"
                            />
                          </td>
                          <td>
                            <CustomSelect
                              :id="'player-edit-gender-' + idx"
                              v-model="editingPlayer.gender"
                              size="sm"
                              class="detail-player-select-wrap"
                              :options="genderOptions"
                              :placeholder="t('detail.chooseOption')"
                            />
                          </td>
                          <td>
                            <input
                              :id="'player-edit-birthday-' + idx"
                              v-model="editingPlayer.birthdayStr"
                              type="date"
                              class="detail-player-input"
                              :class="{ 'detail-player-input--invalid': editingPlayerAgeError }"
                              :aria-invalid="!!editingPlayerAgeError"
                              :aria-label="t('detail.dateOfBirth')"
                              :disabled="!canEditPlayers"
                            />
                          </td>
                          <td v-if="collectsConsent" class="detail-players-muted">{{ t('detail.photoConsentNewRow') }}</td>
                          <td class="detail-players-actions-cell">
                            <div class="detail-player-actions">
                              <button type="button" class="detail-btn detail-btn-primary" :disabled="!!editingPlayerAgeError" @click="saveEditPlayer"><I18nText k="common.save" /></button>
                              <button type="button" class="detail-btn" @click="cancelEditPlayer"><I18nText k="common.cancel" /></button>
                            </div>
                          </td>
                        </tr>
                        <tr
                          v-else
                          class="detail-players-row"
                          :class="{ 'detail-players-row--warn': playerMissingText(p) || playerAgeWarning(p) }"
                        >
                          <td>{{ p.firstname || '—' }}</td>
                          <td>{{ p.name || '—' }}</td>
                          <td>{{ playerGenderLabel(p) || '—' }}</td>
                          <td>{{ playerBirthdayLabel(p) || '—' }}</td>
                          <td v-if="collectsConsent">
                            <PhotoConsentField
                              v-if="consentKnown(playerConsentKey(p))"
                              :id="'consent-player-' + idx"
                              :label="[p.firstname, p.name].filter(Boolean).join(' ')"
                              :consent="consentFor(playerConsentKey(p))"
                              :disabled="!canEditAnswers"
                              :saving="consentSavingKey === playerConsentKey(p)"
                              @change="setPhotoConsent(playerConsentKey(p), $event)"
                            />
                            <span v-else class="detail-players-muted">{{ t('detail.photoConsentNewRow') }}</span>
                          </td>
                          <td class="detail-players-actions-cell">
                            <div v-if="canEditPersonRow" class="detail-player-actions">
                              <button type="button" class="detail-btn detail-btn-ghost" @click="startEditPlayer(idx)" :aria-label="t('detail.edit')"><i class="bi bi-pencil"></i></button>
                              <button type="button" class="detail-btn detail-btn-ghost" @click="removePlayer(idx)" :aria-label="t('detail.remove')"><i class="bi bi-trash"></i></button>
                            </div>
                          </td>
                        </tr>
                        <tr v-if="editingPlayerIndex === idx && editingPlayerAgeError" class="detail-players-note">
                          <td :colspan="playerColumnCount">
                            <p class="detail-message detail-message-error" role="alert">
                              <i class="bi bi-exclamation-circle" aria-hidden="true"></i>{{ editingPlayerAgeError }}
                            </p>
                          </td>
                        </tr>
                        <tr v-else-if="editingPlayerIndex !== idx && (playerMissingText(p) || playerAgeWarning(p))" class="detail-players-note">
                          <td :colspan="playerColumnCount">
                            <p v-if="playerMissingText(p)" class="detail-player-missing">
                              <i class="bi bi-exclamation-triangle" aria-hidden="true"></i>
                              {{ playerMissingText(p) }}
                            </p>
                            <p v-if="playerAgeWarning(p)" class="detail-player-warning">
                              <i class="bi bi-exclamation-triangle" aria-hidden="true"></i>
                              {{ playerAgeWarning(p) }}
                            </p>
                          </td>
                        </tr>
                      </template>
                      <tr v-if="isAddingPlayer" class="detail-players-row detail-players-row--edit">
                        <td>
                          <input
                            id="player-new-firstname"
                            v-model="newPlayer.firstname"
                            class="detail-player-input"
                            autocomplete="off"
                            :aria-label="t('detail.firstname')"
                          />
                        </td>
                        <td>
                          <input
                            id="player-new-lastname"
                            v-model="newPlayer.name"
                            class="detail-player-input"
                            autocomplete="off"
                            :aria-label="t('detail.lastname')"
                          />
                        </td>
                        <td>
                          <CustomSelect
                            id="player-new-gender"
                            v-model="newPlayer.gender"
                            size="sm"
                            class="detail-player-select-wrap"
                            :options="genderOptions"
                            :placeholder="t('detail.chooseOption')"
                          />
                        </td>
                        <td>
                          <input
                            id="player-new-birthday"
                            v-model="newPlayer.birthdayStr"
                            type="date"
                            class="detail-player-input"
                            :class="{ 'detail-player-input--invalid': newPlayerAgeError }"
                            :aria-invalid="!!newPlayerAgeError"
                              :aria-label="t('detail.dateOfBirth')"
                            />
                          </td>
                          <td v-if="collectsConsent" class="detail-players-muted">{{ t('detail.photoConsentNewRow') }}</td>
                          <td class="detail-players-actions-cell">
                            <div class="detail-player-actions">
                              <button type="button" class="detail-btn detail-btn-primary" :disabled="!!newPlayerAgeError" @click="addPlayer"><I18nText k="detail.add" /></button>
                            <button type="button" class="detail-btn" @click="cancelAddPlayer"><I18nText k="common.cancel" /></button>
                          </div>
                        </td>
                      </tr>
                      <tr v-if="isAddingPlayer && newPlayerAgeError" class="detail-players-note">
                        <td :colspan="playerColumnCount">
                          <p class="detail-message detail-message-error" role="alert">
                            <i class="bi bi-exclamation-circle" aria-hidden="true"></i>{{ newPlayerAgeError }}
                          </p>
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
                <p v-else class="detail-players-empty"><I18nText k="detail.playersEmpty" /></p>
                <div v-if="canEditPlayers" class="detail-players-toolbar">
                  <p v-if="teamMaxPlayers != null && teamAtMaxPlayers && !isAddingPlayer" class="detail-empty-hint">
                    <I18nText k="detail.playersMaxReached" :values="{ max: teamMaxPlayers }" />
                  </p>
                  <button v-else-if="!isAddingPlayer" type="button" class="detail-btn detail-btn-primary" @click="startAddPlayer"><I18nText k="detail.addPlayer" /></button>
                </div>
                <div v-if="savingPlayers" class="detail-saving-hint"><I18nText k="dashboard.loading" /></div>
                <p v-if="playersError" class="detail-message detail-message-error" role="alert">
                  <i class="bi bi-exclamation-circle" aria-hidden="true"></i>{{ playersError }}
                </p>
              </div>
            </section>
          </div>

          <div v-else-if="activeTab === 'event'" key="event" class="detail-tab-panel" role="tabpanel">
            <section class="detail-section detail-section-event">
              <h3 class="detail-section-title"><I18nText k="teamDetail.event" /></h3>
              <p v-if="registeredEventLabel" class="detail-event-current">{{ registeredEventLabel }}</p>
              <EventScheduleLink v-if="registeredEventLabel" :event="team.event" />
              <p v-if="!registeredEventLabel" class="detail-hint">
                <I18nText k="teamDetail.noEventRegistered" />
              </p>
            </section>

            <section v-if="hasEventQuestions" id="event-fragen" class="detail-section detail-section-wide">
              <h3 class="detail-section-title">{{ t('detail.sectionEventQuestions') }}</h3>
              <p class="detail-hint">{{ t('detail.eventQuestionsHint') }}</p>
              <EventQuestionsFields
                v-for="(form, index) in eventQuestionForms"
                :key="form.team?.id || index"
                :slug="eventQuestionSlug"
                :email="getUserProfile()?.email || ''"
                :form="form"
                :show-team="eventQuestionForms.length > 1"
                :disabled="!canEditAnswers"
                @saved="onEventQuestionSaved(index, $event)"
              />
            </section>
          </div>

          <div v-else key="billing" class="detail-tab-panel" role="tabpanel">
            <div class="detail-overview">
              <section class="detail-section">
                <h3 class="detail-section-title">{{ t('teamDetail.sectionOrganisation') }}</h3>
                <dl class="detail-meta">
                  <dt><I18nText k="detail.ort" /></dt>
                  <dd>
                    <template v-if="team.ort">{{ team.ort }}</template>
                    <I18nText v-else k="detail.noData" />
                  </dd>
                  <dt><I18nText k="detail.institution" /></dt>
                  <dd>
                    <template v-if="team.institution">{{ team.institution }}</template>
                    <I18nText v-else k="detail.noData" />
                  </dd>
                </dl>
              </section>

              <section id="detail-addresses" class="detail-section detail-section-addresses">
                <h3 class="detail-section-title"><I18nText k="wizard.stepAddresses" /></h3>
                <p class="detail-address-label"><I18nText k="detail.billingAddress" /></p>
                <p class="detail-address">
                  <template
                    v-if="team.overview && team.overview.billing_address && formatAddress(team.overview.billing_address)"
                  >
                    {{ formatAddress(team.overview.billing_address) }}
                  </template>
                  <I18nText v-else k="detail.noData" />
                </p>
                <p class="detail-address-label"><I18nText k="detail.deliveryAddress" /></p>
                <p v-if="cardHasDeliveryAddress(team)" class="detail-address">
                  {{ formatAddress(team.overview.delivery_address) }}
                </p>
                <DetailDeliveryAddressForm
                  v-else-if="!cancelled"
                  tekla-type="teams"
                  :tekla-id="team.id"
                  :minor-locked="isMinorCoach"
                  @saved="onDeliveryAddressSaved"
                />
                <p v-else class="detail-address"><I18nText k="detail.noData" /></p>
              </section>
            </div>
          </div>
        </Transition>
      </div>

      <Teleport to="body">
        <div
          v-if="coCoachModalOpen"
          class="rp-modal-backdrop"
          role="presentation"
          @click.self="closeCoCoachModal"
        >
          <div
            ref="coCoachModalEl"
            class="rp-modal-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="co-coach-modal-title"
            tabindex="-1"
            @click.stop
          >
            <header class="rp-modal-head">
              <h2 id="co-coach-modal-title" class="rp-modal-title">{{ t('dashboard.addCoCoachModalTitle') }}</h2>
              <button type="button" class="rp-modal-close" :aria-label="t('dashboard.addCoCoachClose')" @click="closeCoCoachModal">
                <i class="bi bi-x-lg" aria-hidden="true" />
              </button>
            </header>
            <div class="rp-modal-body">
              <template v-if="!coCoachInviteSuccess">
                <p class="rp-modal-lead">{{ t('detail.coCoachInviteLead') }}</p>
                <label class="rp-modal-label">
                  <span>{{ t('dashboard.addCoCoachEmail') }}</span>
                  <input
                    v-model="coCoachEmail"
                    type="email"
                    class="rp-modal-input rp-modal-input--line"
                    name="co-coach-email-manual"
                    autocomplete="off"
                    autocorrect="off"
                    autocapitalize="off"
                    spellcheck="false"
                    data-lpignore="true"
                    data-1p-ignore
                  />
                </label>
                <p v-if="coCoachProbe?.alreadyCoCoach" class="rp-modal-info">
                  <I18nText k="dashboard.addCoCoachAlreadyLinked" />
                </p>
                <template v-else-if="coCoachProbe && coCoachProbe.coachAccountExists">
                  <p class="rp-modal-info"><I18nText k="dashboard.addCoCoachResultHasCoach" /></p>
                </template>
                <template v-else-if="coCoachProbe && !coCoachProbe.coachAccountExists">
                  <p class="rp-modal-info"><I18nText k="dashboard.addCoCoachResultNoCoach" /></p>
                  <p class="rp-modal-lead"><I18nText k="dashboard.addCoCoachUnregisteredHint" /></p>
                </template>
                <p class="rp-modal-lead"><I18nText k="dashboard.addCoCoachModalNote" /></p>
              </template>
              <p v-else class="rp-modal-success"><I18nText k="dashboard.addCoCoachSuccess" /></p>
              <p v-if="coCoachInviteError" class="rp-modal-error" role="alert">{{ coCoachInviteError }}</p>
              <footer class="rp-modal-foot">
                <button type="button" class="detail-btn" @click="closeCoCoachModal">
                  <I18nText k="dashboard.addCoCoachClose" />
                </button>
                <button
                  v-if="!coCoachInviteSuccess && !coCoachProbe"
                  type="button"
                  class="detail-btn detail-btn-primary"
                  :disabled="!canCheckCoCoachEmail"
                  @click="runCoCoachEmailCheck"
                >
                  <template v-if="coCoachChecking"><I18nText k="dashboard.addCoCoachChecking" /></template>
                  <template v-else><I18nText k="dashboard.addCoCoachCheckEmail" /></template>
                </button>
                <button
                  v-if="!coCoachInviteSuccess && coCoachProbe && !coCoachProbe.alreadyCoCoach && coCoachProbe.coachAccountExists"
                  type="button"
                  class="detail-btn detail-btn-primary"
                  :disabled="coCoachInviteSubmitting"
                  @click="submitCoCoachInvite(false)"
                >
                  <template v-if="coCoachInviteSubmitting"><I18nText k="dashboard.addCoCoachSending" /></template>
                  <template v-else><I18nText k="dashboard.addCoCoachSendInviteExisting" /></template>
                </button>
                <button
                  v-if="!coCoachInviteSuccess && coCoachProbe && !coCoachProbe.alreadyCoCoach && !coCoachProbe.coachAccountExists"
                  type="button"
                  class="detail-btn detail-btn-primary"
                  :disabled="coCoachInviteSubmitting"
                  @click="submitCoCoachInvite(true)"
                >
                  <template v-if="coCoachInviteSubmitting"><I18nText k="dashboard.addCoCoachSending" /></template>
                  <template v-else><I18nText k="dashboard.addCoCoachSendInviteUnregistered" /></template>
                </button>
              </footer>
            </div>
          </div>
        </div>
      </Teleport>
    </template>
  </div>
</template>

<style scoped>
.detail-view {
  max-width: 42rem;
}
/* ---- Tabs ---- */
.detail-tabs-anchor {
  height: 1px;
  margin-bottom: -1px;
}
.detail-tabs-bar {
  position: sticky;
  top: 0;
  z-index: 5;
  display: flex;
  justify-content: center;
  margin: 0.25rem 0 0.75rem;
  padding: 0.35rem 0;
  transition: padding 0.2s ease-out;
}
.detail-tabs-bar--stuck {
  padding-top: 0.5rem;
}
.detail-tab-panels {
  /* Clip the slide-in without making a scroll container (keeps sticky children working). */
  overflow-x: clip;
}
.detail-tab-panel {
  /* Short tabs still fill the view, so the stuck bar does not jump when switching. */
  min-height: 70vh;
}
.detail-tab-panel > .detail-section:first-child,
.detail-tab-panel > .detail-overview:first-child > .detail-section:first-child {
  border-top: none;
  padding-top: 0.25rem;
}
.detail-tab-forward-enter-active,
.detail-tab-back-enter-active {
  transition:
    opacity 0.2s ease-out,
    transform 0.28s cubic-bezier(0.22, 1, 0.36, 1);
}
.detail-tab-forward-enter-from {
  opacity: 0;
  transform: translateX(1.25rem);
}
.detail-tab-back-enter-from {
  opacity: 0;
  transform: translateX(-1.25rem);
}
/* The old panel goes at once; only the new one animates in. */
.detail-tab-forward-leave-active,
.detail-tab-back-leave-active {
  display: none;
}
@media (prefers-reduced-motion: reduce) {
  .detail-tab-forward-enter-active,
  .detail-tab-back-enter-active {
    transition: opacity 0.12s ease-out;
  }
  .detail-tab-forward-enter-from,
  .detail-tab-back-enter-from {
    transform: none;
  }
  .detail-tabs-bar {
    transition: none;
  }
}
.detail-overview {
  display: grid;
  gap: 1.5rem 2rem;
}
.detail-section-wide {
  grid-column: 1 / -1;
}
.detail-cancelled-banner {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  margin: 0 0 1.5rem;
  padding: 0.75rem 1rem;
  border-radius: var(--radius);
  border: 1px solid color-mix(in srgb, #b91c1c 35%, transparent);
  background: color-mix(in srgb, #b91c1c 10%, transparent);
  color: #b91c1c;
  font-size: var(--text-sm);
  font-weight: 600;
  line-height: 1.4;
}
.detail-cancelled-banner .bi {
  font-size: 1.1rem;
  flex-shrink: 0;
}
.detail-loading,
.detail-error {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  color: var(--color-text-muted);
}
.detail-error {
  color: var(--color-error, #dc2626);
}
.spin {
  animation: spin 0.8s linear infinite;
}
@keyframes spin {
  to { transform: rotate(360deg); }
}
.detail-section {
  margin-bottom: 1.5rem;
  padding: 1rem 0;
  border-top: 1px solid var(--color-border);
}
.detail-section-title {
  font-size: var(--text-sm);
  font-weight: 600;
  color: var(--color-text-muted);
  text-transform: uppercase;
  letter-spacing: 0.03em;
  margin: 0 0 0.75rem;
}
.detail-meta {
  display: grid;
  grid-template-columns: auto 1fr;
  gap: 0.35rem 1.5rem;
  margin: 0;
}
.detail-meta dt {
  align-self: start;
  padding-top: 0.12rem;
  font-size: var(--text-sm);
  color: var(--color-text-muted);
  margin: 0;
}
.detail-meta dd {
  font-size: var(--text-base);
  color: var(--color-text);
  margin: 0;
}
.detail-meta-extra {
  display: block;
  font-size: var(--text-sm);
  color: var(--color-text-muted);
  margin-top: 0.15rem;
}
.detail-address-label {
  font-size: var(--text-sm);
  font-weight: 600;
  color: var(--color-text-muted);
  margin: 0 0 0.25rem;
}
.detail-address {
  font-size: var(--text-base);
  color: var(--color-text);
  margin: 0 0 0.75rem;
  white-space: pre-line;
}
.detail-address:last-child {
  margin-bottom: 0;
}
.detail-section-addresses,
.detail-co-coaches-wrap {
  scroll-margin-top: 5rem;
}
.detail-co-coach-banner {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  justify-content: space-between;
  gap: 0.75rem;
  padding: 0.75rem 1rem;
  margin: 0 0 0.75rem;
  border-radius: var(--radius);
  border: 1px solid var(--color-border);
  background: var(--color-accent-soft);
}
.detail-co-coach-banner-text {
  margin: 0;
  font-size: var(--text-sm);
  color: var(--color-text);
  line-height: 1.45;
  flex: 1;
  min-width: 12rem;
}
.detail-co-coach-banner-dismiss {
  flex-shrink: 0;
}
.detail-co-coaches-wrap .detail-subsection-title {
  margin-top: 0;
}
.detail-subsection-title {
  font-size: var(--text-sm);
  font-weight: 600;
  color: var(--color-text-muted);
  margin: 1rem 0 0.5rem;
}
.detail-empty-hint {
  font-size: var(--text-sm);
  color: var(--color-text-muted);
  margin: 0 0 0.75rem;
  font-style: italic;
}
.detail-players-block {
  margin-bottom: 0.5rem;
}
.detail-players-empty {
  margin: 0 0 0.75rem;
  font-size: var(--text-sm);
  color: var(--color-text-muted);
}
.detail-players-wrap {
  margin: 0 0 0.75rem;
  border: 1px solid color-mix(in srgb, var(--color-border) 80%, transparent);
  border-radius: calc(var(--radius) + 2px);
  background: color-mix(in srgb, var(--color-bg-muted) 32%, var(--color-bg));
  overflow: auto;
}
.detail-players-table {
  --player-control-h: 2.25rem;
  width: 100%;
  min-width: 44rem;
  border-collapse: collapse;
  font-size: var(--text-sm);
}
.detail-players-table th {
  padding: 0.55rem 0.7rem;
  text-align: left;
  font-size: 0.75rem;
  font-weight: 600;
  color: var(--color-text-muted);
  border-bottom: 1px solid color-mix(in srgb, var(--color-border) 85%, transparent);
}
.detail-players-table td {
  padding: 0.45rem 0.7rem;
  vertical-align: middle;
  border-bottom: 1px solid color-mix(in srgb, var(--color-border) 55%, transparent);
}
.detail-players-table th:first-child,
.detail-players-table td:first-child {
  padding-left: 0.9rem;
}
.detail-players-table tbody tr:last-child td {
  border-bottom: none;
}
.detail-players-row--warn td {
  background: color-mix(in srgb, #b45309 7%, transparent);
}
.detail-players-row--edit td {
  background: color-mix(in srgb, var(--color-bg) 78%, var(--color-accent-soft));
}
.detail-players-note td {
  padding-top: 0;
  background: transparent;
}
.detail-players-note p {
  margin: 0 0 0.35rem;
}
.detail-players-actions-col,
.detail-players-actions-cell {
  width: 1%;
  white-space: nowrap;
  text-align: right;
}
.detail-sr {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
  border: 0;
}
.detail-player-input {
  box-sizing: border-box;
  width: 100%;
  height: var(--player-control-h);
  min-height: var(--player-control-h);
  margin: 0;
  padding: 0 0.55rem;
  font-size: var(--text-sm);
  font-family: inherit;
  line-height: 1.2;
  color: var(--color-text);
  background-color: #fff;
  border: 1px solid var(--color-border);
  border-radius: var(--radius);
}
html[data-theme='dark'] .detail-player-input {
  background-color: var(--liquid-bg-deep);
}
.detail-player-input--invalid {
  border-color: var(--color-error, #dc2626);
}
.detail-player-input[type='date']::-webkit-datetime-edit,
.detail-player-input[type='date']::-webkit-datetime-edit-fields-wrapper {
  padding: 0;
  line-height: 1.2;
}
.detail-player-warning,
.detail-player-missing {
  display: inline-flex;
  align-items: center;
  gap: 0.3rem;
  font-size: var(--text-sm);
  font-weight: 600;
  color: var(--color-warning, #b45309);
}
.detail-player-select-wrap {
  width: 100%;
  min-width: 0;
}
.detail-player-select-wrap :deep(.custom-select-trigger) {
  box-sizing: border-box;
  height: var(--player-control-h);
  min-height: var(--player-control-h);
  padding-top: 0;
  padding-bottom: 0;
}
.detail-player-actions {
  display: inline-flex;
  align-items: center;
  justify-content: flex-end;
  gap: 0.35rem;
}
.detail-players-row--edit .detail-player-actions .detail-btn {
  box-sizing: border-box;
  height: var(--player-control-h);
  min-height: var(--player-control-h);
  padding: 0 0.75rem;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}
.detail-players-toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.5rem;
  margin-top: 0;
}

@media (min-width: 960px) {
  .detail-view {
    max-width: 78rem;
  }
  .detail-overview {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
.detail-btn {
  font-size: var(--text-sm);
  padding: 0.35rem 0.75rem;
  border-radius: var(--radius);
  border: 1px solid var(--color-border);
  background: var(--color-bg);
  cursor: pointer;
  color: var(--color-text);
}
.detail-btn-primary {
  background: var(--color-accent);
  color: var(--color-on-accent);
  border-color: var(--color-accent);
  font-weight: 600;
}

.detail-btn-primary:hover:not(:disabled) {
  background: var(--color-accent-hover);
  border-color: var(--color-accent-hover);
}

.detail-btn-primary:disabled {
  opacity: 0.5;
  cursor: not-allowed;
  color: var(--color-on-accent);
}
.detail-btn-ghost {
  padding: 0.25rem;
  border: none;
  background: transparent;
  color: var(--color-text-muted);
}
.detail-saving-hint {
  font-size: var(--text-sm);
  color: var(--color-text-muted);
  margin-top: 0.5rem;
}
.detail-coaches-dd {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 0.45rem;
}
.detail-coaches-empty {
  margin: 0;
  font-size: var(--text-sm);
  color: var(--color-text-muted);
}
.detail-coaches-add {
  display: inline-flex;
  align-items: center;
  gap: 0.4rem;
}
.detail-coaches {
  display: flex;
  flex-direction: column;
  gap: 0.35rem;
  font-size: var(--text-base);
  color: var(--color-text);
  margin: 0;
  width: 100%;
}
.detail-coach-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.35rem 0.75rem;
  width: 100%;
}
.detail-coach-row + .detail-coach-row {
  padding-top: 0.35rem;
  border-top: 1px solid var(--color-border, rgba(0, 0, 0, 0.08));
}
.detail-coach-name {
  display: inline-flex;
  flex-direction: column;
  min-width: 0;
}
.detail-players-muted {
  font-size: var(--text-sm);
  color: var(--color-text-muted);
}
.detail-hint {
  font-size: var(--text-sm);
  color: var(--color-text-muted);
  margin: 0 0 0.75rem;
}
.detail-lock {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 0.65rem;
  margin: 1rem 0 0.75rem;
  padding: 0.75rem 1rem;
  border-radius: var(--radius);
  border: 1px solid color-mix(in srgb, #b45309 40%, transparent);
  background: color-mix(in srgb, #b45309 12%, transparent);
}
.detail-lock p {
  margin: 0;
  font-size: var(--text-sm);
  font-weight: 600;
  line-height: 1.45;
  color: var(--color-text);
}
.detail-lock-fallback {
  font-weight: 500;
  color: var(--color-text-muted);
}
.detail-lock-contacts {
  display: flex;
  flex-direction: column;
  gap: 0.65rem;
  width: 100%;
}
.detail-lock-contacts-label {
  margin: 0;
  font-size: var(--text-sm);
  font-weight: 600;
}
.detail-lock-contact {
  display: flex;
  flex-direction: column;
  gap: 0.1rem;
  margin: 0;
  font-size: var(--text-sm);
  font-weight: 500;
  line-height: 1.45;
}
.detail-lock-contact a {
  color: inherit;
  font-weight: 600;
  width: fit-content;
}
.detail-lock-contact-infos {
  white-space: pre-line;
}
.rp-modal-backdrop {
  position: fixed;
  inset: 0;
  z-index: 10040;
  background: var(--liquid-modal-scrim-bg, rgba(6, 6, 8, 0.78));
  backdrop-filter: blur(var(--liquid-modal-scrim-blur)) saturate(var(--liquid-saturate));
  -webkit-backdrop-filter: blur(var(--liquid-modal-scrim-blur)) saturate(var(--liquid-saturate));
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 1rem;
  box-sizing: border-box;
}
.rp-modal-dialog {
  width: 100%;
  max-width: 28rem;
  max-height: min(92vh, 720px);
  overflow: auto;
  background: var(--liquid-popover-fill, var(--color-bg));
  color: var(--color-text);
  border-radius: var(--radius-xl, var(--radius));
  border: 1px solid var(--color-border);
  box-shadow: var(--shadow-lg, 0 12px 40px rgba(0, 0, 0, 0.2));
}
.rp-modal-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 0.75rem;
  padding: 1rem 1rem 0.5rem;
  border-bottom: 1px solid var(--color-border);
}
.rp-modal-title {
  margin: 0;
  font-size: 1.1rem;
  font-weight: 700;
}
.rp-modal-close {
  flex-shrink: 0;
  border: none;
  background: transparent;
  color: var(--color-text-muted);
  cursor: pointer;
  padding: 0.25rem;
  border-radius: var(--radius);
  line-height: 1;
}
.rp-modal-body {
  padding: 1rem;
}
.rp-modal-lead {
  margin: 0 0 0.75rem;
  font-size: var(--text-sm);
  line-height: 1.5;
  color: var(--color-text-muted);
}
.rp-modal-label {
  display: flex;
  flex-direction: column;
  gap: 0.35rem;
  font-size: var(--text-sm);
  font-weight: 600;
}
.rp-modal-input {
  width: 100%;
  min-height: 8rem;
  padding: 0.45rem 0.6rem;
  font: inherit;
  font-weight: 400;
  border-radius: var(--radius);
  border: 1px solid var(--color-border);
  background: var(--color-bg);
  color: var(--color-text);
  box-sizing: border-box;
  resize: vertical;
}
.rp-modal-input--line {
  min-height: 2.5rem;
  height: 2.5rem;
  resize: none;
}
.rp-modal-info {
  margin: 0.75rem 0 0;
  font-size: var(--text-sm);
  line-height: 1.45;
}
.rp-modal-success {
  margin: 0;
  font-size: var(--text-sm);
  line-height: 1.5;
}
.rp-modal-error {
  margin: 0.75rem 0 0;
  font-size: var(--text-sm);
  color: var(--color-error, #dc2626);
}
.rp-modal-foot {
  display: flex;
  justify-content: flex-end;
  gap: 0.5rem;
  margin-top: 1rem;
}
.detail-complete {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  margin: 0 0 0.75rem;
  font-size: var(--text-sm);
}
.detail-hint-sm {
  margin-bottom: 0.5rem;
}
.detail-event-current {
  font-size: var(--text-base);
  font-weight: 500;
  color: var(--color-text);
  margin: 0;
}
.detail-field-hint,
.detail-message {
  font-size: var(--text-sm);
  margin: 0.5rem 0 0;
  display: flex;
  align-items: center;
  gap: 0.35rem;
}
.detail-message-error {
  color: var(--color-error, #dc2626);
}
.detail-message-success {
  color: #16a34a;
}
</style>
