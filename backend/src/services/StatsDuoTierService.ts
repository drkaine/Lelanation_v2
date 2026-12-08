/**
 * Duo tier list from agg_champion_duo_role_stats, filtered by roles (0 = all pairs, 1 = pairs
 * with that role, 2 = that pair). Ranks run 1..N over the filtered list.
 * Scoring and tiers: `duoTierScoring.ts`.
 */
import { queryRawUnsafe, isDatabaseConfigured } from '../db/query.js'
import { cohortSqlWhere } from '../stats/cohortSqlWhere.js'
import { toQueryStringArrayParam } from '../utils/statsFilters.js'
import { matchVersionedAggFrom } from './statsAggArchive.js'
import { getStatsLimits } from './StatsLimitsService.js'
import { duoPairsForRoles, resolveDuoRoles, scoreDuoCells } from './duoTierScoring.js'
import type { BotlaneVsDuoRow } from './StatsBotlaneVsBotlaneService.js'

export type DuoTierRow = BotlaneVsDuoRow & { synergyPp: number; roleA: string; roleB: string }

export interface GetDuoTierResult {
  version: string | null
  rankTier: string | null
  roles: string[]
  rows: DuoTierRow[]
}

export async function getDuoTierTable(
  version: string,
  rankTier: string | string[] | null | undefined,
  rolesRaw: unknown,
  duoTypeRaw?: unknown,
): Promise<GetDuoTierResult | null> {
  if (!isDatabaseConfigured()) return null
  const roles = resolveDuoRoles(rolesRaw, duoTypeRaw)
  const pairs = duoPairsForRoles(roles)
  const pairSql = pairs.map((p) => `('${p.roleA}','${p.roleB}')`).join(', ')
  const roleSql = [...new Set(pairs.flatMap((p) => [p.roleA, p.roleB]))].map((r) => `'${r}'`).join(', ')
  const minGames = getStatsLimits().botlaneMinGames

  const duoFrom = await matchVersionedAggFrom('agg_champion_duo_role_stats', version, 'duo')
  const coreFrom = await matchVersionedAggFrom('agg_champion_core_stats', version, 'ac')
  const duoWhere = cohortSqlWhere('duo', { version, rankTier })

  const raw = await queryRawUnsafe<
    Array<{ a_id: number; b_id: number; role_a: string; role_b: string; games: bigint; wins: bigint }>
  >(`
    SELECT duo.champion_id AS a_id, duo.ally_champion_id AS b_id,
      duo.role AS role_a, duo.ally_role AS role_b,
      SUM(duo.count_game)::bigint AS games, SUM(duo.count_win)::bigint AS wins
    FROM ${duoFrom}
    WHERE ${duoWhere} AND (duo.role, duo.ally_role) IN (${pairSql})
    GROUP BY duo.champion_id, duo.ally_champion_id, duo.role, duo.ally_role
    HAVING SUM(duo.count_game) >= ${minGames}
  `)

  const coreWhere = cohortSqlWhere('ac', { version, rankTier })
  const solo = await queryRawUnsafe<Array<{ champion_id: number; role: string; games: bigint; wins: bigint }>>(`
    SELECT ac.champion_id, ac.role, SUM(ac.count_game)::bigint AS games, SUM(ac.count_win)::bigint AS wins
    FROM ${coreFrom}
    WHERE ${coreWhere} AND ac.role IN (${roleSql})
    GROUP BY ac.champion_id, ac.role
  `)
  const wrByChampionRole = new Map<string, number>()
  for (const r of solo) {
    const g = Number(r.games ?? 0)
    if (g > 0) wrByChampionRole.set(`${Number(r.champion_id)}|${String(r.role).toUpperCase()}`, Number(r.wins) / g)
  }

  const scored = scoreDuoCells(
    raw.map((r) => ({
      aId: Number(r.a_id),
      bId: Number(r.b_id),
      roleA: String(r.role_a).toUpperCase(),
      roleB: String(r.role_b).toUpperCase(),
      games: Number(r.games),
      wins: Number(r.wins),
    })),
    { roleA: '', roleB: '', wrByChampionRole },
  )

  return {
    version: toQueryStringArrayParam(version).join(',') || null,
    rankTier: toQueryStringArrayParam(rankTier).map((x) => x.toUpperCase()).join(',') || null,
    roles,
    rows: scored.map((r) => ({
      rank: r.rank,
      adcId: r.aId,
      supportId: r.bId,
      roleA: r.roleA,
      roleB: r.roleB,
      oppAdcId: 0,
      oppSupportId: 0,
      games: r.games,
      wins: r.wins,
      winrate: r.winrate,
      deltaVsPeersPp: r.deltaVsPeersPp,
      synergyPp: Number(r.synergyPp.toFixed(2)),
      note: r.note,
      tier: r.tier,
    })),
  }
}
