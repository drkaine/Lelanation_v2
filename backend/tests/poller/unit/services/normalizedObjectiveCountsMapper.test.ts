import { describe, expect, it } from "vitest";
import { participantRowsToParsedDtos } from "../../../../src/services/normalizedParticipantMapper.js";

const match = {
  riotMatchId: "EUW1_1",
  patch: "16.23",
  region: "euw1",
  gameDate: "2026-12-01",
  gameDurationSec: 1800,
  earlySurrender: false,
  surrender: false,
};

describe("participantRowsToParsedDtos — objectifs", () => {
  it("remplit count_* champion_stats et herald kill/assist champion_vs (self + opponent)", () => {
    const rows = [
      { participant_id: 1, team_id: 100, team_position: "TOP", champion_id: 54, win: true, rift_herald_takedowns: 1, dragon_kills: 1, dragon_takedowns: 1 },
      { participant_id: 6, team_id: 200, team_position: "TOP", champion_id: 86, win: false, rift_herald_takedowns: 2 },
    ];
    const teams = [
      { team_id: 100, have_soul: false, objective_outcome_histogram: [{ objective_type: "fire_drake", champion_id_initiator: 54 }] },
      { team_id: 200, objective_outcome_histogram: JSON.stringify([{ objective_type: "rift_herald", champion_id_initiator: 86 }]) },
    ];
    const [self] = participantRowsToParsedDtos(rows, match, teams) as unknown as Record<string, number>[];
    expect(self).toMatchObject({
      count_dragon_kill: 1,
      count_fire_drake_kill: 1,
      count_rift_herald_assist: 1,
      sum_herald_kill: 0,
      sum_herald_assist: 1,
      sum_herald_kill_by_opponent: 1,
      sum_herald_assist_by_opponent: 1,
    });
  });
});
