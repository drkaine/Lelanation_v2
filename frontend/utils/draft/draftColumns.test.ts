import { describe, expect, it } from 'vitest'
import { fromDraftColumns, normalizeDraftPayload } from './draftColumns'

describe('fromDraftColumns', () => {
  it('colonnes (delta sur la 1re) → tuples', () => {
    expect(
      fromDraftColumns([
        [2, 5, 0],
        [0, 0, 1],
        [9, 1, 3],
      ])
    ).toEqual([
      [2, 0, 9],
      [7, 0, 1],
      [7, 1, 3],
    ])
  })
  it('aucune colonne → liste vide', () => {
    expect(fromDraftColumns([])).toEqual([])
  })
})

describe('normalizeDraftPayload', () => {
  const base = { version: '16.24', roles: ['TOP'], totalGames: 1 }
  it('layout columns → tuples', () => {
    expect(
      normalizeDraftPayload({
        ...base,
        layout: 'columns',
        champions: [
          [1, 4],
          [2, 0],
          [4, 10],
          [1, 6],
        ],
        allies: [],
        enemies: [[1], [0], [2], [1], [6], [3]],
      })
    ).toEqual({
      ...base,
      champions: [
        [1, 2, 4, 1],
        [5, 0, 10, 6],
      ],
      allies: [],
      enemies: [[1, 0, 2, 1, 6, 3]],
    })
  })
  it('ancien format (tuples) inchangé', () => {
    const p = { ...base, champions: [[1, 0, 2, 1]], allies: [], enemies: [] }
    expect(normalizeDraftPayload(p)).toEqual(p)
  })
})
