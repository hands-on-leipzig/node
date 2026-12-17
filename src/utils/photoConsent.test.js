import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { birthdayYmdBerlin, coachConsentKey, consentPersonsByKey, playerConsentKey } from './photoConsent.js'

describe('photo consent keys (same as FLOW TeamPhotoConsents)', () => {
  it('builds team member keys from name and Berlin birthday', () => {
    // 2015-03-10 00:30 in Berlin is still 2015-03-09 in UTC.
    const justAfterMidnightBerlin = Date.UTC(2015, 2, 9, 23, 30) / 1000
    assert.equal(birthdayYmdBerlin(justAfterMidnightBerlin), '2015-03-10')
    assert.equal(birthdayYmdBerlin('2014-05-05'), '2014-05-05')
    assert.equal(birthdayYmdBerlin(null), '')
    assert.equal(
      playerConsentKey({ firstname: ' Ada  Lou ', name: 'AHRENS', birthday: '2014-05-05' }),
      'p:ada lou|ahrens|2014-05-05',
    )
    assert.equal(playerConsentKey({ firstname: 'Cem', name: 'C', birthday: null }), 'p:cem|c|')
  })

  it('keys coaches by e-mail, else by name', () => {
    assert.equal(coachConsentKey({ firstname: 'Cora', lastname: 'Coach', email: 'Cora@Example.test ' }), 'c:cora@example.test')
    assert.equal(coachConsentKey({ firstname: 'Max', name: 'Manual' }), 'c:max|manual')
  })

  it('collects persons of all forms by key', () => {
    const map = consentPersonsByKey([
      { team: { id: 3 }, persons: [{ key: 'p:ada|a|2014-05-05', photo_consent: null }] },
    ])
    assert.equal(map.get('p:ada|a|2014-05-05').teamFormId, 3)
  })
})
