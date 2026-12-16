import { describe, expect, it } from 'vitest'
import {
  draftApiQuery,
  draftFiltersQuery,
  draftVersionList,
  parseDraftList,
  toggleDraftValue,
} from './draftFilters'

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
      'patch=16.22%2C16.23&rankTier=ALL&layout=columns'
    )
    expect(draftApiQuery({ patches: [], ranks: ['GOLD', 'PLATINUM'] })).toBe(
      'rankTier=GOLD%2CPLATINUM&layout=columns'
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

describe('draftVersionList', () => {
  it('trie du patch le plus récent au plus ancien, quel que soit le volume', () => {
    const rows = [
      { version: '16.23', matchCount: 480419 },
      { version: '16.24', matchCount: 229180 },
      { version: '16.9', matchCount: 10 },
      { version: '16.22', matchCount: 17923 },
    ]
    expect(draftVersionList(rows)).toEqual(['16.24', '16.23', '16.22', '16.9'])
  })
})
