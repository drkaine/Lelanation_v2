/**
 * Shared GET helper for /api/stats/*.
 *
 * Statistics pages fire dozens of requests on load and several watchers often ask for the very
 * same URL at the same time: identical concurrent GETs share one network request. Callers after
 * the first get their own copy of the payload, so in-place mutation by one consumer cannot leak
 * into another.
 *
 * In the browser, a completed response is also kept for STATS_CLIENT_CACHE_MS: switching tabs or
 * going back re-renders at once. Never on the server (the module is shared across SSR requests).
 */
type StatsFetchOptions = Parameters<typeof $fetch>[1]

const inflight = new Map<string, Promise<unknown>>()

export const STATS_CLIENT_CACHE_MS = 60_000
const STATS_CLIENT_CACHE_MAX = 60
const recent = new Map<string, { data: unknown; at: number }>()

function remember(url: string, data: unknown): void {
  if (typeof window === 'undefined') return
  recent.delete(url)
  recent.set(url, { data, at: Date.now() })
  while (recent.size > STATS_CLIENT_CACHE_MAX) recent.delete(recent.keys().next().value as string)
}

export function statsFetch<T = unknown>(url: string, options?: StatsFetchOptions): Promise<T> {
  const opts = options as
    | { method?: string; body?: unknown; signal?: unknown; onResponse?: unknown }
    | undefined
  const method = String(opts?.method ?? 'GET').toUpperCase()
  // Anything that is not a plain GET, or that carries per-call callbacks/cancellation, is not shared.
  if (method !== 'GET' || opts?.body || opts?.signal || opts?.onResponse) {
    return $fetch(url, options) as Promise<T>
  }

  const cached = recent.get(url)
  if (cached && Date.now() - cached.at < STATS_CLIENT_CACHE_MS) {
    return Promise.resolve(structuredClone(cached.data) as T)
  }

  const existing = inflight.get(url)
  if (existing) return existing.then(data => structuredClone(data)) as Promise<T>

  const request = ($fetch(url, options) as Promise<T>)
    .then(data => {
      remember(url, structuredClone(data))
      return data
    })
    .finally(() => {
      if (inflight.get(url) === request) inflight.delete(url)
    })
  inflight.set(url, request)
  return request
}
