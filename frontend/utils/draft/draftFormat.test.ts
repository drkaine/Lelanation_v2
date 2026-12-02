import { describe, expect, it } from 'vitest'
import { formatDraftDelta, formatDraftPercent, draftDeltaTone } from './draftFormat'

describe('draftFormat', () => {
  it('pourcentage à une décimale', () => {
    expect(formatDraftPercent(0.5234)).toBe('52.3%')
  })
  it('delta signé en points', () => {
    expect(formatDraftDelta(0.0123)).toBe('+1.2')
    expect(formatDraftDelta(-0.004)).toBe('−0.4')
    expect(formatDraftDelta(0.0001)).toBe('0.0')
  })
  it('ton : seuil ±0,5 point', () => {
    expect(draftDeltaTone(0.01)).toBe('good')
    expect(draftDeltaTone(-0.01)).toBe('bad')
    expect(draftDeltaTone(0.002)).toBe('neutral')
  })
})
