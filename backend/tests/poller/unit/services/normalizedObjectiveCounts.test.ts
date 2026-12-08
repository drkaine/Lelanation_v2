import { describe, expect, it } from "vitest";
import { normalizedObjectiveCounts } from "../../../../src/services/normalizedObjectiveCounts.js";

const histogram = [
  { objective_type: "fire_drake", champion_id_initiator: 64 },
  { objective_type: "fire_drake", champion_id_initiator: 64 },
  { objective_type: "water_drake", champion_id_initiator: 54 },
  { objective_type: "elder_drake", champion_id_initiator: 64 },
  { objective_type: "rift_herald", champion_id_initiator: 64 },
  { objective_type: "horde", champion_id_initiator: 64 },
  { objective_type: "horde", champion_id_initiator: 0 },
  { objective_type: "baron", champion_id_initiator: 64 },
  { objective_type: "champion", champion_id_initiator: 64 },
];

const row = {
  champion_id: 64,
  win: true,
  dragon_kills: 3,
  dragon_takedowns: 4,
  rift_herald_takedowns: 2,
  baron_kills: 1,
  baron_takedowns: 2,
  turret_kills: 2,
  turret_takedowns: 5,
  inhibitor_kills: 1,
  inhibitor_takedowns: 1,
};

describe("normalizedObjectiveCounts", () => {
  it("reconstruit les count_* objectifs depuis participants + histogramme équipe (string jsonb)", () => {
    const team = { have_soul: true, soul_type: "fire", objective_outcome_histogram: JSON.stringify(histogram) };
    const out = normalizedObjectiveCounts(row, team);
    expect(out).toMatchObject({
      count_dragon_kill: 3,
      count_dragon_assist: 1,
      count_dragon_kill_ge1_game: 1,
      count_dragon_kill_ge2_game: 1,
      count_dragon_kill_ge3p_game: 1,
      count_dragon_involved_win: 4,
      count_fire_drake_kill: 2,
      count_elder_kill: 1,
      count_elder_involved_win: 1,
      count_rift_herald_kill: 1,
      count_rift_herald_assist: 1,
      count_rift_herald_kill_ge1_game: 1,
      count_rift_herald_involved_win: 2,
      count_horde_kill: 1,
      count_horde_kill_ge1_game: 1,
      count_horde_involved_win: 1,
      count_baron_assist: 1,
      count_baron_kill_ge1_game: 1,
      count_baron_involved_win: 2,
      count_tower_kill: 2,
      count_tower_assist: 3,
      count_tower_kill_ge2_game: 1,
      count_tower_involved_win: 5,
      count_inhibitor_kill: 1,
      count_inhibitor_assist: 0,
      count_inhibitor_involved_win: 1,
      count_fire_soul: 1,
    });
    expect(out.count_water_drake_kill ?? 0).toBe(0);
  });

  it("pas de involved_win en défaite, histogramme absent toléré", () => {
    const out = normalizedObjectiveCounts({ ...row, win: false }, undefined);
    expect(out.count_dragon_kill).toBe(3);
    expect(out.count_dragon_involved_win ?? 0).toBe(0);
    expect(out.count_rift_herald_kill ?? 0).toBe(0);
    expect(out.count_rift_herald_assist).toBe(2);
  });
});
