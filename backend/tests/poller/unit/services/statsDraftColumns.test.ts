import { describe, expect, it } from "vitest";
import { draftDataToColumns, toDraftColumns } from "../../../../src/services/statsDraftPack.js";

describe("toDraftColumns", () => {
  it("trie, transpose en colonnes, delta sur la 1re colonne", () => {
    expect(
      toDraftColumns([
        [7, 1, 3, 0, 10, 4],
        [2, 0, 9, 4, 5, 2],
        [7, 0, 1, 2, 8, 3],
      ]),
    ).toEqual([
      [2, 5, 0],
      [0, 0, 1],
      [9, 1, 3],
      [4, 2, 0],
      [5, 8, 10],
      [2, 3, 4],
    ]);
  });

  it("liste vide → aucune colonne", () => {
    expect(toDraftColumns([])).toEqual([]);
  });
});

describe("draftDataToColumns", () => {
  it("passe champions/allies/enemies en colonnes et marque layout", () => {
    const out = draftDataToColumns({
      version: "16.24",
      totalGames: 3,
      champions: [[5, 0, 10, 6], [1, 2, 4, 1]],
      allies: [],
      enemies: [[1, 0, 2, 1, 6, 3]],
    });
    expect(out).toEqual({
      version: "16.24",
      totalGames: 3,
      layout: "columns",
      champions: [[1, 4], [2, 0], [4, 10], [1, 6]],
      allies: [],
      enemies: [[1], [0], [2], [1], [6], [3]],
    });
  });
});
