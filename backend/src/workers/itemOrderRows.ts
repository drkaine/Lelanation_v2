import type { ParsedItemDto, ParsedParticipantDto } from "../dto/match.dto.js";
import { buildItemSlots, type ItemSlot } from "../parsers/itemSlots.js";
import {
  championTransformFields,
  participantWinCount,
} from "./duoRoleAggregation.js";

export const ITEM_ORDER_TABLE = "champion_item_order_stats";
export const ITEM_ORDER_KEY_COLUMNS = [
  "patch",
  "role",
  "rank_tier",
  "region",
  "champion_id",
  "champion_transform",
  "otp",
  "slot",
  "item_id",
];
export const ITEM_ORDER_SUM_COLUMNS = [
  "count_game",
  "count_win",
  "sum_timestamp_ms",
];

export type ItemOrderRow = { keys: unknown[]; sums: number[] };

/** Lignes d'upsert additif : une par (participant, slot d'achat). */
export function itemOrderStatsRows(
  participants: ParsedParticipantDto[],
  slotsOf: (items: ParsedItemDto[]) => ItemSlot[] = buildItemSlots,
): ItemOrderRow[] {
  const rows: ItemOrderRow[] = [];
  for (const participant of participants) {
    const { championTransform } = championTransformFields(participant);
    const win = participantWinCount(participant);
    for (const { slot, itemId, timestampMs } of slotsOf(participant.items)) {
      rows.push({
        keys: [
          participant.patch,
          participant.role,
          participant.rankTier,
          participant.region,
          participant.championId,
          championTransform,
          participant.otp === true,
          slot,
          itemId,
        ],
        sums: [1, win, timestampMs],
      });
    }
  }
  return rows;
}

/** Postgres limite une requête à 65 535 paramètres : découpe un upsert multi-lignes. */
export function chunkRowsForParams<T>(
  rows: T[],
  paramsPerRow: number,
  maxParams = 60_000,
): T[][] {
  const size = Math.max(1, Math.floor(maxParams / paramsPerRow));
  const out: T[][] = [];
  for (let i = 0; i < rows.length; i += size) out.push(rows.slice(i, i + size));
  return out;
}
