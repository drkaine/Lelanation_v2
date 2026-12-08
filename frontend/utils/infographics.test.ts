import { describe, expect, it } from 'vitest'
import {
  infographicFilename,
  infographicUrl,
  parseInfographicIndex,
  regionLabelKey,
  resolveInfographicSelection,
} from './infographics'

const index = parseInfographicIndex({
  patches: [
    { patch: '16.9', regions: ['ALL', 'EUW1'], langs: ['fr', 'en'], generatedAt: 'a' },
    { patch: '16.23', regions: ['ALL', 'EUW1', 'KR'], langs: ['fr', 'en'], generatedAt: 'b' },
    { patch: '../x', regions: ['ALL'], langs: ['fr'], generatedAt: 'c' },
    { nope: true },
  ],
})

describe('parseInfographicIndex', () => {
  it('keeps valid entries, newest patch first, drops unsafe ones', () => {
    expect(index.map(p => p.patch)).toEqual(['16.23', '16.9'])
  })
  it('garbage → empty list', () => {
    expect(parseInfographicIndex(null)).toEqual([])
    expect(parseInfographicIndex({ patches: 'x' })).toEqual([])
  })
  it('drops unsafe region codes', () => {
    const [p] = parseInfographicIndex({
      patches: [{ patch: '16.1', regions: ['ALL', 'EU W/..'], langs: ['fr'], generatedAt: '' }],
    })
    expect(p?.regions).toEqual(['ALL'])
  })
})

describe('resolveInfographicSelection', () => {
  it('defaults: latest patch, all regions, page locale', () => {
    expect(resolveInfographicSelection(index, {}, 'en')).toEqual({
      patch: '16.23',
      region: 'ALL',
      lang: 'en',
    })
  })
  it('keeps a valid patch / region; language always follows the site locale', () => {
    const urlQuery = { patch: '16.9', region: 'EUW1', lang: 'fr' }
    expect(resolveInfographicSelection(index, urlQuery, 'en')).toEqual({
      patch: '16.9',
      region: 'EUW1',
      lang: 'en',
    })
  })
  it('locale without infographic (e.g. de) → first available language', () => {
    expect(resolveInfographicSelection(index, {}, 'de')?.lang).toBe('fr')
  })
  it('region missing on that patch → ALL; unknown patch → latest', () => {
    expect(resolveInfographicSelection(index, { patch: '16.9', region: 'KR' }, 'fr')).toEqual({
      patch: '16.9',
      region: 'ALL',
      lang: 'fr',
    })
    expect(resolveInfographicSelection(index, { patch: '1.0' }, 'fr')?.patch).toBe('16.23')
  })
  it('empty index → null', () => {
    expect(resolveInfographicSelection([], {}, 'fr')).toBeNull()
  })
})

describe('urls and names', () => {
  it('image url and download filename', () => {
    const sel = { patch: '16.23', region: 'KR', lang: 'fr' as const }
    expect(infographicUrl(sel)).toBe('/infographics/16.23/fr-KR.png')
    expect(infographicFilename(sel)).toBe('lelanation-patch-16-23-kr-fr.png')
  })
  it('region label key: known code or raw', () => {
    expect(regionLabelKey('ALL')).toBe('all')
    expect(regionLabelKey('EUW1')).toBe('euw')
    expect(regionLabelKey('KR')).toBe('kr')
    expect(regionLabelKey('NA1')).toBeNull()
  })
})
