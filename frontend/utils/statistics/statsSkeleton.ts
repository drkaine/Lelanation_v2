/**
 * Gabarit des squelettes de chargement des stats : largeurs / hauteurs déterministes
 * (pas de Math.random → rendu SSR identique au client, pas de mismatch d'hydratation).
 */
export type StatsSkeletonVariant = 'table' | 'chart' | 'text'

export interface StatsSkeletonLayout {
  /** Lignes → largeurs de cellules en %. */
  rows: number[][]
  /** Hauteurs de barres en % (variant chart). */
  bars: number[]
}

const COLUMNS: Record<Exclude<StatsSkeletonVariant, 'chart'>, number> = { table: 5, text: 1 }

/** Pseudo-aléa stable dans [lo, hi]. */
function wobble(i: number, lo: number, hi: number): number {
  const x = Math.sin(i * 12.9898 + 78.233) * 43758.5453
  return Math.round(lo + (x - Math.floor(x)) * (hi - lo))
}

export function statsSkeletonLayout(
  variant: StatsSkeletonVariant,
  count: number
): StatsSkeletonLayout {
  const n = Math.min(30, Math.max(1, Math.floor(count) || 1))
  if (variant === 'chart') {
    return { rows: [], bars: Array.from({ length: n }, (_, i) => wobble(i, 20, 100)) }
  }
  const cols = COLUMNS[variant]
  return {
    rows: Array.from({ length: n }, (_, r) =>
      Array.from({ length: cols }, (_, c) => wobble(r * cols + c + 1, 30, 100))
    ),
    bars: [],
  }
}
