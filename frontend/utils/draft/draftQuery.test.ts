import { describe, expect, it } from 'vitest'
import { draftFromQuery, draftToQuery } from './draftQuery'

describe('draftQuery', () => {
  it('aller-retour, slots vides conservés', () => {
    const d = { ally: [1, null, 3, null, null], enemy: [null, null, null, null, 99] }
    const q = draftToQuery(d)
    expect(q).toEqual({ a: '1..3..', e: '....99' })
    expect(draftFromQuery(q)).toEqual(d)
  })
  it('draft vide → aucun paramètre', () => {
    expect(
      draftToQuery({ ally: [null, null, null, null, null], enemy: [null, null, null, null, null] })
    ).toEqual({})
  })
  it('entrée invalide ou absente → slots vides, doublons ignorés', () => {
    expect(draftFromQuery({ a: 'x.2.2', e: undefined })).toEqual({
      ally: [null, 2, null, null, null],
      enemy: [null, null, null, null, null],
    })
  })
})
