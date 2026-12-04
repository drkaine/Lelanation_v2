import { readFileSync } from "fs";
import { join } from "path";
import { describe, expect, it } from "vitest";
import { ITEM_PATH_KEY_COLUMNS, ITEM_PATH_SUM_COLUMNS } from "../../../../src/workers/itemPathRows.js";

const root = join(__dirname, "../../../..");
const dir = join(root, "drizzle/migrations");
const sql = readFileSync(join(dir, "0058_champion_item_path_stats.sql"), "utf8");
const journal = JSON.parse(readFileSync(join(dir, "meta/_journal.json"), "utf8")) as {
  entries: { idx: number; tag: string }[];
};

describe("migration 0058 : champion_item_path_stats (chemin d'achat × adversaire)", () => {
  it("est au journal", () => {
    expect(journal.entries.find((e) => e.idx === 58)?.tag).toBe("0058_champion_item_path_stats");
  });

  it("partitionnée par patch avec partition DEFAULT", () => {
    expect(sql).toMatch(/PARTITION BY LIST \(patch\)/);
    expect(sql).toMatch(/champion_item_path_stats_p_default PARTITION OF champion_item_path_stats DEFAULT/);
  });

  it("clé primaire = colonnes clés du constructeur de lignes", () => {
    expect(sql).toContain(`PRIMARY KEY (${ITEM_PATH_KEY_COLUMNS.join(", ")})`);
  });

  it("chaque colonne de somme existe", () => {
    for (const col of ITEM_PATH_SUM_COLUMNS) expect(sql).toMatch(new RegExp(`\\b${col} (integer|bigint)`));
  });
});
