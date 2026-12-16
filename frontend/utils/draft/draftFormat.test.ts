import { describe, expect, it } from 'vitest'
import {
  formatDraftCrossCell,
  formatDraftDelta,
  formatDraftPercent,
  draftDeltaTone,
} from './draftFormat'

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

describe('formatDraftCrossCell', () => {
  it('tiret sans donnée, ≈ quand tous rôles confondus', () => {
    expect(formatDraftCrossCell(null)).toBe('—')
    expect(formatDraftCrossCell({ games: 0, winrate: null })).toBe('—')
    expect(formatDraftCrossCell({ games: 20, winrate: 0.5234 })).toBe('52.3%')
    expect(formatDraftCrossCell({ games: 40, winrate: 0.55, anyRole: true })).toBe('≈ 55.0%')
  })
})
