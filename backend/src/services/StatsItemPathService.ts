/**
 * Chemin d'achat verrouillé : colonnes suivantes conditionnelles au préfixe choisi,
 * profil de lane par item (relatif à la colonne) et matchup direct par adversaire.
 * Source : `champion_item_path_stats` (path = 'id.id.' des colonnes précédentes).
 */
import { isDatabaseConfigured, queryRawUnsafe } from '../db/query.js'
import { statsRegionsOr } from '../stats/statsRegion.js'
import { ITEM_PATH_LANE_COLUMNS, ITEM_PATH_MAX_DEPTH, itemPathKey, itemSlotDisplayRank } from '../workers/itemPathRows.js'
import { buildChampionScopedWhere } from './ChampionGlobalTableService.js'
import { meanStd } from './championMatchupScoreCompute.js'
import { computeLaneDominanceValue, type ChampionMatchupDominanceKey, type LaneSumRow } from './championMatchupLaneProfile.js'
import { signalLevelFromZ, type ChampionMatchupSignalLevel } from './StatsChampionMatchupsExtendedService.js'
import { matchVersionedAggFrom } from './statsAggArchive.js'

export const ITEM_PATH_PROFILE_KEYS = [
  'early',
  'laneEconomy',
  'kills',
  'level',
  'cs',
  'vision',
  'gank',
  'dive',
  'roam',
] as const satisfies readonly ChampionMatchupDominanceKey[]

export type ItemPathProfileKey = (typeof ITEM_PATH_PROFILE_KEYS)[number]
export type ItemPathLane = Record<ItemPathProfileKey, ChampionMatchupSignalLevel>
export type ItemPathLaneResult = { lane: ItemPathLane; laneScore: number }

const pct = (n: number, d: number) => (d > 0 ? Math.round((n / d) * 10000) / 100 : 0)
const Z_CLAMP = 3

/** Verrou depuis la query : ids positifs séparés par `,` ou `.`, plafonné ; sinon aucun. */
export function parseItemPath(raw: unknown): number[] {
  if (typeof raw !== 'string' || raw.trim() === '') return []
  const parts = raw.split(/[.,]/).filter((p) => p !== '')
  if (parts.length === 0 || parts.some((p) => !/^\d+$/.test(p))) return []
  const ids = parts.map(Number)
  if (ids.some((id) => id <= 0)) return []
  return ids.slice(0, ITEM_PATH_MAX_DEPTH)
}

/** Préfixe LIKE sur le chemin stocké (ids numériques validés par parseItemPath). */
export function itemPathLikeFilter(alias: string, locked: readonly number[]): string {
  if (locked.length === 0) return 'TRUE'
  return `${alias}.path LIKE '${itemPathKey(locked)}%'`
}

/** Profil de lane de chaque membre, en z-score relatif à la cohorte (colonne ou adversaires). */
export function laneLevelsByCohort(cohort: { games: number; sums: LaneSumRow }[]): ItemPathLaneResult[] {
  const values = ITEM_PATH_PROFILE_KEYS.map((key) =>
    cohort.map((m) => computeLaneDominanceValue(key, m.sums, m.games)),
  )
  const stats = values.map((vals) => meanStd(vals.filter((v) => Number.isFinite(v))))
  return cohort.map((_, i) => {
    const zs = ITEM_PATH_PROFILE_KEYS.map((_k, k) => {
      const v = values[k]![i]!
      const { mean, std } = stats[k]!
      if (!Number.isFinite(v) || std <= 1e-9) return 0
      return Math.max(-Z_CLAMP, Math.min(Z_CLAMP, (v - mean) / std))
    })
    const level = (key: ItemPathProfileKey) => signalLevelFromZ(zs[ITEM_PATH_PROFILE_KEYS.indexOf(key)]!)
    const lane: ItemPathLane = {
      early: level('early'),
      laneEconomy: level('laneEconomy'),
      kills: level('kills'),
      level: level('level'),
      cs: level('cs'),
      vision: level('vision'),
      gank: level('gank'),
      dive: level('dive'),
      roam: level('roam'),
    }
    const laneScore = Math.round((zs.reduce((a, b) => a + b, 0) / zs.length) * 100)
    return { lane, laneScore }
  })
}

type LaneSums = Partial<Record<(typeof ITEM_PATH_LANE_COLUMNS)[number], number | string | bigint>>

function laneSumsOf(row: LaneSums): LaneSumRow {
  return Object.fromEntries(ITEM_PATH_LANE_COLUMNS.map((c) => [c, Number(row[c] ?? 0)]))
}

export type ItemPathSlotRow = LaneSums & {
  slot: number
  itemId: number
  countGame: number
  countWin: number
  sumTimestampMs: number | string | bigint
}

export type ItemPathSlotItem = ItemPathLaneResult & {
  itemId: number
  games: number
  winrate: number
  pickrate: number
  avgTimestampMs: number
}
export type ItemPathSlotColumn = { slot: number; games: number; items: ItemPathSlotItem[] }

export function shapeItemPathSlots(
  rows: ItemPathSlotRow[],
  lockedGames: number,
  opts: { minGames: number; perSlot: number },
): ItemPathSlotColumn[] {
  const bySlot = new Map<number, ItemPathSlotRow[]>()
  for (const r of rows) {
    const slot = Number(r.slot)
    if (Number(r.countGame) < opts.minGames) continue
    const list = bySlot.get(slot) ?? []
    list.push(r)
    bySlot.set(slot, list)
  }
  return [...bySlot.entries()]
    .sort(([a], [b]) => itemSlotDisplayRank(a) - itemSlotDisplayRank(b))
    .map(([slot, list]) => {
      const top = [...list].sort((a, b) => Number(b.countGame) - Number(a.countGame)).slice(0, opts.perSlot)
      const lanes = laneLevelsByCohort(top.map((r) => ({ games: Number(r.countGame), sums: laneSumsOf(r) })))
      const items = top.map((r, i) => {
        const g = Number(r.countGame)
        return {
          itemId: Number(r.itemId),
          games: g,
          winrate: pct(Number(r.countWin), g),
          pickrate: pct(g, lockedGames),
          avgTimestampMs: g > 0 ? Math.round(Number(r.sumTimestampMs) / g) : 0,
          ...lanes[i]!,
        }
      })
      return { slot, games: list.reduce((s, r) => s + Number(r.countGame), 0), items }
    })
}

export type ItemPathOpponentRow = LaneSums & { opponentChampionId: number; countGame: number; countWin: number }
export type ItemPathOpponent = ItemPathLaneResult & {
  opponentChampionId: number
  games: number
  wins: number
  winrate: number
  pickrate: number
}

export function shapeItemPathOpponents(
  rows: ItemPathOpponentRow[],
  lockedGames: number,
  opts: { minGames: number; limit: number },
): ItemPathOpponent[] {
  const kept = rows
    .filter((r) => Number(r.opponentChampionId) > 0 && Number(r.countGame) >= opts.minGames)
    .sort((a, b) => Number(b.countGame) - Number(a.countGame))
    .slice(0, opts.limit)
  const lanes = laneLevelsByCohort(kept.map((r) => ({ games: Number(r.countGame), sums: laneSumsOf(r) })))
  return kept.map((r, i) => {
    const g = Number(r.countGame)
    const w = Number(r.countWin)
    return {
      opponentChampionId: Number(r.opponentChampionId),
      games: g,
      wins: w,
      winrate: pct(w, g),
      pickrate: pct(g, lockedGames),
      ...lanes[i]!,
    }
  })
}

export type ItemPathResult = {
  locked: number[]
  opponentChampionId: number | null
  lockedGames: number
  slots: ItemPathSlotColumn[]
  opponents: ItemPathOpponent[]
}

const laneSelect = (alias: string) =>
  ITEM_PATH_LANE_COLUMNS.map((c) => `SUM(${alias}.${c})::bigint AS "${c}"`).join(',\n        ')

export async function getItemPathByChampion(options: {
  championId: number
  patch?: string | null
  rankTier?: string | string[] | null
  role?: string | null
  region?: string | null
  locked?: number[]
  opponentChampionId?: number | null
  minGames?: number
  perSlot?: number
  opponentLimit?: number
}): Promise<ItemPathResult | null> {
  if (!isDatabaseConfigured()) return null
  const { championId, rankTier, minGames = 10, perSlot = 8, opponentLimit = 30 } = options
  const locked = (options.locked ?? []).slice(0, ITEM_PATH_MAX_DEPTH)
  const opponent =
    options.opponentChampionId && Number.isInteger(options.opponentChampionId) && options.opponentChampionId > 0
      ? options.opponentChampionId
      : null
  try {
    const pPatch = options.patch ? options.patch : null
    const scope = {
      championId,
      version: pPatch,
      rankTier,
      role: options.role ? options.role : null,
      region: statsRegionsOr(options.region),
    }
    const from = await matchVersionedAggFrom('agg_champion_item_path_stats', pPatch, 'ips')
    const base = buildChampionScopedWhere('ips', scope)
    // Parties du chemin verrouillé : lignes du dernier item verrouillé (ou 1re colonne sans verrou).
    const lockedWhere =
      locked.length === 0
        ? `ips.path = ''`
        : `ips.path = '${itemPathKey(locked.slice(0, -1))}' AND ips.item_id = ${locked[locked.length - 1]!}`
    const opponentRows = await queryRawUnsafe<ItemPathOpponentRow[]>(`
      SELECT
        ips.opponent_champion_id::integer AS "opponentChampionId",
        SUM(ips.count_game)::integer AS "countGame",
        SUM(ips.count_win)::integer AS "countWin",
        ${laneSelect('ips')}
      FROM ${from}
      WHERE ${base} AND ${lockedWhere}
      GROUP BY ips.opponent_champion_id
    `)
    const lockedGames = opponent
      ? opponentRows.filter((r) => Number(r.opponentChampionId) === opponent).reduce((s, r) => s + Number(r.countGame), 0)
      : opponentRows.reduce((s, r) => s + Number(r.countGame), 0)
    const opponentFilter = opponent ? ` AND ips.opponent_champion_id = ${opponent}` : ''
    const slotRows = await queryRawUnsafe<ItemPathSlotRow[]>(`
      SELECT
        ips.slot::integer AS "slot",
        ips.item_id AS "itemId",
        SUM(ips.count_game)::integer AS "countGame",
        SUM(ips.count_win)::integer AS "countWin",
        SUM(ips.sum_timestamp_ms)::bigint AS "sumTimestampMs",
        ${laneSelect('ips')}
      FROM ${from}
      WHERE ${base} AND ${itemPathLikeFilter('ips', locked)}${opponentFilter}
      GROUP BY ips.slot, ips.item_id
    `)
    // LIKE préfixe complet : seules les colonnes après le verrou (les verrouillées restent figées côté client).
    const slots = shapeItemPathSlots(slotRows, lockedGames, { minGames, perSlot })
    return {
      locked,
      opponentChampionId: opponent,
      lockedGames,
      slots,
      opponents: shapeItemPathOpponents(opponentRows, lockedGames, { minGames, limit: opponentLimit }),
    }
  } catch (err) {
    console.warn('[getItemPathByChampion]', err)
    return null
  }
}
