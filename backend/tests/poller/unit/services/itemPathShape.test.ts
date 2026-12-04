import { describe, expect, it, vi } from "vitest";

vi.mock("../../../../src/db/query.js", () => ({
  queryRawUnsafe: vi.fn(),
  isDatabaseConfigured: () => false,
}));

import {
  ITEM_PATH_PROFILE_KEYS,
  itemPathLikeFilter,
  itemPathPartFilter,
  itemSlotOfIndex,
  laneLevelsByCohort,
  shapeItemPathAnchor,
  parseItemPath,
  shapeItemPathOpponents,
  shapeItemPathSlots,
} from "../../../../src/services/StatsItemPathService.js";

const lane = (gold15: number, games: number) => ({
  sum_gold_difference_15min: gold15 * games,
});
const row = (
  slot: number,
  itemId: number,
  countGame: number,
  countWin: number,
  extra: Record<string, number> = {},
) => ({
  slot,
  itemId,
  countGame,
  countWin,
  sumTimestampMs: countGame * 600_000,
  ...extra,
});

describe("parseItemPath : verrou depuis la query", () => {
  it("ids positifs séparés par , ou ., plafonné à 3", () => {
    expect(parseItemPath("3068,3047")).toEqual([3068, 3047]);
    expect(parseItemPath("3068.3047.")).toEqual([3068, 3047]);
    expect(parseItemPath("1,2,3,4")).toEqual([1, 2, 3]);
  });
  it("colonnes non consécutives : trous = null, trous de fin retirés", () => {
    expect(parseItemPath("3068,,3075")).toEqual([3068, null, 3075]);
    expect(parseItemPath(",3047")).toEqual([null, 3047]);
    expect(parseItemPath("3068,,")).toEqual([3068]);
    expect(parseItemPath(",,")).toEqual([]);
  });
  it("invalide ou absent : aucun verrou", () => {
    expect(parseItemPath(undefined)).toEqual([]);
    expect(parseItemPath("abc")).toEqual([]);
    expect(parseItemPath("3068,x")).toEqual([]);
    expect(parseItemPath("1' OR 1=1")).toEqual([]);
  });
});

describe("itemPathLikeFilter", () => {
  it("préfixe LIKE sur le chemin stocké", () => {
    expect(itemPathLikeFilter("ips", [])).toBe("TRUE");
    expect(itemPathLikeFilter("ips", [3068, 3047])).toBe(
      "ips.path LIKE '3068.3047.%'",
    );
  });
});

describe("laneLevelsByCohort : profil de lane relatif à la cohorte", () => {
  it("au-dessus de la moyenne = avantage, en dessous = désavantage", () => {
    const out = laneLevelsByCohort([
      { games: 100, sums: lane(400, 100) },
      { games: 100, sums: lane(0, 100) },
      { games: 100, sums: lane(-400, 100) },
    ]);
    expect(out[0]!.lane.laneEconomy).toMatch(/Advantage$/);
    expect(out[1]!.lane.laneEconomy).toBe("even");
    expect(out[2]!.lane.laneEconomy).toMatch(/Disadvantage$/);
    expect(out[0]!.laneScore).toBeGreaterThan(out[2]!.laneScore);
    expect(Object.keys(out[0]!.lane).sort()).toEqual(
      [...ITEM_PATH_PROFILE_KEYS].sort(),
    );
  });
  it("cohorte d’un seul élément : tout égal", () => {
    const out = laneLevelsByCohort([{ games: 10, sums: lane(400, 10) }]);
    expect(out[0]!.lane.laneEconomy).toBe("even");
    expect(out[0]!.laneScore).toBe(0);
  });
});

describe("shapeItemPathSlots : colonnes suivantes conditionnelles au verrou", () => {
  it("pickrate relatif aux parties du chemin verrouillé, profil par colonne", () => {
    const out = shapeItemPathSlots(
      [
        row(0, 3047, 60, 33, lane(300, 60)),
        row(0, 3111, 40, 18, lane(-300, 40)),
        row(2, 3075, 50, 30),
      ],
      100,
      { minGames: 1, perSlot: 8 },
    );
    expect(out.map((c) => c.slot)).toEqual([0, 2]);
    const boots = out[0]!.items;
    expect(boots[0]).toMatchObject({
      itemId: 3047,
      games: 60,
      winrate: 55,
      pickrate: 60,
      avgTimestampMs: 600_000,
    });
    expect(boots[0]!.lane.laneEconomy).toMatch(/Advantage$/);
    expect(boots[1]!.lane.laneEconomy).toMatch(/Disadvantage$/);
  });
  it("seuil minGames et perSlot", () => {
    const out = shapeItemPathSlots(
      [row(1, 1, 5, 1), row(1, 2, 50, 20), row(1, 3, 40, 20)],
      100,
      { minGames: 10, perSlot: 1 },
    );
    expect(out[0]!.items.map((i) => i.itemId)).toEqual([2]);
  });
});

describe("shapeItemPathOpponents : matchup direct pour le chemin", () => {
  it("adversaires triés par parties, sans adversaire 0, profil de lane relatif", () => {
    const out = shapeItemPathOpponents(
      [
        { opponentChampionId: 0, countGame: 500, countWin: 250 },
        {
          opponentChampionId: 122,
          countGame: 30,
          countWin: 12,
          ...lane(-500, 30),
        },
        {
          opponentChampionId: 86,
          countGame: 50,
          countWin: 30,
          ...lane(500, 50),
        },
      ],
      100,
      { minGames: 1, limit: 10 },
    );
    expect(out.map((o) => o.opponentChampionId)).toEqual([86, 122]);
    expect(out[0]).toMatchObject({
      games: 50,
      wins: 30,
      winrate: 60,
      pickrate: 50,
    });
    expect(out[0]!.lane.laneEconomy).toMatch(/Advantage$/);
    expect(out[1]!.lane.laneEconomy).toMatch(/Disadvantage$/);
  });
});

describe("verrou sur colonnes quelconques", () => {
  it("itemSlotOfIndex : ordre d’affichage Item 1, Bottes, Item 2..", () => {
    expect([0, 1, 2, 3, 4, 5].map(itemSlotOfIndex)).toEqual([1, 0, 2, 3, 4, 5]);
  });
  it("itemPathPartFilter : chaque colonne verrouillée = segment du chemin", () => {
    expect(itemPathPartFilter("ips", [])).toBe("TRUE");
    expect(itemPathPartFilter("ips", [null, 3047])).toBe(
      "split_part(ips.path, '.', 2) = '3047'",
    );
    expect(itemPathPartFilter("ips", [3068, null, 3075])).toBe(
      "split_part(ips.path, '.', 1) = '3068' AND split_part(ips.path, '.', 3) = '3075'",
    );
  });
  it("shapeItemPathAnchor : colonnes avant le dernier verrou depuis les chemins de l’ancre", () => {
    const anchor = [
      {
        opponentChampionId: 122,
        path: "3068.",
        countGame: 30,
        countWin: 15,
        ...lane(100, 30),
      },
      {
        opponentChampionId: 86,
        path: "6662.",
        countGame: 10,
        countWin: 8,
        ...lane(-100, 10),
      },
      { opponentChampionId: 86, path: "3068.", countGame: 20, countWin: 12 },
    ];
    const out = shapeItemPathAnchor(anchor, [null, 3047], null);
    expect(out.lockedGames).toBe(60);
    expect(
      out.opponentRows.map((r) => [r.opponentChampionId, r.countGame]),
    ).toEqual([
      [122, 30],
      [86, 30],
    ]);
    expect(
      out.slotRows.map((r) => [r.slot, r.itemId, r.countGame, r.countWin]),
    ).toEqual([
      [1, 3068, 50, 27],
      [1, 6662, 10, 8],
    ]);
    const vs86 = shapeItemPathAnchor(anchor, [null, 3047], 86);
    expect(vs86.lockedGames).toBe(30);
    expect(vs86.slotRows.map((r) => [r.itemId, r.countGame])).toEqual([
      [3068, 20],
      [6662, 10],
    ]);
  });
});
