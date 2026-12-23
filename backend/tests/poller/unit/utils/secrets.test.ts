import { describe, expect, it } from 'vitest'
import { randomCode, safeEqual } from '../../../../src/utils/secrets.js'

describe('safeEqual', () => {
  it.each([
    ['abc', 'abc', true],
    ['abc', 'abd', false],
    ['abc', 'abcd', false],
    ['', '', true],
  ])('unit_compares_%j_and_%j', (a, b, expected) => {
    expect(safeEqual(a, b)).toBe(expected)
  })
})

describe('randomCode', () => {
  it('unit_has_the_asked_length_and_no_ambiguous_character', () => {
    expect(randomCode(500)).toMatch(/^[A-HJ-NP-Z2-9]{500}$/)
  })

  it('unit_changes_at_each_call', () => {
    expect(randomCode(12)).not.toBe(randomCode(12))
  })
})
