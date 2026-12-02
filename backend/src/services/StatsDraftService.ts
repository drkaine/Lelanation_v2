/**
 * Draft (style draftgap) : winrates champion/rôle, synergies alliées et affrontements croisés
 * pour un patch / rang / région. Le calcul de la draft se fait côté front.
 */
import { queryRawUnsafe, isDatabaseConfigured } from '../db/query.js'
import { matchVersionedAggFrom, normalizePatchMajorMinor } from './statsAggArchive.js'
import { cohortSqlWhere } from '../stats/cohortSqlWhere.js'
import {
  DRAFT_ROLES,
  draftPairSql,
  draftVersionsSql,
  packDraftChampions,
  packDraftPairs,
  type DraftChampionTuple,
  type DraftPairTuple,
} from './statsDraftPack.js'

export interface DraftData {
  version: string | null
  versions: string[]
  roles: readonly string[]
  totalGames: number
  champions: DraftChampionTuple[]
  allies: DraftPairTuple[]
  enemies: DraftPairTuple[]
}

export async function getDraftData(options: {
  versions: string[]
  rankTier: string | string[] | null
  minGames?: number
}): Promise<DraftData> {
  const versions = options.versions
  // Une version : partition du patch. Plusieurs : tous les patchs, filtrés par OR de LIKE.
  const version = versions.length === 1 ? versions[0]! : null
  const scope: string | string[] | null = versions.length > 1 ? versions : version
  const empty: DraftData = {
    version: version ? normalizePatchMajorMinor(version) : null,
    versions,
    roles: DRAFT_ROLES,
    totalGames: 0,
    champions: [],
    allies: [],
    enemies: [],
  }
  if (!isDatabaseConfigured()) return empty
  const minGames = Math.max(1, options.minGames ?? 20)
  const filters = { version, rankTier: options.rankTier }
  const where = (alias: string): string => {
    const multi = draftVersionsSql(alias, versions)
    return multi ? `${cohortSqlWhere(alias, filters)} AND ${multi}` : cohortSqlWhere(alias, filters)
  }

  const coreFrom = await matchVersionedAggFrom('agg_champion_core_stats', scope, 'ac')
  const duoFrom = await matchVersionedAggFrom('agg_champion_duo_role_stats', scope, 'duo')
  const enemyFrom = await matchVersionedAggFrom('agg_champion_enemy_role_stats', scope, 'en')

  const [core, allies, enemies] = await Promise.all([
    queryRawUnsafe<{ champion_id: number; role: string; games: string; wins: string }[]>(`
      SELECT ac.champion_id, ac.role, SUM(ac.count_game)::bigint AS games, SUM(ac.count_win)::bigint AS wins
      FROM ${coreFrom}
      WHERE ${where('ac')}
      GROUP BY ac.champion_id, ac.role
    `),
    queryRawUnsafe<Parameters<typeof packDraftPairs>[0]>(
      draftPairSql(duoFrom, 'duo', 'ally_champion_id', 'ally_role', where('duo'), minGames),
    ),
    queryRawUnsafe<Parameters<typeof packDraftPairs>[0]>(
      draftPairSql(enemyFrom, 'en', 'enemy_champion_id', 'enemy_role', where('en'), minGames),
    ),
  ])

  const champions = packDraftChampions(core)
  // 10 participants par partie, 2 par rôle et par partie → parties = somme / 10.
  const totalGames = Math.round(champions.reduce((s, c) => s + c[2], 0) / 10)
  return {
    ...empty,
    totalGames,
    champions,
    allies: packDraftPairs(allies, 'ally'),
    enemies: packDraftPairs(enemies, 'enemy'),
  }
}
