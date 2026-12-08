import { describe, expect, it } from "vitest";
import { applyNormalizedLaneMetrics } from "../../../../src/services/normalizedParticipantRehydration.js";

describe("applyNormalizedLaneMetrics — objectifs drake/herald/void", () => {
  it("réhydrate drake/herald/void depuis les colonnes participants (self et opponent)", () => {
    const self = { dragon_kills: 2, dragon_takedowns: 3, void_monster_kill: 4 };
    const opp = { dragon_kills: 0, dragon_takedowns: 2, void_monster_kill: 1 };
    const dto: Record<string, unknown> = {};
    applyNormalizedLaneMetrics(dto, self, opp, 6);
    expect(dto).toMatchObject({
      sum_drake_kill: 2,
      sum_drake_assist: 1,
      sum_drake_kill_by_opponent: 0,
      sum_drake_assist_by_opponent: 2,
      sum_void_kill: 4,
      sum_void_kill_by_opponent: 1,
    });
  });

  it("borne l'assist drake à 0 si takedowns < kills", () => {
    const dto: Record<string, unknown> = {};
    applyNormalizedLaneMetrics(dto, { dragon_kills: 3, dragon_takedowns: 1 }, {}, 6);
    expect(dto.sum_drake_assist).toBe(0);
  });
});
