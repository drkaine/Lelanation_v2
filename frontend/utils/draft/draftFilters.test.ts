import { describe, expect, it } from 'vitest'
import { draftApiQuery, draftFiltersQuery, parseDraftList, toggleDraftValue } from './draftFilters'

describe('parseDraftList', () => {
  it('virgules ou tableau, trim, dédoublonne, ignore le vide', () => {
    expect(parseDraftList('16.22, 16.23,,16.22')).toEqual(['16.22', '16.23'])
    expect(parseDraftList(['GOLD', 'PLATINUM,GOLD'])).toEqual(['GOLD', 'PLATINUM'])
    expect(parseDraftList(undefined)).toEqual([])
    expect(parseDraftList(null)).toEqual([])
  })
  it('filtre sur une liste autorisée', () => {
    expect(parseDraftList('GOLD,FOO', ['GOLD', 'SILVER'])).toEqual(['GOLD'])
  })
})

describe('toggleDraftValue', () => {
  it('ajoute ou retire', () => {
    expect(toggleDraftValue(['a'], 'b')).toEqual(['a', 'b'])
    expect(toggleDraftValue(['a', 'b'], 'a')).toEqual(['b'])
  })
})

describe('draftApiQuery', () => {
  it('patchs et rangs en listes ; aucun rang = ALL', () => {
    expect(draftApiQuery({ patches: ['16.22', '16.23'], ranks: [] })).toBe(
      'patch=16.22%2C16.23&rankTier=ALL'
    )
    expect(draftApiQuery({ patches: [], ranks: ['GOLD', 'PLATINUM'] })).toBe(
      'rankTier=GOLD%2CPLATINUM'
    )
  })
})

describe('draftFiltersQuery', () => {
  it('omet les listes vides', () => {
    expect(draftFiltersQuery({ patches: ['16.23'], ranks: [] })).toEqual({ version: '16.23' })
    expect(draftFiltersQuery({ patches: [], ranks: ['GOLD', 'SILVER'] })).toEqual({
      rank: 'GOLD,SILVER',
    })
  })
})
