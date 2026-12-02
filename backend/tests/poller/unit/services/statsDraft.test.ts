import { describe, expect, it } from "vitest";
import { DRAFT_ROLES, packDraftPairs, packDraftChampions, draftPairSql, draftVersions, draftVersionsSql } from "../../../../src/services/statsDraftPack.js";

describe("packDraftChampions", () => {
  it("rôle → index, ignore rôle inconnu, entiers", () => {
    expect(
      packDraftChampions([
        { champion_id: 1, role: "TOP", games: "10", wins: "6" },
        { champion_id: 2, role: "UTILITY", games: 4, wins: 1 },
        { champion_id: 3, role: "", games: 4, wins: 1 },
      ]),
    ).toEqual([
      [1, 0, 10, 6],
      [2, 4, 4, 1],
    ]);
    expect(DRAFT_ROLES).toEqual(["TOP", "JUNGLE", "MIDDLE", "BOTTOM", "UTILITY"]);
  });
});

describe("packDraftPairs", () => {
  it("alliés : une seule direction par paire (clé la plus petite)", () => {
    const rows = [
      { champion_id: 5, role: "TOP", other_id: 2, other_role: "JUNGLE", games: 20, wins: 12 },
      { champion_id: 2, role: "JUNGLE", other_id: 5, other_role: "TOP", games: 20, wins: 12 },
    ];
    expect(packDraftPairs(rows, "ally")).toEqual([[2, 1, 5, 0, 20, 12]]);
  });

  it("ennemis : direction inverse ramenée sur la plus petite clé (wins = games − wins)", () => {
    const rows = [{ champion_id: 5, role: "TOP", other_id: 2, other_role: "MIDDLE", games: 20, wins: 12 }];
    expect(packDraftPairs(rows, "enemy")).toEqual([[2, 2, 5, 0, 20, 8]]);
  });

  it("ennemis : les deux directions présentes → une seule gardée", () => {
    const rows = [
      { champion_id: 2, role: "MIDDLE", other_id: 5, other_role: "TOP", games: 20, wins: 8 },
      { champion_id: 5, role: "TOP", other_id: 2, other_role: "MIDDLE", games: 20, wins: 12 },
    ];
    expect(packDraftPairs(rows, "enemy")).toEqual([[2, 2, 5, 0, 20, 8]]);
  });

  it("même champion, rôles différents : ordre par rôle", () => {
    const rows = [{ champion_id: 2, role: "MIDDLE", other_id: 2, other_role: "TOP", games: 10, wins: 3 }];
    expect(packDraftPairs(rows, "enemy")).toEqual([[2, 0, 2, 2, 10, 7]]);
  });
});

describe("draftPairSql", () => {
  it("somme par paire avec seuil de parties", () => {
    const q = draftPairSql("champion_enemy_role_stats e", "e", "enemy_champion_id", "enemy_role", "e.rank_tier = 'GOLD'", 30);
    expect(q).toContain("FROM champion_enemy_role_stats e");
    expect(q).toContain("e.enemy_champion_id AS other_id");
    expect(q).toContain("e.enemy_role AS other_role");
    expect(q).toContain("WHERE e.rank_tier = 'GOLD'");
    expect(q).toContain("HAVING SUM(e.count_game) >= 30");
  });
});

describe("draftVersions", () => {
  it("liste virgules ou répétée, normalise X.Y, dédoublonne, rejette l'invalide", () => {
    expect(draftVersions(["16.22.1,16.23", "16.22", "x'; DROP", ""])).toEqual(["16.22", "16.23"]);
    expect(draftVersions(undefined)).toEqual([]);
    expect(draftVersions("16.23")).toEqual(["16.23"]);
  });
});

describe("draftVersionsSql", () => {
  it("rien pour 0 ou 1 version (gérée par la partition)", () => {
    expect(draftVersionsSql("en", [])).toBeNull();
    expect(draftVersionsSql("en", ["16.23"])).toBeNull();
  });
  it("OR de LIKE pour plusieurs versions", () => {
    expect(draftVersionsSql("en", ["16.22", "16.23"])).toBe(
      "(en.game_version LIKE '16.22%' OR en.game_version LIKE '16.23%')",
    );
  });
});
