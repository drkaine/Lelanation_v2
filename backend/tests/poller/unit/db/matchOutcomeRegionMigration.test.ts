import { readFileSync } from "fs";
import { join } from "path";
import { describe, expect, it } from "vitest";

const root = join(__dirname, "../../../..");
const dir = join(root, "drizzle/migrations");
const sql = readFileSync(join(dir, "0054_match_outcome_region_pk.sql"), "utf8");
const journal = JSON.parse(readFileSync(join(dir, "meta/_journal.json"), "utf8")) as {
  entries: { idx: number; tag: string }[];
};
const worker = readFileSync(join(root, "src/workers/ingestion.worker.ts"), "utf8");

describe("migration 0054 : région dans la clé de match_outcome_stats", () => {
  it("est au journal", () => {
    expect(journal.entries.find((e) => e.idx === 54)?.tag).toBe("0054_match_outcome_region_pk");
  });

  it("PK (patch, rank_tier, region, otp)", () => {
    expect(sql).toMatch(/PRIMARY KEY \(patch, rank_tier, region, otp\)/);
  });

  it("répartit l'existant par région au prorata de champion_stats, sans perdre de match", () => {
    expect(sql).toMatch(/FROM champion_stats/);
    // reste de l'arrondi redistribué : total par (patch, rank_tier, otp) conservé
    expect(sql).toMatch(/row_number\(\)/);
  });

  it("l'ingestion upsert sur la nouvelle clé et n'écrase plus la région", () => {
    const fn = worker.slice(worker.indexOf("async function upsertMatchOutcomeStats"));
    const body = fn.slice(0, fn.indexOf("\n}\n"));
    expect(body).toMatch(/ON CONFLICT \(patch, rank_tier, region, otp\)/);
    expect(body).not.toMatch(/region = EXCLUDED\.region/);
  });
});
