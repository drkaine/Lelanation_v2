/**
 * Items par slot d'achat (colonnes Item 1, Bottes, Item 2..5) depuis champion_item_order_stats.
 */
import { isDatabaseConfigured, queryRawUnsafe } from '../db/query.js'
import { statsRegionsOr } from '../stats/statsRegion.js'
import { buildChampionScopedWhere, sumChampionCoreGames } from './ChampionGlobalTableService.js'
import { matchVersionedAggFrom } from './statsAggArchive.js'

export type ItemSlotItem = {
  itemId: number
  games: number
  wins: number
  winrate: number
  pickrate: number
  avgTimestampMs: number
}

/** slot 0 = bottes, 1..5 = légendaires par ordre d'achat. */
export type ItemSlotColumn = { slot: number; games: number; items: ItemSlotItem[] }

type SlotRow = { slot: number; itemId: number; countGame: number; countWin: number; sumTimestampMs: number }

const pct = (n: number, d: number) => (d > 0 ? Math.round((n / d) * 10000) / 100 : 0)
/** Ordre d'affichage : Item 1, Bottes, Item 2..5. */
const displayRank = (slot: number) => (slot === 1 ? 0 : slot === 0 ? 1 : slot)

export function shapeItemSlots(
  rows: SlotRow[],
  totalGames: number,
  opts: { minGames: number; perSlot: number },
): ItemSlotColumn[] {
  if (totalGames <= 0) return []
  const bySlot = new Map<number, SlotRow[]>()
  for (const r of rows) bySlot.set(Number(r.slot), [...(bySlot.get(Number(r.slot)) ?? []), r])

  const out: ItemSlotColumn[] = []
  for (const [slot, slotRows] of bySlot) {
    const games = slotRows.reduce((acc, r) => acc + Number(r.countGame ?? 0), 0)
    const items = slotRows
      .map((r) => {
        const g = Number(r.countGame ?? 0)
        const w = Number(r.countWin ?? 0)
        return {
          itemId: Number(r.itemId),
          games: g,
          wins: w,
          winrate: pct(w, g),
          pickrate: pct(g, totalGames),
          avgTimestampMs: g > 0 ? Math.round(Number(r.sumTimestampMs ?? 0) / g) : 0,
        }
      })
      .filter((i) => i.games >= opts.minGames)
      .sort((a, b) => b.games - a.games || a.itemId - b.itemId)
      .slice(0, opts.perSlot)
    if (items.length > 0) out.push({ slot, games, items })
  }
  return out.sort((a, b) => displayRank(a.slot) - displayRank(b.slot))
}

export type ItemSetEntry = { items: number[]; games: number; wins: number; winrate: number; pickrate: number }
type SetRow = { key: string; countGame: number; countWin: number }

/** Rang d'achat moyen de chaque item (pondéré par parties) d'après les colonnes de slots. */
function purchaseRanks(slots: ItemSlotColumn[]): Map<number, number> {
  const acc = new Map<number, { sum: number; n: number }>()
  for (const col of slots) {
    for (const it of col.items) {
      const e = acc.get(it.itemId) ?? { sum: 0, n: 0 }
      e.sum += displayRank(col.slot) * it.games
      e.n += it.games
      acc.set(it.itemId, e)
    }
  }
  return new Map([...acc].map(([id, e]) => [id, e.n > 0 ? e.sum / e.n : Number.POSITIVE_INFINITY]))
}

/** Combinaisons (starter, core) : items rangés par ordre d'achat moyen, tri par parties. */
export function shapeItemSets(
  rows: SetRow[],
  totalGames: number,
  slots: ItemSlotColumn[],
  opts: { minGames: number; limit: number },
): ItemSetEntry[] {
  const ranks = purchaseRanks(slots)
  const rank = (id: number) => ranks.get(id) ?? Number.POSITIVE_INFINITY
  const merged = new Map<string, { items: number[]; games: number; wins: number }>()
  for (const r of rows) {
    const items = String(r.key ?? '')
      .split('_')
      .map(Number)
      .filter((n) => Number.isInteger(n) && n > 0)
    if (items.length === 0) continue
    const ordered = items
      .map((id, i) => ({ id, i }))
      .sort((a, b) => rank(a.id) - rank(b.id) || a.i - b.i)
      .map((x) => x.id)
    const k = ordered.join('_')
    const e = merged.get(k) ?? { items: ordered, games: 0, wins: 0 }
    e.games += Number(r.countGame ?? 0)
    e.wins += Number(r.countWin ?? 0)
    merged.set(k, e)
  }
  return [...merged.values()]
    .filter((e) => e.games >= opts.minGames)
    .sort((a, b) => b.games - a.games)
    .slice(0, opts.limit)
    .map((e) => ({ ...e, winrate: pct(e.wins, e.games), pickrate: pct(e.games, totalGames) }))
}

export type ItemSlotsResult = {
  totalGames: number
  slots: ItemSlotColumn[]
  starters: ItemSetEntry[]
  cores: ItemSetEntry[]
}

export async function getItemSlotsByChampion(options: {
  championId: number
  patch?: string | null
  rankTier?: string | string[] | null
  role?: string | null
  region?: string | null
  minGames?: number
  perSlot?: number
}): Promise<ItemSlotsResult | null> {
  if (!isDatabaseConfigured()) return null
  const { championId, rankTier, minGames = 10, perSlot = 8 } = options
  try {
    const pRole = options.role ? options.role : null
    const pPatch = options.patch ? options.patch : null
    const pRegions = statsRegionsOr(options.region)
    const scope = { championId, version: pPatch, rankTier, role: pRole, region: pRegions }

    const totalGames = await sumChampionCoreGames(scope)
    if (totalGames <= 0) return { totalGames: 0, slots: [], starters: [], cores: [] }

    const from = await matchVersionedAggFrom('agg_champion_item_order_stats', pPatch, 'ios')
    const rows = await queryRawUnsafe<SlotRow[]>(`
      SELECT
        ios.slot::integer AS "slot",
        ios.item_id AS "itemId",
        SUM(ios.count_game)::integer AS "countGame",
        SUM(ios.count_win)::integer AS "countWin",
        SUM(ios.sum_timestamp_ms)::bigint AS "sumTimestampMs"
      FROM ${from}
      WHERE ${buildChampionScopedWhere('ios', scope)}
      GROUP BY ios.slot, ios.item_id
    `)
    const slots = shapeItemSlots(rows, totalGames, { minGames, perSlot })
    const setFrom = await matchVersionedAggFrom('agg_champion_item_stats', pPatch, 'ist')
    const setRows = await queryRawUnsafe<(SetRow & { phase: string })[]>(`
      SELECT
        ist.phase AS "phase",
        ist.item_set_key AS "key",
        SUM(ist.count_game)::integer AS "countGame",
        SUM(ist.count_win)::integer AS "countWin"
      FROM ${setFrom}
      WHERE ${buildChampionScopedWhere('ist', scope)}
        AND ist.phase IN ('starter', 'core')
        AND ist.item_set_key <> ''
      GROUP BY ist.phase, ist.item_set_key
    `)
    const setOpts = { minGames, limit: 3 }
    return {
      totalGames,
      slots,
      starters: shapeItemSets(setRows.filter((r) => r.phase === 'starter'), totalGames, [], setOpts),
      cores: shapeItemSets(setRows.filter((r) => r.phase === 'core'), totalGames, slots, setOpts),
    }
  } catch (err) {
    console.warn('[getItemSlotsByChampion]', err)
    return null
  }
}
