/**
 * Cache de réponses /api/stats « servir puis rafraîchir » (stale-while-revalidate).
 * Frais : servi tel quel. Périmé : servi tout de suite, rafraîchi en arrière-plan
 * (auto-requête avec STATS_CACHE_REFRESH_HEADER). Seules les réponses 200 publiques
 * (Cache-Control sans no-store/private) sont stockées.
 */
import type { NextFunction, Request, Response } from 'express'

export const STATS_CACHE_REFRESH_HEADER = 'x-stats-cache-refresh'

export interface StatsCachedResponse {
  body: unknown
  storedAt: number
  cacheControl: string
}

export interface StatsResponseStore {
  get(key: string): Promise<StatsCachedResponse | null>
  set(key: string, value: StatsCachedResponse, ttlMs: number): Promise<void>
}

export interface StatsResponseCacheOptions {
  store: StatsResponseStore
  /** Relance la requête (URL d'origine) pour réécrire le cache. */
  refresh: (url: string) => Promise<void>
  freshMs: number
  maxStaleMs: number
  now?: () => number
  /** Compte les URLs demandées, pour le préchauffage. */
  popularity?: StatsPopularity
}

export function statsResponseCacheKey(url: string): string {
  const [path, query = ''] = url.split('?', 2)
  const params = new URLSearchParams(query)
  params.sort()
  const qs = params.toString()
  return qs ? `${path}?${qs}` : path
}

export function statsCacheState(
  storedAt: number,
  now: number,
  freshMs: number,
  maxStaleMs: number
): 'fresh' | 'stale' | 'expired' {
  const age = now - storedAt
  if (age < freshMs) return 'fresh'
  return age < maxStaleMs ? 'stale' : 'expired'
}

function isPublic(cacheControl: string | undefined): cacheControl is string {
  return !!cacheControl && /\bpublic\b/.test(cacheControl) && !/no-store|private/.test(cacheControl)
}

export function withStaleWhileRevalidate(cacheControl: string, swrSec: number): string {
  if (!isPublic(cacheControl) || cacheControl.includes('stale-while-revalidate')) return cacheControl
  return `${cacheControl}, stale-while-revalidate=${swrSec}`
}

export function createStatsResponseCache(opts: StatsResponseCacheOptions) {
  const now = opts.now ?? Date.now
  const refreshing = new Set<string>()
  const swrSec = Math.round(opts.maxStaleMs / 1000)

  function serve(res: Response, hit: StatsCachedResponse, state: string): void {
    res.set('X-Stats-Cache', state)
    res.set('Cache-Control', withStaleWhileRevalidate(hit.cacheControl, swrSec))
    res.json(hit.body)
  }

  function backgroundRefresh(key: string, url: string): void {
    if (refreshing.has(key)) return
    refreshing.add(key)
    void opts
      .refresh(url)
      .catch(() => undefined)
      .finally(() => refreshing.delete(key))
  }

  return async function statsResponseCache(req: Request, res: Response, next: NextFunction): Promise<void> {
    if (req.method !== 'GET') return next()
    const key = statsResponseCacheKey(req.originalUrl)
    const isRefresh = req.headers[STATS_CACHE_REFRESH_HEADER] === '1'

    if (!isRefresh) {
      const hit = await opts.store.get(key).catch(() => null)
      if (hit) {
        const state = statsCacheState(hit.storedAt, now(), opts.freshMs, opts.maxStaleMs)
        if (state !== 'expired') opts.popularity?.record(req.originalUrl)
        if (state === 'fresh') return serve(res, hit, 'HIT')
        if (state === 'stale') {
          backgroundRefresh(key, req.originalUrl)
          return serve(res, hit, 'STALE')
        }
      }
      res.set('X-Stats-Cache', 'MISS')
    }

    const originalJson = res.json.bind(res)
    res.json = (body: unknown) => {
      const cacheControl = res.get('Cache-Control')
      if (res.statusCode === 200 && isPublic(cacheControl)) {
        res.set('Cache-Control', withStaleWhileRevalidate(cacheControl, swrSec))
        // Seules les URLs cacheables comptent pour le préchauffage (pas les 4xx).
        if (!isRefresh) opts.popularity?.record(req.originalUrl)
        void opts.store
          .set(key, { body, storedAt: now(), cacheControl }, opts.maxStaleMs)
          .catch(() => undefined)
      }
      return originalJson(body)
    }
    next()
  }
}

/** Sous-ensemble du client ioredis utilisé par le store. */
export interface StatsRedisLike {
  status: string
  get(key: string): Promise<string | null>
  set(key: string, value: string, mode: 'PX', ttlMs: number): Promise<unknown>
}

/**
 * Store Redis (partagé entre workers, survit au redéploiement) + petite LRU mémoire
 * bornée en nombre d'entrées (le draft pèse ~1 Mo).
 */
export function createRedisStatsResponseStore(
  redis: StatsRedisLike,
  opts: { prefix?: string; memoryMax?: number } = {}
): StatsResponseStore {
  const prefix = opts.prefix ?? 'stats:resp:'
  const memoryMax = opts.memoryMax ?? 100
  const memory = new Map<string, StatsCachedResponse>()

  function remember(key: string, value: StatsCachedResponse): void {
    memory.delete(key)
    memory.set(key, value)
    while (memory.size > memoryMax) memory.delete(memory.keys().next().value as string)
  }

  return {
    async get(key) {
      const mem = memory.get(key)
      if (mem) {
        remember(key, mem)
        return mem
      }
      if (redis.status !== 'ready') return null
      const raw = await redis.get(prefix + key)
      if (!raw) return null
      const parsed = JSON.parse(raw) as StatsCachedResponse
      remember(key, parsed)
      return parsed
    },
    async set(key, value, ttlMs) {
      remember(key, value)
      if (redis.status !== 'ready') return
      await redis.set(prefix + key, JSON.stringify(value), 'PX', ttlMs)
    },
  }
}

export interface StatsPopularity {
  record(url: string): void
  top(n: number): string[]
  /** Divise les compteurs par deux ; oublie ceux tombés sous 0,5. */
  decay(): void
}

export function createStatsPopularity(maxEntries = 2000): StatsPopularity {
  const counts = new Map<string, number>()
  return {
    record(url) {
      const key = statsResponseCacheKey(url)
      if (!counts.has(key) && counts.size >= maxEntries) return
      counts.set(key, (counts.get(key) ?? 0) + 1)
    },
    top(n) {
      return [...counts.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, n)
        .map(([k]) => k)
    },
    decay() {
      for (const [k, v] of counts) {
        if (v / 2 < 0.5) counts.delete(k)
        else counts.set(k, v / 2)
      }
    },
  }
}

/** Rafraîchit en série les URLs les plus demandées (charge DB bornée), puis fait décroître. */
export async function runStatsPrewarm(
  popularity: StatsPopularity,
  refresh: (url: string) => Promise<void>,
  limit: number
): Promise<{ refreshed: number; failed: number }> {
  let refreshed = 0
  let failed = 0
  for (const url of popularity.top(limit)) {
    try {
      await refresh(url)
      refreshed++
    } catch {
      failed++
    }
  }
  popularity.decay()
  return { refreshed, failed }
}
