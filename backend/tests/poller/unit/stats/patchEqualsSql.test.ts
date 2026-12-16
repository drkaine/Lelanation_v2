import { describe, expect, it } from 'vitest'
import {
  buildProgressionOldestOnlySql,
  buildProgressionSinceSql,
  patchEqualsSql,
} from '../../../../src/stats/statsPatchQuery.js'

/** Les patchs sont stockés en major.minor : égalité stricte (index, partition), jamais de LIKE. */
describe('patchEqualsSql', () => {
  it('une version → égalité, normalisée en major.minor', () => {
    expect(patchEqualsSql('cs.patch', ['16.24'])).toBe("cs.patch = '16.24'")
    expect(patchEqualsSql('cs.patch', ['16.24.1'])).toBe("cs.patch = '16.24'")
  })

  it('plusieurs versions → IN dédoublonné', () => {
    expect(patchEqualsSql('m.patch', ['16.23', '16.24', '16.24.3'])).toBe("m.patch IN ('16.23','16.24')")
  })

  it('16.2 ne capture plus 16.20–16.24', () => {
    expect(patchEqualsSql('m.patch', ['16.2'])).not.toContain('LIKE')
  })

  it('échappe et ignore les vides ; aucune version = null', () => {
    expect(patchEqualsSql('m.patch', [])).toBeNull()
    expect(patchEqualsSql('m.patch', ['', '  '])).toBeNull()
    expect(patchEqualsSql('m.patch', ["16.1'x"])).toContain("16.1''x")
  })
})

describe('progression sans LIKE', () => {
  it('ref seul = égalité', () => {
    expect(buildProgressionOldestOnlySql('ac', '16.11')).toBe("ac.game_version = '16.11'")
  })

  it('depuis ref = IN des patchs de la fenêtre', () => {
    expect(buildProgressionSinceSql('ac', '16.11', null, ['16.10', '16.11', '16.12'])).toBe(
      "ac.game_version IN ('16.11','16.12')",
    )
    expect(buildProgressionSinceSql('ac', '16.11', null, ['16.10'])).toBe('FALSE')
  })
})
