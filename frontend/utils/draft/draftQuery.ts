/** Draft ↔ query string (`?a=1..3..&e=....99&b=7.........8`) : slot vide = chaîne vide. */
import { DRAFT_BAN_COUNT, DRAFT_ROLE_COUNT, type DraftState } from './draftModel'

function encode(team: readonly (number | null)[]): string {
  return team.map(id => (id == null ? '' : String(id))).join('.')
}

/** `seen` partagé entre équipes et bans : un champion n'apparaît qu'une fois. */
function decode(raw: unknown, size: number, seen: Set<number>): (number | null)[] {
  const parts = typeof raw === 'string' ? raw.split('.') : []
  return Array.from({ length: size }, (_, i) => {
    const n = Number(parts[i])
    if (!parts[i] || !Number.isInteger(n) || n <= 0 || seen.has(n)) return null
    seen.add(n)
    return n
  })
}

type DraftQuery = { a?: string; e?: string; b?: string }

export function draftToQuery(d: DraftState): DraftQuery {
  const out: DraftQuery = {}
  if (d.ally.some(x => x != null)) out.a = encode(d.ally)
  if (d.enemy.some(x => x != null)) out.e = encode(d.enemy)
  if (d.bans.some(x => x != null)) out.b = encode(d.bans)
  return out
}

export function draftFromQuery(q: { a?: unknown; e?: unknown; b?: unknown }): DraftState {
  const seen = new Set<number>()
  return {
    ally: decode(q.a, DRAFT_ROLE_COUNT, seen),
    enemy: decode(q.e, DRAFT_ROLE_COUNT, seen),
    bans: decode(q.b, DRAFT_BAN_COUNT, seen),
  }
}
