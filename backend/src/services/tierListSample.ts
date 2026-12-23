import { getStatsLimits } from './StatsLimitsService.js'

/** Défauts ; valeurs effectives dans Gestion > Stats (StatsLimitsService). */
export function tierListMinGames(totalMatches: number): number {
  const { tierListMinGames: floor, tierListMinPickPct } = getStatsLimits()
  const rel = Math.ceil(Math.max(0, totalMatches) * (tierListMinPickPct / 100))
  return Math.max(floor, rel)
}

/** Pickrate d'un rôle = parties / matchs ; chaque match a 2 joueurs par rôle. */
export function rolePickrate(games: number, roleTotalGames: number): number {
  if (!(roleTotalGames > 0)) return 0
  return games / (roleTotalGames / 2)
}
