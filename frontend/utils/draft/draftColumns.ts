/**
 * Décodage du format « columns » de GET /api/stats/draft (layout=columns) :
 * une colonne par champ, la 1re en delta. ~2× plus petit en brotli que les tuples.
 */
import type { DraftChampionTuple, DraftPairTuple, DraftPayload } from './draftModel'

export function fromDraftColumns(cols: readonly (readonly number[])[]): number[][] {
  if (!cols.length) return []
  const n = cols[0]!.length
  const out: number[][] = new Array(n)
  let acc = 0
  for (let r = 0; r < n; r++) {
    acc += cols[0]![r]!
    const t = [acc]
    for (let c = 1; c < cols.length; c++) t.push(cols[c]![r]!)
    out[r] = t
  }
  return out
}

type RawDraftPayload = Omit<DraftPayload, 'champions' | 'allies' | 'enemies'> & {
  layout?: string
  champions: number[][]
  allies: number[][]
  enemies: number[][]
}

/** Accepte les deux formats (le cache serveur peut encore servir des tuples). */
export function normalizeDraftPayload(raw: RawDraftPayload): DraftPayload {
  if (raw.layout !== 'columns') return raw as DraftPayload
  const { layout: _layout, champions, allies, enemies, ...rest } = raw
  return {
    ...rest,
    champions: fromDraftColumns(champions) as DraftChampionTuple[],
    allies: fromDraftColumns(allies) as DraftPairTuple[],
    enemies: fromDraftColumns(enemies) as DraftPairTuple[],
  }
}
