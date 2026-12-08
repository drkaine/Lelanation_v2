import { describe, expect, it } from 'vitest'
import { DUO_ROLES, parseDuoRolesQuery, toggleDuoRole } from './duoTypes'

describe('duo role filter', () => {
  it('5 roles, backend names', () => {
    expect(DUO_ROLES).toEqual(['TOP', 'JUNGLE', 'MIDDLE', 'BOTTOM', 'UTILITY'])
  })
  it('query → 0 to 2 valid roles; SUPPORT = UTILITY; legacy duoType still read', () => {
    expect(parseDuoRolesQuery({})).toEqual([])
    expect(parseDuoRolesQuery({ duoRoles: 'top,support' })).toEqual(['TOP', 'UTILITY'])
    expect(parseDuoRolesQuery({ duoRoles: ['JUNGLE', 'x', 'JUNGLE', 'MIDDLE', 'TOP'] })).toEqual([
      'JUNGLE',
      'MIDDLE',
    ])
    expect(parseDuoRolesQuery({ duoType: 'TOP_JUNGLE' })).toEqual(['TOP', 'JUNGLE'])
    expect(parseDuoRolesQuery({ duoType: 'nope' })).toEqual([])
  })
  it('toggle: add, remove, a third role replaces the oldest', () => {
    expect(toggleDuoRole([], 'TOP')).toEqual(['TOP'])
    expect(toggleDuoRole(['TOP'], 'TOP')).toEqual([])
    expect(toggleDuoRole(['TOP'], 'JUNGLE')).toEqual(['TOP', 'JUNGLE'])
    expect(toggleDuoRole(['TOP', 'JUNGLE'], 'MIDDLE')).toEqual(['JUNGLE', 'MIDDLE'])
  })
})
