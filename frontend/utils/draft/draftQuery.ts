/** Draft ↔ query string (`?a=1..3..&e=....99`) : lien partageable, slot vide = chaîne vide. */
import type { DraftState } from './draftModel'

const SLOTS = 5

function encode(team: readonly (number | null)[]): string {
  return team.map(id => (id == null ? '' : String(id))).join('.')
}

function decode(raw: unknown): (number | null)[] {
  const parts = typeof raw === 'string' ? raw.split('.') : []
  const seen = new Set<number>()
  return Array.from({ length: SLOTS }, (_, i) => {
    const n = Number(parts[i])
    if (!parts[i] || !Number.isInteger(n) || n <= 0 || seen.has(n)) return null
    seen.add(n)
    return n
  })
}

export function draftToQuery(d: DraftState): { a?: string; e?: string } {
  const out: { a?: string; e?: string } = {}
  if (d.ally.some(x => x != null)) out.a = encode(d.ally)
  if (d.enemy.some(x => x != null)) out.e = encode(d.enemy)
  return out
}

export function draftFromQuery(q: { a?: unknown; e?: unknown }): DraftState {
  return { ally: decode(q.a), enemy: decode(q.e) }
}
