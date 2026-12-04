import type { ParsedItemDto, ParsedParticipantDto } from "../dto/match.dto.js";
import { championVsMetricValue } from "../parsers/champion-vs-metric-value.js";
import { buildItemSlots, type ItemSlot } from "../parsers/itemSlots.js";
import {
  championTransformFields,
  participantWinCount,
} from "./duoRoleAggregation.js";

/**
 * Chemin d'achat × adversaire direct : pour chaque slot acheté, les items des colonnes
 * précédentes (ordre d'affichage Item 1, Bottes, Item 2..) forment `path`. Permet de
 * verrouiller un préfixe et de lire les colonnes suivantes conditionnellement,
 * avec le profil de lane (sommes U15) par item.
 */
export const ITEM_PATH_TABLE = "champion_item_path_stats";
export const ITEM_PATH_MAX_DEPTH = 3;
export const ITEM_PATH_KEY_COLUMNS = [
  "patch",
  "role",
  "rank_tier",
  "region",
  "champion_id",
  "champion_transform",
  "otp",
  "opponent_champion_id",
  "path",
  "slot",
  "item_id",
];
export const ITEM_PATH_LANE_COLUMNS = [
  "sum_gold_difference_5min",
  "sum_gold_difference_15min",
  "sum_kill_opponent_15min",
  "sum_death_by_opponent_15min",
  "sum_cs_difference_15min",
  "sum_vision_score_difference_15min",
  "sum_level_15min",
  "sum_level_opponent_15min",
  "sum_kill_by_gank",
  "sum_death_by_gank",
  "sum_kill_by_dive",
  "sum_death_by_dive",
  "sum_kill_by_roaming",
  "sum_death_by_roaming",
] as const;
export const ITEM_PATH_SUM_COLUMNS = [
  "count_game",
  "count_win",
  "sum_timestamp_ms",
  ...ITEM_PATH_LANE_COLUMNS,
];

export type ItemPathRow = { keys: unknown[]; sums: number[] };

/** Rang d'affichage : Item 1, Bottes, Item 2..5. */
export function itemSlotDisplayRank(slot: number): number {
  if (slot === 1) return 0;
  if (slot === 0) return 1;
  return slot;
}

/** Clé de chemin `id.id.` (plafonnée) : même format côté requête de verrou. */
export function itemPathKey(itemIds: readonly number[]): string {
  return itemIds
    .slice(0, ITEM_PATH_MAX_DEPTH)
    .map((id) => `${id}.`)
    .join("");
}

export function itemPathStatsRows(
  participants: ParsedParticipantDto[],
  slotsOf: (items: ParsedItemDto[]) => ItemSlot[] = buildItemSlots,
  metricOf: (p: ParsedParticipantDto, column: string) => number = championVsMetricValue,
): ItemPathRow[] {
  const rows: ItemPathRow[] = [];
  for (const participant of participants) {
    const slots = [...slotsOf(participant.items)].sort(
      (a, b) => itemSlotDisplayRank(a.slot) - itemSlotDisplayRank(b.slot),
    );
    if (slots.length === 0) continue;
    const { championTransform } = championTransformFields(participant);
    const win = participantWinCount(participant);
    const opponent = participant.opponentChampionId > 0 ? participant.opponentChampionId : 0;
    const lane = ITEM_PATH_LANE_COLUMNS.map((col) => metricOf(participant, col));
    const previous: number[] = [];
    for (const { slot, itemId, timestampMs } of slots) {
      rows.push({
        keys: [
          participant.patch,
          participant.role,
          participant.rankTier,
          participant.region,
          participant.championId,
          championTransform,
          participant.otp === true,
          opponent,
          itemPathKey(previous),
          slot,
          itemId,
        ],
        sums: [1, win, timestampMs, ...lane],
      });
      previous.push(itemId);
    }
  }
  return rows;
}
