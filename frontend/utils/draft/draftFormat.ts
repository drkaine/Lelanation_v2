/** Affichage des chiffres du draft (pourcentages, deltas en points de winrate). */

export function formatDraftPercent(p: number): string {
  return `${(p * 100).toFixed(1)}%`
}

export function formatDraftDelta(d: number): string {
  const pts = Math.round(d * 1000) / 10
  if (pts === 0) return '0.0'
  return `${pts > 0 ? '+' : '−'}${Math.abs(pts).toFixed(1)}`
}

export function draftDeltaTone(d: number): 'good' | 'bad' | 'neutral' {
  if (d >= 0.005) return 'good'
  if (d <= -0.005) return 'bad'
  return 'neutral'
}
