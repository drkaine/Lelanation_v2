import { readFileSync } from "fs";
import { join } from "path";
import { describe, expect, it } from "vitest";

const root = join(__dirname, "../../../..");
const dir = join(root, "drizzle/migrations");
const sql = readFileSync(join(dir, "0055_champion_item_order_stats.sql"), "utf8");
const journal = JSON.parse(readFileSync(join(dir, "meta/_journal.json"), "utf8")) as {
  entries: { idx: number; tag: string }[];
};

describe("migration 0055 : champion_item_order_stats (items par slot)", () => {
  it("est au journal", () => {
    expect(journal.entries.find((e) => e.idx === 55)?.tag).toBe("0055_champion_item_order_stats");
  });

  it("partitionnée par patch avec partition DEFAULT", () => {
    expect(sql).toMatch(/PARTITION BY LIST \(patch\)/);
    expect(sql).toMatch(/champion_item_order_stats_p_default PARTITION OF champion_item_order_stats DEFAULT/);
  });

  it("clé avec slot, item, champion_transform et otp", () => {
    expect(sql).toMatch(
      /PRIMARY KEY \(patch, role, rank_tier, region, champion_id, champion_transform, otp, slot, item_id\)/,
    );
  });
});
