import { describe, expect, it } from "vitest";
import {
  buildPlayerChampionPoolUpsert,
  playerChampionPoolRows,
} from "../../../../src/workers/playerChampionPoolRows.js";

const p = (puuid: string, championId: number, win: boolean, ts: number, region = "euw1", patch = "16.23") =>
  ({ puuid, championId, win, gameEndTimestamp: ts, region, patch }) as never;

describe("playerChampionPoolRows", () => {
  it("une ligne par participant, fusion par (puuid, champion, patch)", () => {
    const rows = playerChampionPoolRows([
      p("a", 104, true, 1000),
      p("a", 104, false, 3000, "na1"),
      p("b", 104, true, 2000),
      p("", 1, true, 1),
    ]);
    expect(rows).toEqual([
      { puuid: "a", championId: 104, patch: "16.23", region: "na1", games: 2, wins: 1, lastGameAt: 3000 },
      { puuid: "b", championId: 104, patch: "16.23", region: "euw1", games: 1, wins: 1, lastGameAt: 2000 },
    ]);
  });

  it("patchs distincts → lignes distinctes", () => {
    const rows = playerChampionPoolRows([p("a", 1, true, 1, "euw1", "16.22"), p("a", 1, true, 2, "euw1", "16.23")]);
    expect(rows.map((r) => r.patch)).toEqual(["16.22", "16.23"]);
  });
});

describe("buildPlayerChampionPoolUpsert", () => {
  it("aucune ligne → null", () => {
    expect(buildPlayerChampionPoolUpsert([])).toBeNull();
  });

  it("INSERT additif, région du match le plus récent, last_game_at max", () => {
    const built = buildPlayerChampionPoolUpsert([
      { puuid: "a", championId: 1, patch: "16.23", region: "euw1", games: 2, wins: 1, lastGameAt: 3000 },
    ])!;
    expect(built.params).toEqual(["a", 1, "16.23", "euw1", 2, 1, new Date(3000)]);
    expect(built.query).toContain("ON CONFLICT (puuid, champion_id, patch)");
    expect(built.query).toContain("games = player_champion_pool.games + EXCLUDED.games");
    expect(built.query).toContain("wins = player_champion_pool.wins + EXCLUDED.wins");
    expect(built.query).toContain("GREATEST(player_champion_pool.last_game_at, EXCLUDED.last_game_at)");
    expect(built.query).toMatch(/region = CASE WHEN EXCLUDED\.last_game_at >= player_champion_pool\.last_game_at/);
  });
});

describe("playerChampionPoolUpsertFor", () => {
  it("passage fantôme (réagrégation) → rien, sinon upsert", async () => {
    const { playerChampionPoolUpsertFor } = await import("../../../../src/workers/playerChampionPoolRows.js");
    const parts = [p("a", 1, true, 1)];
    expect(playerChampionPoolUpsertFor(parts, { shadowPass: true })).toBeNull();
    expect(playerChampionPoolUpsertFor(parts, { shadowPass: false })?.params[0]).toBe("a");
  });
});
