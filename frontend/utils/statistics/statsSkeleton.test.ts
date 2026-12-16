import { describe, expect, it } from 'vitest'
import { statsSkeletonLayout } from './statsSkeleton'

describe('statsSkeletonLayout', () => {
  it('table : n lignes × colonnes, largeurs stables entre deux rendus (SSR = client)', () => {
    const a = statsSkeletonLayout('table', 3)
    expect(a.rows).toHaveLength(3)
    expect(a.rows.every(r => r.length === 5)).toBe(true)
    expect(statsSkeletonLayout('table', 3)).toEqual(a)
  })
  it('largeurs en % entre 30 et 100', () => {
    const all = statsSkeletonLayout('table', 8).rows.flat()
    expect(all.every(w => w >= 30 && w <= 100)).toBe(true)
    expect(new Set(all).size).toBeGreaterThan(1)
  })
  it('chart : barres de hauteur variable, aucune ligne', () => {
    const c = statsSkeletonLayout('chart', 12)
    expect(c.rows).toEqual([])
    expect(c.bars).toHaveLength(12)
    expect(c.bars.every(h => h >= 20 && h <= 100)).toBe(true)
  })
  it('text : une colonne par ligne ; borne 1..30', () => {
    expect(statsSkeletonLayout('text', 0).rows).toHaveLength(1)
    expect(statsSkeletonLayout('text', 99).rows).toHaveLength(30)
    expect(statsSkeletonLayout('text', 2).rows.every(r => r.length === 1)).toBe(true)
  })
})
