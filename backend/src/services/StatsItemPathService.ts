/**
 * Chemin d'achat verrouillé : colonnes suivantes conditionnelles au préfixe choisi,
 * profil de lane par item (relatif à la colonne) et matchup direct par adversaire.
 * Source : `champion_item_path_stats` (path = 'id.id.' des colonnes précédentes).
 */
import { isDatabaseConfigured, queryRawUnsafe } from "../db/query.js";
import { statsRegionsOr } from "../stats/statsRegion.js";
import {
  ITEM_PATH_LANE_COLUMNS,
  ITEM_PATH_MAX_DEPTH,
  itemPathKey,
  itemSlotDisplayRank,
} from "../workers/itemPathRows.js";
import { buildChampionScopedWhere } from "./ChampionGlobalTableService.js";
import { meanStd } from "./championMatchupScoreCompute.js";
import {
  computeLaneDominanceValue,
  type ChampionMatchupDominanceKey,
  type LaneSumRow,
} from "./championMatchupLaneProfile.js";
import {
  signalLevelFromZ,
  type ChampionMatchupSignalLevel,
} from "./StatsChampionMatchupsExtendedService.js";
import { matchVersionedAggFrom } from "./statsAggArchive.js";

export const ITEM_PATH_PROFILE_KEYS = [
  "early",
  "laneEconomy",
  "kills",
  "level",
  "cs",
  "vision",
  "gank",
  "dive",
  "roam",
] as const satisfies readonly ChampionMatchupDominanceKey[];

export type ItemPathProfileKey = (typeof ITEM_PATH_PROFILE_KEYS)[number];
export type ItemPathLane = Record<
  ItemPathProfileKey,
  ChampionMatchupSignalLevel
>;
export type ItemPathLaneResult = { lane: ItemPathLane; laneScore: number };

const pct = (n: number, d: number) =>
  d > 0 ? Math.round((n / d) * 10000) / 100 : 0;
const Z_CLAMP = 3;

export type ItemPathLock = (number | null)[];

/** Verrou par colonne depuis la query (`3068,,3075`) : vide = colonne libre, plafonné ; invalide = aucun. */
export function parseItemPath(raw: unknown): ItemPathLock {
  if (typeof raw !== "string" || raw.trim() === "") return [];
  const parts = raw.split(/[.,]/).slice(0, ITEM_PATH_MAX_DEPTH);
  if (parts.some((p) => p !== "" && !/^\d+$/.test(p))) return [];
  const ids = parts.map((p) => (p === "" ? null : Number(p)));
  if (ids.some((id) => id !== null && id <= 0)) return [];
  while (ids.length > 0 && ids[ids.length - 1] === null) ids.pop();
  return ids;
}

/** Slot de la colonne d'affichage (Item 1, Bottes, Item 2..). */
export function itemSlotOfIndex(index: number): number {
  if (index === 0) return 1;
  if (index === 1) return 0;
  return index;
}

/** Colonnes verrouillées lues dans le chemin stocké (`a.b.c.` : segment j+1 = colonne j). */
export function itemPathPartFilter(
  alias: string,
  locked: readonly (number | null)[],
): string {
  const conds = locked.flatMap((id, j) =>
    id === null ? [] : [`split_part(${alias}.path, '.', ${j + 1}) = '${id}'`],
  );
  return conds.length > 0 ? conds.join(" AND ") : "TRUE";
}

export type ItemPathAnchorRow = LaneSums & {
  opponentChampionId: number;
  path: string;
  countGame: number;
  countWin: number;
};

/**
 * Lignes de l'ancre (dernière colonne verrouillée) : adversaires, parties, et colonnes libres
 * avant l'ancre lues dans le chemin (pas de temps d'achat à ce niveau).
 */
export function shapeItemPathAnchor(
  rows: ItemPathAnchorRow[],
  locked: readonly (number | null)[],
  opponent: number | null,
): {
  lockedGames: number;
  opponentRows: ItemPathOpponentRow[];
  slotRows: ItemPathSlotRow[];
} {
  const addLane = (acc: Record<string, number>, r: LaneSums) => {
    for (const c of ITEM_PATH_LANE_COLUMNS)
      acc[c] = (acc[c] ?? 0) + Number(r[c] ?? 0);
  };
  const byOpp = new Map<number, ItemPathOpponentRow & Record<string, number>>();
  for (const r of rows) {
    const id = Number(r.opponentChampionId);
    const acc = byOpp.get(id) ?? {
      opponentChampionId: id,
      countGame: 0,
      countWin: 0,
    };
    acc.countGame += Number(r.countGame);
    acc.countWin += Number(r.countWin);
    addLane(acc, r);
    byOpp.set(id, acc);
  }
  const kept =
    opponent === null
      ? rows
      : rows.filter((r) => Number(r.opponentChampionId) === opponent);
  const lockedGames = kept.reduce((s, r) => s + Number(r.countGame), 0);
  const anchor = locked.length - 1;
  const bySlotItem = new Map<
    string,
    ItemPathSlotRow & Record<string, number>
  >();
  for (let k = 0; k < anchor; k++) {
    if (locked[k] !== null) continue;
    const slot = itemSlotOfIndex(k);
    for (const r of kept) {
      const itemId = Number(String(r.path).split(".")[k]);
      if (!Number.isInteger(itemId) || itemId <= 0) continue;
      const key = `${slot}:${itemId}`;
      const acc = bySlotItem.get(key) ?? {
        slot,
        itemId,
        countGame: 0,
        countWin: 0,
        sumTimestampMs: 0,
      };
      acc.countGame += Number(r.countGame);
      acc.countWin += Number(r.countWin);
      addLane(acc, r);
      bySlotItem.set(key, acc);
    }
  }
  return {
    lockedGames,
    opponentRows: [...byOpp.values()],
    slotRows: [...bySlotItem.values()].sort(
      (a, b) => a.slot - b.slot || b.countGame - a.countGame,
    ),
  };
}

/** Préfixe LIKE sur le chemin stocké (ids numériques validés par parseItemPath). */
export function itemPathLikeFilter(
  alias: string,
  locked: readonly number[],
): string {
  if (locked.length === 0) return "TRUE";
  return `${alias}.path LIKE '${itemPathKey(locked)}%'`;
}

/** Profil de lane de chaque membre, en z-score relatif à la cohorte (colonne ou adversaires). */
export function laneLevelsByCohort(
  cohort: { games: number; sums: LaneSumRow }[],
): ItemPathLaneResult[] {
  const values = ITEM_PATH_PROFILE_KEYS.map((key) =>
    cohort.map((m) => computeLaneDominanceValue(key, m.sums, m.games)),
  );
  const stats = values.map((vals) =>
    meanStd(vals.filter((v) => Number.isFinite(v))),
  );
  return cohort.map((_, i) => {
    const zs = ITEM_PATH_PROFILE_KEYS.map((_k, k) => {
      const v = values[k]![i]!;
      const { mean, std } = stats[k]!;
      if (!Number.isFinite(v) || std <= 1e-9) return 0;
      return Math.max(-Z_CLAMP, Math.min(Z_CLAMP, (v - mean) / std));
    });
    const level = (key: ItemPathProfileKey) =>
      signalLevelFromZ(zs[ITEM_PATH_PROFILE_KEYS.indexOf(key)]!);
    const lane: ItemPathLane = {
      early: level("early"),
      laneEconomy: level("laneEconomy"),
      kills: level("kills"),
      level: level("level"),
      cs: level("cs"),
      vision: level("vision"),
      gank: level("gank"),
      dive: level("dive"),
      roam: level("roam"),
    };
    const laneScore = Math.round(
      (zs.reduce((a, b) => a + b, 0) / zs.length) * 100,
    );
    return { lane, laneScore };
  });
}

type LaneSums = Partial<
  Record<(typeof ITEM_PATH_LANE_COLUMNS)[number], number | string | bigint>
>;

function laneSumsOf(row: LaneSums): LaneSumRow {
  return Object.fromEntries(
    ITEM_PATH_LANE_COLUMNS.map((c) => [c, Number(row[c] ?? 0)]),
  );
}

export type ItemPathSlotRow = LaneSums & {
  slot: number;
  itemId: number;
  countGame: number;
  countWin: number;
  sumTimestampMs: number | string | bigint;
};

export type ItemPathSlotItem = ItemPathLaneResult & {
  itemId: number;
  games: number;
  winrate: number;
  pickrate: number;
  avgTimestampMs: number;
};
export type ItemPathSlotColumn = {
  slot: number;
  games: number;
  items: ItemPathSlotItem[];
};

export function shapeItemPathSlots(
  rows: ItemPathSlotRow[],
  lockedGames: number,
  opts: { minGames: number; perSlot: number },
): ItemPathSlotColumn[] {
  const bySlot = new Map<number, ItemPathSlotRow[]>();
  for (const r of rows) {
    const slot = Number(r.slot);
    if (Number(r.countGame) < opts.minGames) continue;
    const list = bySlot.get(slot) ?? [];
    list.push(r);
    bySlot.set(slot, list);
  }
  return [...bySlot.entries()]
    .sort(([a], [b]) => itemSlotDisplayRank(a) - itemSlotDisplayRank(b))
    .map(([slot, list]) => {
      const top = [...list]
        .sort((a, b) => Number(b.countGame) - Number(a.countGame))
        .slice(0, opts.perSlot);
      const lanes = laneLevelsByCohort(
        top.map((r) => ({ games: Number(r.countGame), sums: laneSumsOf(r) })),
      );
      const items = top.map((r, i) => {
        const g = Number(r.countGame);
        return {
          itemId: Number(r.itemId),
          games: g,
          winrate: pct(Number(r.countWin), g),
          pickrate: pct(g, lockedGames),
          avgTimestampMs: g > 0 ? Math.round(Number(r.sumTimestampMs) / g) : 0,
          ...lanes[i]!,
        };
      });
      return {
        slot,
        games: list.reduce((s, r) => s + Number(r.countGame), 0),
        items,
      };
    });
}

export type ItemPathOpponentRow = LaneSums & {
  opponentChampionId: number;
  countGame: number;
  countWin: number;
};
export type ItemPathOpponent = ItemPathLaneResult & {
  opponentChampionId: number;
  games: number;
  wins: number;
  winrate: number;
  pickrate: number;
};

export function shapeItemPathOpponents(
  rows: ItemPathOpponentRow[],
  lockedGames: number,
  opts: { minGames: number; limit: number },
): ItemPathOpponent[] {
  const kept = rows
    .filter(
      (r) =>
        Number(r.opponentChampionId) > 0 &&
        Number(r.countGame) >= opts.minGames,
    )
    .sort((a, b) => Number(b.countGame) - Number(a.countGame))
    .slice(0, opts.limit);
  const lanes = laneLevelsByCohort(
    kept.map((r) => ({ games: Number(r.countGame), sums: laneSumsOf(r) })),
  );
  return kept.map((r, i) => {
    const g = Number(r.countGame);
    const w = Number(r.countWin);
    return {
      opponentChampionId: Number(r.opponentChampionId),
      games: g,
      wins: w,
      winrate: pct(w, g),
      pickrate: pct(g, lockedGames),
      ...lanes[i]!,
    };
  });
}

export type ItemPathResult = {
  locked: ItemPathLock;
  opponentChampionId: number | null;
  lockedGames: number;
  slots: ItemPathSlotColumn[];
  opponents: ItemPathOpponent[];
};

const laneSelect = (alias: string) =>
  ITEM_PATH_LANE_COLUMNS.map(
    (c) => `SUM(${alias}.${c})::bigint AS "${c}"`,
  ).join(",\n        ");

export async function getItemPathByChampion(options: {
  championId: number;
  patch?: string | null;
  rankTier?: string | string[] | null;
  role?: string | null;
  region?: string | null;
  locked?: ItemPathLock;
  opponentChampionId?: number | null;
  minGames?: number;
  perSlot?: number;
  opponentLimit?: number;
}): Promise<ItemPathResult | null> {
  if (!isDatabaseConfigured()) return null;
  const {
    championId,
    rankTier,
    minGames = 10,
    perSlot = 8,
    opponentLimit = 30,
  } = options;
  const locked = (options.locked ?? []).slice(0, ITEM_PATH_MAX_DEPTH);
  const opponent =
    options.opponentChampionId &&
    Number.isInteger(options.opponentChampionId) &&
    options.opponentChampionId > 0
      ? options.opponentChampionId
      : null;
  try {
    const pPatch = options.patch ? options.patch : null;
    const scope = {
      championId,
      version: pPatch,
      rankTier,
      role: options.role ? options.role : null,
      region: statsRegionsOr(options.region),
    };
    const from = await matchVersionedAggFrom(
      "agg_champion_item_path_stats",
      pPatch,
      "ips",
    );
    const base = buildChampionScopedWhere("ips", scope);
    // Ancre = dernière colonne verrouillée (sans verrou : 1re colonne, chemin vide).
    const anchor = locked.length - 1;
    const anchorWhere =
      anchor < 0
        ? `ips.path = ''`
        : `ips.slot = ${itemSlotOfIndex(anchor)} AND ips.item_id = ${locked[anchor]!} AND ${itemPathPartFilter("ips", locked.slice(0, -1))}`;
    const anchorRows = await queryRawUnsafe<ItemPathAnchorRow[]>(`
      SELECT
        ips.opponent_champion_id::integer AS "opponentChampionId",
        ips.path AS "path",
        SUM(ips.count_game)::integer AS "countGame",
        SUM(ips.count_win)::integer AS "countWin",
        ${laneSelect("ips")}
      FROM ${from}
      WHERE ${base} AND ${anchorWhere}
      GROUP BY ips.opponent_champion_id, ips.path
    `);
    const shaped = shapeItemPathAnchor(anchorRows, locked, opponent);
    const lockedGames = shaped.lockedGames;
    const opponentFilter = opponent
      ? ` AND ips.opponent_champion_id = ${opponent}`
      : "";
    const doneSlots = Array.from({ length: anchor + 1 }, (_v, i) =>
      itemSlotOfIndex(i),
    );
    const slotFilter =
      doneSlots.length > 0
        ? ` AND ips.slot NOT IN (${doneSlots.join(", ")})`
        : "";
    const laterRows = await queryRawUnsafe<ItemPathSlotRow[]>(`
      SELECT
        ips.slot::integer AS "slot",
        ips.item_id AS "itemId",
        SUM(ips.count_game)::integer AS "countGame",
        SUM(ips.count_win)::integer AS "countWin",
        SUM(ips.sum_timestamp_ms)::bigint AS "sumTimestampMs",
        ${laneSelect("ips")}
      FROM ${from}
      WHERE ${base} AND ${itemPathPartFilter("ips", locked)}${slotFilter}${opponentFilter}
      GROUP BY ips.slot, ips.item_id
    `);
    // Colonnes libres avant l'ancre (depuis les chemins) + colonnes après (lignes suivantes).
    const slots = shapeItemPathSlots(
      [...shaped.slotRows, ...laterRows],
      lockedGames,
      { minGames, perSlot },
    );
    const opponentRows = shaped.opponentRows;
    return {
      locked,
      opponentChampionId: opponent,
      lockedGames,
      slots,
      opponents: shapeItemPathOpponents(opponentRows, lockedGames, {
        minGames,
        limit: opponentLimit,
      }),
    };
  } catch (err) {
    console.warn("[getItemPathByChampion]", err);
    return null;
  }
}
