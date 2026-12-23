import { describe, expect, it } from 'vitest'
import type { TheorycraftBuildStats } from '../../types/theorycraft'
import {
  hasRatioStatValue,
  hasStatValue,
  ratioStatValue,
  ratioStatValueForVsDamage,
  statValue,
} from '../theorycraftStatValue'

const build = (overrides: Partial<TheorycraftBuildStats> = {}): TheorycraftBuildStats => ({
  level: 11,
  totalAD: 200,
  bonusAD: 100,
  AP: 50,
  totalHP: 2000,
  bonusHP: 500,
  armor: 80,
  magicResist: 40,
  maxMana: 900,
  critChance: 0.25,
  critDamage: 1.75,
  ...overrides,
})

describe('theorycraftStatValue', () => {
  it('lit une stat quelle que soit son orthographe', () => {
    const stats = build({ moveSpeed: 380, lifeSteal: 0.1 })
    expect(statValue(stats, 'abilityPower')).toBe(50)
    expect(statValue(stats, 'movespeed')).toBe(380)
    expect(statValue(stats, 'lifeSteal')).toBe(0.1)
  })

  it('compte les PV actuels à pleine vie, sans inventer les PV manquants', () => {
    expect(statValue(build(), 'currentHP')).toBe(2000)
    expect(statValue(build(), 'missingHP')).toBe(0)
    expect(hasStatValue(build(), 'missingHP')).toBe(false)
  })

  it('ne prend jamais les stats du joueur pour celles de la cible', () => {
    for (const stat of ['targetMaxHP', 'targetCurrentHP', 'targetMissingHP']) {
      expect(statValue(build(), stat)).toBe(0)
      expect(hasStatValue(build(), stat)).toBe(false)
    }
  })

  it('lit les PV de la cible sur le défenseur', () => {
    const defender = build({ totalHP: 3000 })
    const read = (stat: string, hp?: number) =>
      ratioStatValueForVsDamage(stat, build(), defender, hp)
    expect(read('targetMaxHP')).toBe(3000)
    expect(read('targetCurrentHP')).toBe(3000)
    expect(read('targetMissingHP')).toBe(0)
    expect(read('targetCurrentHP', 1200)).toBe(1200)
    expect(read('targetMissingHP', 1200)).toBe(1800)
    expect(read('totalHP')).toBe(2000)
  })

  it('multiplie les deux stats d’un ratio AD × chances de critique', () => {
    const read = (stat: string) => statValue(build(), stat)
    expect(ratioStatValue({ stat: 'totalAD' }, read)).toBe(200)
    expect(ratioStatValue({ stat: 'totalAD', per: 'critChance' }, read)).toBe(50)
    expect(hasRatioStatValue(build(), { stat: 'totalAD', per: 'critChance' })).toBe(true)
    expect(hasRatioStatValue(build(), { stat: 'totalAD', per: 'targetMaxHP' })).toBe(false)
  })
})
