import { describe, expect, it, vi } from "vitest";

vi.mock("../../../../src/db/client.js", () => ({ sql: vi.fn() }));
vi.mock("../../../../src/services/normalizedMatchLoader.js", () => ({
  loadIngestionPayloadFromNormalizedTables: vi.fn(),
}));
vi.mock("../../../../src/services/matchIngestionPayload.js", () => ({
  rehydrateParticipantRanksForIngestion: vi.fn(),
}));
vi.mock("../../../../src/workers/ingestion.worker.js", () => ({
  upsertItemPathStats: vi.fn(),
}));

import { backfillMatchList } from "../../../../src/scripts/backfillChampionItemPathStats.js";

describe("backfillMatchList : boucle de backfill par match", () => {
  it("compte upsert / skip / échec, progression périodique et finale", async () => {
    const progress: string[] = [];
    const out = await backfillMatchList(
      ["a", "b", "c", "d"],
      async (id) => {
        if (id === "b") return "skipped";
        if (id === "c") throw new Error("boom");
        return "upserted";
      },
      { every: 2, log: (line) => progress.push(line) },
    );
    expect(out).toEqual({ processed: 4, upserted: 2, skipped: 1, failed: 1 });
    expect(progress.filter((l) => l.includes("progress="))).toEqual([
      "progress=2/4 upserted=1 skipped=1 failed=0",
      "progress=4/4 upserted=2 skipped=1 failed=1",
    ]);
    expect(
      progress.some((l) => l.includes("failed matchId=c error=boom")),
    ).toBe(true);
  });
});
