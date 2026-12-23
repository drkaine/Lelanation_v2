import { beforeEach, describe, expect, it, vi } from 'vitest'

const store = new Map<string, string>()

vi.mock('../../../../src/redis/client.js', () => ({
  redis: {
    status: 'ready',
    get: async (key: string) => store.get(key) ?? null,
    setex: async (key: string, _ttl: number, value: string) => void store.set(key, value),
    keys: async (pattern: string) => {
      const re = new RegExp(`^${pattern.replaceAll('*', '.*')}$`)
      return [...store.keys()].filter((key) => re.test(key))
    },
    del: async (...keys: string[]) => keys.forEach((key) => store.delete(key)),
  },
}))

const { statsRedisCacheDelNamespace, statsRedisCacheGet, statsRedisCacheSet } = await import(
  '../../../../src/services/statsRedisCache.js'
)
const { runWithStatsRegion } = await import('../../../../src/stats/statsRegion.js')

describe('statsRedisCacheDelNamespace', () => {
  beforeEach(() => store.clear())

  it('purges the namespace for every region, in memory and in Redis', async () => {
    await statsRedisCacheSet('tier-list', 'k', 1, 60_000)
    await runWithStatsRegion(['KR'], () => statsRedisCacheSet('tier-list', 'k', 2, 60_000))
    expect(store.size).toBe(2)

    await statsRedisCacheDelNamespace('tier-list')

    expect(store.size).toBe(0)
    expect(await statsRedisCacheGet('tier-list', 'k')).toBeNull()
    expect(await runWithStatsRegion(['KR'], () => statsRedisCacheGet('tier-list', 'k'))).toBeNull()
  })

  it('leaves the other namespaces untouched', async () => {
    await statsRedisCacheSet('overview', 'tier-list:k', 1, 60_000)
    await statsRedisCacheDelNamespace('tier-list')
    expect(await statsRedisCacheGet('overview', 'tier-list:k')).toBe(1)
  })
})
