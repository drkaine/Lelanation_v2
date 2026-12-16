import { describe, expect, it, vi } from 'vitest'
import {
  createRedisStatsResponseStore,
  createStatsPopularity,
  createStatsResponseCache,
  runStatsPrewarm,
  statsCacheState,
  statsResponseCacheKey,
  withStaleWhileRevalidate,
  type StatsResponseStore,
} from '../../../../src/services/statsResponseCache.js'

function memoryStore(): StatsResponseStore & { data: Map<string, unknown> } {
  const data = new Map<string, unknown>()
  return {
    data,
    get: async k => (data.get(k) as never) ?? null,
    set: async (k, v) => {
      data.set(k, v)
    },
  }
}

function fakeRes() {
  const headers = new Map<string, string>()
  const res = {
    statusCode: 200,
    body: undefined as unknown,
    headers,
    set(k: string, v: string) {
      headers.set(k.toLowerCase(), v)
      return res
    },
    get(k: string) {
      return headers.get(k.toLowerCase())
    },
    json(b: unknown) {
      res.body = b
      return res
    },
  }
  return res
}

const flush = () => new Promise(r => setTimeout(r, 0))

describe('statsResponseCacheKey', () => {
  it('trie les paramètres pour que l’ordre ne change pas la clé', () => {
    expect(statsResponseCacheKey('/tier-list?rank=GOLD&patch=16.24')).toBe(
      statsResponseCacheKey('/tier-list?patch=16.24&rank=GOLD')
    )
    expect(statsResponseCacheKey('/draft')).toBe('/draft')
  })
})

describe('statsCacheState', () => {
  it('fresh, stale puis expired', () => {
    expect(statsCacheState(1000, 1500, 1000, 5000)).toBe('fresh')
    expect(statsCacheState(1000, 3000, 1000, 5000)).toBe('stale')
    expect(statsCacheState(1000, 7000, 1000, 5000)).toBe('expired')
  })
})

describe('withStaleWhileRevalidate', () => {
  it('ajoute stale-while-revalidate aux réponses publiques seulement', () => {
    expect(withStaleWhileRevalidate('public, max-age=300', 86400)).toBe(
      'public, max-age=300, stale-while-revalidate=86400'
    )
    expect(withStaleWhileRevalidate('no-store', 86400)).toBe('no-store')
    expect(withStaleWhileRevalidate('public, max-age=1, stale-while-revalidate=5', 9)).toBe(
      'public, max-age=1, stale-while-revalidate=5'
    )
  })
})

describe('createStatsResponseCache', () => {
  const base = { freshMs: 1000, maxStaleMs: 10_000 }

  it('miss : laisse passer, stocke la réponse publique', async () => {
    const store = memoryStore()
    const mw = createStatsResponseCache({ ...base, store, refresh: vi.fn(), now: () => 0 })
    const res = fakeRes()
    const next = vi.fn(() => {
      res.set('Cache-Control', 'public, max-age=300')
      res.json({ a: 1 })
    })
    await mw({ method: 'GET', originalUrl: '/api/stats/x?b=1', headers: {} } as never, res as never, next)
    await flush()
    expect(next).toHaveBeenCalled()
    expect(res.get('X-Stats-Cache')).toBe('MISS')
    expect(res.get('Cache-Control')).toContain('stale-while-revalidate')
    expect([...store.data.values()][0]).toEqual({ body: { a: 1 }, storedAt: 0, cacheControl: 'public, max-age=300' })
  })

  it('ne stocke pas no-store ni les erreurs', async () => {
    const store = memoryStore()
    const mw = createStatsResponseCache({ ...base, store, refresh: vi.fn(), now: () => 0 })
    const res = fakeRes()
    await mw({ method: 'GET', originalUrl: '/a', headers: {} } as never, res as never, () => {
      res.set('Cache-Control', 'no-store')
      res.json({})
    })
    const res2 = fakeRes()
    res2.statusCode = 500
    await mw({ method: 'GET', originalUrl: '/b', headers: {} } as never, res2 as never, () => {
      res2.set('Cache-Control', 'public, max-age=1')
      res2.json({})
    })
    await flush()
    expect(store.data.size).toBe(0)
  })

  it('hit frais : sert le cache sans appeler la route', async () => {
    const store = memoryStore()
    store.data.set('/x', { body: { v: 1 }, storedAt: 0, cacheControl: 'public, max-age=60' })
    const refresh = vi.fn()
    const mw = createStatsResponseCache({ ...base, store, refresh, now: () => 500 })
    const res = fakeRes()
    const next = vi.fn()
    await mw({ method: 'GET', originalUrl: '/x', headers: {} } as never, res as never, next)
    expect(next).not.toHaveBeenCalled()
    expect(res.body).toEqual({ v: 1 })
    expect(res.get('X-Stats-Cache')).toBe('HIT')
    expect(refresh).not.toHaveBeenCalled()
  })

  it('hit périmé : sert le cache puis rafraîchit une seule fois', async () => {
    const store = memoryStore()
    store.data.set('/x', { body: { v: 1 }, storedAt: 0, cacheControl: 'public, max-age=60' })
    let done!: () => void
    const refresh = vi.fn(() => new Promise<void>(r => (done = r)))
    const mw = createStatsResponseCache({ ...base, store, refresh, now: () => 5000 })
    for (let i = 0; i < 2; i++) {
      const res = fakeRes()
      await mw({ method: 'GET', originalUrl: '/x', headers: {} } as never, res as never, vi.fn())
      expect(res.body).toEqual({ v: 1 })
      expect(res.get('X-Stats-Cache')).toBe('STALE')
    }
    expect(refresh).toHaveBeenCalledTimes(1)
    expect(refresh).toHaveBeenCalledWith('/x')
    done()
  })

  it('en-tête de rafraîchissement : ignore la lecture, écrit le résultat', async () => {
    const store = memoryStore()
    store.data.set('/x', { body: { v: 1 }, storedAt: 0, cacheControl: 'public, max-age=60' })
    const mw = createStatsResponseCache({ ...base, store, refresh: vi.fn(), now: () => 9 })
    const res = fakeRes()
    const next = vi.fn(() => {
      res.set('Cache-Control', 'public, max-age=60')
      res.json({ v: 2 })
    })
    await mw(
      { method: 'GET', originalUrl: '/x', headers: { 'x-stats-cache-refresh': '1' } } as never,
      res as never,
      next
    )
    await flush()
    expect(next).toHaveBeenCalled()
    expect(store.data.get('/x')).toMatchObject({ body: { v: 2 }, storedAt: 9 })
  })

  it('ignore les méthodes autres que GET', async () => {
    const store = memoryStore()
    const next = vi.fn()
    const mw = createStatsResponseCache({ ...base, store, refresh: vi.fn() })
    await mw({ method: 'POST', originalUrl: '/x', headers: {} } as never, fakeRes() as never, next)
    expect(next).toHaveBeenCalled()
  })
})

describe('createRedisStatsResponseStore', () => {
  function fakeRedis(status = 'ready') {
    const data = new Map<string, string>()
    return {
      data,
      status,
      get: vi.fn(async (k: string) => data.get(k) ?? null),
      set: vi.fn(async (k: string, v: string) => {
        data.set(k, v)
        return 'OK'
      }),
    }
  }
  const entry = (v: number) => ({ body: { v }, storedAt: v, cacheControl: 'public, max-age=1' })

  it('écrit dans Redis avec TTL et relit depuis Redis après éviction mémoire', async () => {
    const redis = fakeRedis()
    const store = createRedisStatsResponseStore(redis, { memoryMax: 1 })
    await store.set('/a', entry(1), 5000)
    await store.set('/b', entry(2), 5000)
    expect(redis.set).toHaveBeenCalledWith('stats:resp:/a', JSON.stringify(entry(1)), 'PX', 5000)
    expect(await store.get('/a')).toEqual(entry(1))
    expect(redis.get).toHaveBeenCalledWith('stats:resp:/a')
  })

  it('Redis indisponible : mémoire seule', async () => {
    const redis = fakeRedis('end')
    const store = createRedisStatsResponseStore(redis)
    await store.set('/a', entry(1), 5000)
    expect(redis.set).not.toHaveBeenCalled()
    expect(await store.get('/a')).toEqual(entry(1))
    expect(await store.get('/zz')).toBeNull()
  })
})

describe('popularité et préchauffage', () => {
  it('top trié par fréquence, clé normalisée, décroissance à chaque passage', async () => {
    const pop = createStatsPopularity()
    pop.record('/api/stats/a?y=1&x=2')
    pop.record('/api/stats/a?x=2&y=1')
    pop.record('/api/stats/b')
    expect(pop.top(5)).toEqual(['/api/stats/a?x=2&y=1', '/api/stats/b'])
    const refresh = vi.fn(async () => undefined)
    await runStatsPrewarm(pop, refresh, 1)
    expect(refresh).toHaveBeenCalledTimes(1)
    expect(refresh).toHaveBeenCalledWith('/api/stats/a?x=2&y=1')
    // b (1 → 0.5 → oublié sous le seuil après deux passages)
    await runStatsPrewarm(pop, refresh, 5)
    expect(pop.top(5)).toEqual(['/api/stats/a?x=2&y=1'])
  })

  it('une erreur de rafraîchissement n’arrête pas les suivants', async () => {
    const pop = createStatsPopularity()
    pop.record('/a')
    pop.record('/a')
    pop.record('/b')
    const refresh = vi.fn(async (u: string) => {
      if (u === '/a') throw new Error('boom')
    })
    expect(await runStatsPrewarm(pop, refresh, 5)).toEqual({ refreshed: 1, failed: 1 })
  })

  it('le middleware n’enregistre que les GET cacheables (pas les rafraîchissements)', async () => {
    const pop = createStatsPopularity()
    const mw = createStatsResponseCache({
      store: memoryStore(),
      refresh: vi.fn(),
      freshMs: 1,
      maxStaleMs: 2,
      popularity: pop,
    })
    const call = async (url: string, headers: Record<string, string>, cc: string, status = 200) => {
      const res = fakeRes()
      res.statusCode = status
      await mw({ method: 'GET', originalUrl: url, headers } as never, res as never, () => {
        res.set('Cache-Control', cc)
        res.json({})
      })
    }
    await call('/x', {}, 'public, max-age=1')
    await call('/y', { 'x-stats-cache-refresh': '1' }, 'public, max-age=1')
    await call('/z', {}, 'no-store')
    await call('/w', {}, 'public, max-age=1', 400)
    expect(pop.top(5)).toEqual(['/x'])
  })
})
