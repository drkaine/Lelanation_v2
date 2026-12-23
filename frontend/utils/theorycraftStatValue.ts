import type { TheorycraftBuildStats } from '../types/theorycraft'

export function normalizeStatKey(key: string): string {
  return key.toLowerCase().replace(/[^a-z0-9]/g, '')
}

const STAT_ALIASES: Record<string, keyof TheorycraftBuildStats> = {
  ap: 'AP',
  abilitypower: 'AP',
  totalad: 'totalAD',
  attackdamage: 'totalAD',
  bonusad: 'bonusAD',
  bonusattackdamage: 'bonusAD',
  totalhp: 'totalHP',
  maxhp: 'totalHP',
  maxhealth: 'totalHP',
  totalhealth: 'totalHP',
  health: 'totalHP',
  // Le simulateur calcule les stats d'un champion à pleine vie.
  currenthp: 'totalHP',
  bonushp: 'bonusHP',
  bonushealth: 'bonusHP',
  armor: 'armor',
  bonusarmor: 'bonusArmor',
  magicresist: 'magicResist',
  bonusmagicresist: 'bonusMagicResist',
  spellblock: 'magicResist',
  maxmana: 'maxMana',
  mana: 'maxMana',
  critchance: 'critChance',
  critdamage: 'critDamage',
  attackspeed: 'attackSpeed',
  bonusattackspeed: 'bonusAttackSpeed',
  movespeed: 'moveSpeed',
  bonusmovespeed: 'bonusMoveSpeed',
  lethality: 'lethality',
  lifesteal: 'lifeSteal',
}

function resolveStat(stats: TheorycraftBuildStats, key: string): number | undefined {
  const value = stats[STAT_ALIASES[normalizeStatKey(key)] ?? (key as keyof TheorycraftBuildStats)]
  return Number.isFinite(value) ? Number(value) : undefined
}

/** Build stat a spell ratio scales on, whatever the spelling of its name. */
export function statValue(stats: TheorycraftBuildStats, key: string): number {
  return resolveStat(stats, key) ?? 0
}

/** False for what a build alone cannot tell: target stats, missing health. */
export function hasStatValue(stats: TheorycraftBuildStats, key: string): boolean {
  return resolveStat(stats, key) !== undefined
}

export interface RatioStats {
  stat?: unknown
  /** Second stat the first one is multiplied by. */
  per?: unknown
}

const ratioStats = ({ stat, per }: RatioStats): string[] =>
  [String(stat ?? ''), String(per ?? '')].filter((key, index) => index === 0 || key !== '')

/** Amount a ratio multiplies its coefficient by: one stat, or the product of two. */
export function ratioStatValue(ratio: RatioStats, read: (stat: string) => number): number {
  return ratioStats(ratio).reduce((product, stat) => product * read(stat), 1)
}

export function hasRatioStatValue(stats: TheorycraftBuildStats, ratio: RatioStats): boolean {
  return ratioStats(ratio).every(stat => hasStatValue(stats, stat))
}

/** Same as `statValue`, with target stats read on the defender. */
export function ratioStatValueForVsDamage(
  stat: string,
  attacker: TheorycraftBuildStats,
  defender: TheorycraftBuildStats,
  defenderCurrentHp = defender.totalHP
): number {
  switch (normalizeStatKey(stat)) {
    case 'targetmaxhp':
    case 'targetmaxhealth':
    case 'targethealth':
    case 'enemytotalhp':
    case 'maxhealth':
    case 'maxhp':
      return defender.totalHP
    case 'targetcurrenthp':
      return defenderCurrentHp
    case 'targetmissinghp':
      return Math.max(0, defender.totalHP - defenderCurrentHp)
    default:
      return statValue(attacker, stat)
  }
}
