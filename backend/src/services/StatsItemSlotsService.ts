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

export async function getItemSlotsByChampion(options: {
  championId: number
  patch?: string | null
  rankTier?: string | string[] | null
  role?: string | null
  region?: string | null
  minGames?: number
  perSlot?: number
}): Promise<{ totalGames: number; slots: ItemSlotColumn[] } | null> {
  if (!isDatabaseConfigured()) return null
  const { championId, rankTier, minGames = 10, perSlot = 8 } = options
  try {
    const pRole = options.role ? options.role : null
    const pPatch = options.patch ? options.patch : null
    const pRegions = statsRegionsOr(options.region)
    const scope = { championId, version: pPatch, rankTier, role: pRole, region: pRegions }

    const totalGames = await sumChampionCoreGames(scope)
    if (totalGames <= 0) return { totalGames: 0, slots: [] }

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
    return { totalGames, slots: shapeItemSlots(rows, totalGames, { minGames, perSlot }) }
  } catch (err) {
    console.warn('[getItemSlotsByChampion]', err)
    return null
  }
}
