import { describe, expect, it } from "vitest";
import {
  buildEnemyRoleRows,
  buildEnemyRoleUpsert,
} from "../../../../src/workers/enemyRoleAggregation.js";

const p = (championId: number, teamId: 100 | 200, role: string, win: boolean, otp = false, matchId = "M1") =>
  ({ matchId, puuid: `${matchId}-${championId}`, championId, teamId, role, win, otp, patch: "16.23", rankTier: "GOLD", region: "euw1" }) as never;

describe("buildEnemyRoleRows", () => {
  it("chaque participant × chaque ennemi, avec les deux rôles", () => {
    const rows = buildEnemyRoleRows([p(1, 100, "TOP", true), p(2, 100, "JUNGLE", true), p(3, 200, "MIDDLE", false)]);
    expect(rows).toEqual([
      { patch: "16.23", rankTier: "GOLD", region: "euw1", championId: 1, role: "TOP", enemyChampionId: 3, enemyRole: "MIDDLE", otp: false, countGame: 1, countWin: 1 },
      { patch: "16.23", rankTier: "GOLD", region: "euw1", championId: 2, role: "JUNGLE", enemyChampionId: 3, enemyRole: "MIDDLE", otp: false, countGame: 1, countWin: 1 },
      { patch: "16.23", rankTier: "GOLD", region: "euw1", championId: 3, role: "MIDDLE", enemyChampionId: 1, enemyRole: "TOP", otp: false, countGame: 1, countWin: 0 },
      { patch: "16.23", rankTier: "GOLD", region: "euw1", championId: 3, role: "MIDDLE", enemyChampionId: 2, enemyRole: "JUNGLE", otp: false, countGame: 1, countWin: 0 },
    ]);
  });

  it("10 joueurs → 50 paires ; même clé sur deux matchs → fusion", () => {
    const team = (m: string) => [
      ...["TOP", "JUNGLE", "MIDDLE", "BOTTOM", "UTILITY"].map((r, i) => p(i + 1, 100, r, true, false, m)),
      ...["TOP", "JUNGLE", "MIDDLE", "BOTTOM", "UTILITY"].map((r, i) => p(i + 11, 200, r, false, false, m)),
    ];
    expect(buildEnemyRoleRows(team("M1"))).toHaveLength(50);
    const merged = buildEnemyRoleRows([...team("M1"), ...team("M2")]);
    expect(merged).toHaveLength(50);
    expect(merged[0]).toMatchObject({ countGame: 2, countWin: 2 });
  });

  it("ignore champion inconnu (0) et rôle vide", () => {
    expect(buildEnemyRoleRows([p(1, 100, "TOP", true), p(0, 200, "MIDDLE", false), p(5, 200, "", false)])).toEqual([]);
  });

  it("otp du participant porté dans la clé", () => {
    const rows = buildEnemyRoleRows([p(1, 100, "TOP", true, true), p(3, 200, "TOP", false)]);
    expect(rows.map((r) => r.otp)).toEqual([true, false]);
  });
});

describe("buildEnemyRoleUpsert", () => {
  it("null sans ligne", () => {
    expect(buildEnemyRoleUpsert([])).toBeNull();
  });

  it("INSERT multi-lignes avec ON CONFLICT sur la clé complète", () => {
    const rows = buildEnemyRoleRows([p(1, 100, "TOP", true), p(3, 200, "MIDDLE", false)]);
    const up = buildEnemyRoleUpsert(rows)!;
    expect(up.query).toContain("INSERT INTO champion_enemy_role_stats");
    expect(up.query).toContain(
      "ON CONFLICT (patch, rank_tier, region, champion_id, role, enemy_champion_id, enemy_role, otp)",
    );
    expect(up.query).toContain("count_game = champion_enemy_role_stats.count_game + EXCLUDED.count_game");
    expect(up.params).toHaveLength(20);
    expect(up.params.slice(0, 10)).toEqual(["16.23", "GOLD", "euw1", 1, "TOP", 3, "MIDDLE", false, 1, 1]);
  });
});
