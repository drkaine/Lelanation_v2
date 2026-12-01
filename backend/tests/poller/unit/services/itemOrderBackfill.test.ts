import { describe, expect, it, vi } from 'vitest'
import { runItemOrderBackfill, type ItemOrderBackfillDeps } from '../../../../src/services/itemOrderBackfill.js'

function deps(ids: string[], over: Partial<ItemOrderBackfillDeps> = {}) {
  const calls: string[] = []
  const d: ItemOrderBackfillDeps = {
    pageSize: 2,
    setup: vi.fn(async () => { calls.push('setup') }),
    listIds: vi.fn(async (after: string | null, limit: number) => {
      const rest = ids.filter((id) => after == null || id > after)
      return rest.slice(0, limit)
    }),
    processIds: vi.fn(async (page: string[]) => { calls.push(`page:${page.join(',')}`); return page.length }),
    swap: vi.fn(async () => { calls.push('swap') }),
    drop: vi.fn(async () => { calls.push('drop') }),
    withLock: async (fn) => ({ ran: true, value: await fn(async () => true) }),
    ...over,
  }
  return { d, calls }
}

describe('runItemOrderBackfill : reconstruit champion_item_order_stats sous verrou', () => {
  it('fantôme, pages par curseur, puis bascule', async () => {
    const { d, calls } = deps(['a', 'b', 'c'])
    await expect(runItemOrderBackfill(d)).resolves.toBe(3)
    expect(calls).toEqual(['setup', 'page:a,b', 'page:c', 'swap'])
    expect(d.listIds).toHaveBeenNthCalledWith(2, 'b', 2)
  })

  it('erreur pendant la construction → fantôme supprimé, pas de bascule', async () => {
    const { d, calls } = deps(['a', 'b', 'c'], {
      processIds: vi.fn(async () => { throw new Error('boom') }),
    })
    await expect(runItemOrderBackfill(d)).rejects.toThrow('boom')
    expect(calls).toEqual(['setup', 'drop'])
  })

  it('verrou indisponible → erreur, rien construit', async () => {
    const { d, calls } = deps(['a'], { withLock: async () => ({ ran: false }) })
    await expect(runItemOrderBackfill(d)).rejects.toThrow('aggregation_lock_busy')
    expect(calls).toEqual([])
  })
})
