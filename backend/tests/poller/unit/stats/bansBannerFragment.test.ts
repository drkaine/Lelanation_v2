import { describe, expect, test } from 'vitest'
import { sqlBansBannerFragment } from '../../../../src/stats/statsPatchQuery.js'

const count = (s: string, needle: string) => s.split(needle).length - 1

describe('sqlBansBannerFragment', () => {
  const sql = sqlBansBannerFragment('16.23')

  test('each ban counted once: one row per banner role, no team rows mixed in', () => {
    for (const col of ['count_banner_top', 'count_banner_jungle', 'count_banner_mid', 'count_banner_adc', 'count_banner_support']) {
      expect(count(sql, `${col} AS ban_count`) + count(sql, `, ${col},`)).toBe(1)
    }
    expect(sql).not.toContain('count_banner_team_100')
    expect(sql).not.toContain('count_banner_team_200')
  })

  test('maps each column to its own role', () => {
    expect(sql).toMatch(/count_banner_jungle[^\n]*'JUNGLE'/)
    expect(sql).toMatch(/count_banner_support[^\n]*'SUPPORT'/)
  })
})
