/** Integer query param kept within [min, max]; `fallback` when absent or not a number. */
export function clampedInt(value: unknown, fallback: number, min: number, max: number): number {
  const parsed = Number(value ?? fallback)
  return Number.isFinite(parsed) ? Math.max(min, Math.min(max, Math.trunc(parsed))) : fallback
}

/** `?lines=` of the log routes: 200 unless a positive number, never above `max`. */
export function lineCount(value: unknown, max: number): number {
  const parsed = Number(value)
  return Number.isFinite(parsed) && parsed > 0 ? Math.min(parsed, max) : 200
}
