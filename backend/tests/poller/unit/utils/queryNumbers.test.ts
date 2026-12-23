import { describe, expect, it } from 'vitest'
import { clampedInt, lineCount } from '../../../../src/utils/queryNumbers.js'

describe('clampedInt', () => {
  it.each([
    [undefined, 20],
    ['abc', 20],
    ['7.9', 7],
    ['0', 1],
    ['99999', 1000],
  ])('%s -> %s', (value, expected) => {
    expect(clampedInt(value, 20, 1, 1000)).toBe(expected)
  })
})

describe('lineCount', () => {
  it.each([
    [undefined, 200],
    ['-5', 200],
    ['50', 50],
    ['99999', 1000],
  ])('%s -> %s', (value, expected) => {
    expect(lineCount(value, 1000)).toBe(expected)
  })
})
