import { describe, expect, it } from 'vitest'
import type { CalculatedStats, Champion } from '@lelanation/shared-types'
import {
  championWithStatsForBuild,
  formatHealthPoolValue,
  formatResourcePoolValue,
  resolveChampionStatsForBuild,
  resolveHeaderStatAtRank,
  resolveResourceStatLabel,
  theorycraftExportToChampionStats,
  toTheorycraftBuildStats,
} from '../theorycraftStats'

describe('theorycraftStats', () => {
  it('sépare la stat totale du bonus apporté par runes et objets', () => {
    const champion = {
      stats: {
        hp: 600,
        hpperlevel: 100,
        attackdamage: 60,
        attackdamageperlevel: 3,
        armor: 30,
        armorperlevel: 4,
        spellblock: 32,
        spellblockperlevel: 2,
        attackspeed: 0.625,
        movespeed: 340,
      },
    } as unknown as Champion
    const calculated = {
      health: 900,
      attackDamage: 100,
      armor: 75,
      magicResist: 52,
      attackSpeed: 0.78125,
      movementSpeed: 385,
      lethality: 18,
    } as CalculatedStats

    expect(toTheorycraftBuildStats(calculated, champion, 1)).toMatchObject({
      bonusHP: 300,
      bonusAD: 40,
      armor: 75,
      bonusArmor: 45,
      magicResist: 52,
      bonusMagicResist: 20,
      attackSpeed: 0.78125,
      bonusAttackSpeed: 0.25,
      moveSpeed: 385,
      bonusMoveSpeed: 45,
      lethality: 18,
    })
    // Niveau 18 : la croissance du champion (30 + 4 × 17 = 98) n'est pas un bonus.
    expect(
      toTheorycraftBuildStats({ ...calculated, armor: 143 }, champion, 18).bonusArmor
    ).toBeCloseTo(45, 5)
  })

  it('applies build CDR to cooldown header stat at selected rank', () => {
    const stat = {
      key: 'cooldown',
      label: 'CD',
      valueText: '6 / 5.5 / 5 / 4.5 / 4',
    }
    const rank1 = resolveHeaderStatAtRank(stat, 1, { cooldownReduction: 0.4 })
    expect(rank1.valueText).toBe('3.6')

    const rank3 = resolveHeaderStatAtRank(stat, 3, { cooldownReduction: 0.4 })
    expect(rank3.valueText).toBe('3')
  })

  it('leaves non-cooldown header stats unchanged aside from rank slicing', () => {
    const stat = {
      key: 'cost',
      label: 'Cost',
      valueText: '30 / 35 / 40 / 45 / 50 Mana',
    }
    expect(resolveHeaderStatAtRank(stat, 1).valueText).toBe('30 Mana')
    expect(resolveHeaderStatAtRank(stat, 2, { cooldownReduction: 0.5 }).valueText).toBe('35 Mana')
    expect(resolveHeaderStatAtRank(stat, 5).valueText).toBe('50 Mana')
  })

  it('converts theorycraft baseStats/growthStats to DDragon stats', () => {
    const stats = theorycraftExportToChampionStats(
      {
        hp: 580,
        mp: 490,
        armor: 18,
        magicResist: 32,
        attackDamage: 52,
        attackSpeed: 0.625,
        attackRange: 550,
        movespeed: 340,
        hpRegen: 6.5,
        mpRegen: 8,
      },
      {
        hp: 108,
        mp: 26,
        armor: 4.7,
        magicResist: 1.3,
        attackDamage: 2.7,
        attackSpeed: 2.24,
        hpRegen: 0.6,
        mpRegen: 0.8,
      }
    )

    expect(stats?.hp).toBe(580)
    expect(stats?.attackdamage).toBe(52)
    expect(stats?.hpperlevel).toBe(108)
  })

  it('resolves stats from theorycraft champion export', () => {
    // Theorycraft exports carry baseStats/growthStats but no Data Dragon `stats` block.
    const champion: Champion = JSON.parse(
      JSON.stringify({
        id: 'Veigar',
        key: '45',
        name: 'Veigar',
        title: 'Tiny Master of Evil',
        image: { full: 'Veigar.png' },
        baseStats: {
          hp: 580,
          attackDamage: 52,
        },
        growthStats: {
          hp: 108,
          attackDamage: 2.7,
        },
      })
    )

    const resolved = resolveChampionStatsForBuild(champion)
    expect(resolved?.hp).toBe(580)
    expect(resolved?.attackdamage).toBe(52)

    const withStats = championWithStatsForBuild(champion)
    expect(withStats.stats.hp).toBe(580)
  })

  it('formats health and resource pools as current/max', () => {
    expect(formatHealthPoolValue(2147)).toBe('2147/2147')
    expect(formatResourcePoolValue(1320, 'Mana')).toBe('1320/1320')
    expect(formatResourcePoolValue(200, 'Energy')).toBe('200/200')
    expect(formatResourcePoolValue(200, 'Énergie')).toBe('200/200')
    expect(formatResourcePoolValue(500, 'None')).toBe('0/0')
    expect(formatResourcePoolValue(500, 'Aucune')).toBe('0/0')
  })

  it('resolves resource labels from champion partype', () => {
    expect(resolveResourceStatLabel('Mana', 'fr')).toBe('Mana')
    expect(resolveResourceStatLabel('Energy', 'en')).toBe('Energy')
    expect(resolveResourceStatLabel('Énergie', 'fr')).toBe('Énergie')
    expect(resolveResourceStatLabel('None', 'en')).toBe('Mana')
    expect(resolveResourceStatLabel('Fury', 'fr')).toBe('Fureur')
  })
})
