import { describe, expect, it } from 'vitest'
import { buildPollerRegionRows } from '../../../../src/services/AdminPollerRegionsService.js'

const NOW = new Date('2026-11-30T12:00:00Z')
const minutesAgo = (m: number) => new Date(NOW.getTime() - m * 60_000)

describe('buildPollerRegionRows', () => {
  it('merges players and matches per region, normalizes case and maps cluster', () => {
    const rows = buildPollerRegionRows({
      now: NOW,
      players: [
        { region: 'EUW1', total: 100, created1h: 5, seen1h: 40 },
        { region: 'kr', total: 10, created1h: 0, seen1h: 0 },
      ],
      matches: [
        { region: 'euw1', total: 500, created1h: 30, created24h: 300, lastAt: minutesAgo(2) },
        { region: 'NA1', total: 50, created1h: 0, created24h: 4, lastAt: minutesAgo(60) },
      ],
    })

    expect(rows.map(r => r.region)).toEqual(['euw1', 'na1', 'kr'])
    expect(rows[0]).toEqual({
      region: 'euw1',
      cluster: 'europe',
      playersTotal: 100,
      playersNew1h: 5,
      playersSeen1h: 40,
      matchesTotal: 500,
      matches1h: 30,
      matches24h: 300,
      lastMatchAt: minutesAgo(2).toISOString(),
      lastMatchAgeSec: 120,
      status: 'live',
    })
    expect(rows[1]).toMatchObject({ cluster: 'americas', playersTotal: 0, status: 'slow' })
    expect(rows[2]).toMatchObject({ cluster: 'asia', matchesTotal: 0, status: 'idle', lastMatchAt: null })
  })

  it('flags a region stopped when its last match is older than 2 h', () => {
    const [row] = buildPollerRegionRows({
      now: NOW,
      players: [],
      matches: [{ region: 'eun1', total: 1, created1h: 0, created24h: 1, lastAt: minutesAgo(180) }],
    })
    expect(row.status).toBe('stopped')
  })

  it('puts unknown platforms in the "other" cluster', () => {
    const [row] = buildPollerRegionRows({
      now: NOW,
      players: [{ region: 'xx9', total: 1, created1h: 0, seen1h: 0 }],
      matches: [],
    })
    expect(row.cluster).toBe('other')
  })
})
