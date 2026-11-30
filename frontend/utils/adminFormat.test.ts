import { describe, expect, it } from 'vitest'
import {
  cronRunStatus,
  formatAdminAge,
  formatAdminCount,
  formatAdminRelative,
  pollerRegionTotals,
  summarizePollerRegions,
} from './adminFormat'

const NOW = Date.parse('2026-11-30T12:00:00Z')

describe('formatAdminRelative', () => {
  it('returns a dash for missing or invalid dates', () => {
    expect(formatAdminRelative(null, NOW)).toBe('—')
    expect(formatAdminRelative('nope', NOW)).toBe('—')
  })

  it('uses relative wording under one day', () => {
    expect(formatAdminRelative('2026-11-30T11:59:40Z', NOW)).toBe('à l’instant')
    expect(formatAdminRelative('2026-11-30T11:45:00Z', NOW)).toBe('il y a 15 min')
    expect(formatAdminRelative('2026-11-30T09:00:00Z', NOW)).toBe('il y a 3 h')
  })
})

describe('formatAdminAge', () => {
  it('formats seconds as s, min, h or j', () => {
    expect(formatAdminAge(null)).toBe('—')
    expect(formatAdminAge(42)).toBe('42 s')
    expect(formatAdminAge(600)).toBe('10 min')
    expect(formatAdminAge(7200)).toBe('2 h')
    expect(formatAdminAge(3 * 86400)).toBe('3 j')
  })
})

describe('formatAdminCount', () => {
  it('groups thousands and dashes missing values', () => {
    expect(formatAdminCount(null)).toBe('—')
    expect(formatAdminCount(1234567).replace(/\s/g, ' ')).toBe('1 234 567')
  })
})

describe('cronRunStatus', () => {
  it('is failed when the last failure is newer than the last success', () => {
    expect(cronRunStatus({ lastSuccessAt: '2026-01-01', lastFailureAt: '2026-01-02' })).toBe(
      'failed'
    )
    expect(cronRunStatus({ lastSuccessAt: null, lastFailureAt: '2026-01-02' })).toBe('failed')
  })

  it('is success or unknown otherwise', () => {
    expect(cronRunStatus({ lastSuccessAt: '2026-01-03', lastFailureAt: '2026-01-02' })).toBe(
      'success'
    )
    expect(cronRunStatus({ lastSuccessAt: null, lastFailureAt: null })).toBe('unknown')
  })
})

describe('poller regions', () => {
  const rows = [
    { matches1h: 10, matches24h: 100, playersTotal: 50, playersNew1h: 2, status: 'live' as const },
    { matches1h: 0, matches24h: 5, playersTotal: 20, playersNew1h: 0, status: 'stopped' as const },
    { matches1h: 1, matches24h: 9, playersTotal: 1, playersNew1h: 1, status: 'slow' as const },
  ]

  it('sums region counters', () => {
    expect(pollerRegionTotals(rows)).toEqual({
      matches1h: 11,
      matches24h: 114,
      playersTotal: 71,
      playersNew1h: 3,
    })
  })

  it('counts regions per status', () => {
    expect(summarizePollerRegions(rows)).toEqual({ live: 1, slow: 1, stopped: 1, idle: 0 })
  })
})
