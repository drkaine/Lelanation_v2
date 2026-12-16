import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

describe('statsFetch', () => {
  let fetchMock: ReturnType<typeof vi.fn>
  let mod: typeof import('./statsFetch')

  beforeEach(async () => {
    vi.resetModules()
    vi.useFakeTimers()
    fetchMock = vi.fn((url: string) => Promise.resolve({ url, n: fetchMock.mock.calls.length }))
    vi.stubGlobal('$fetch', fetchMock)
    vi.stubGlobal('window', {})
    mod = await import('./statsFetch')
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('partage les GET concurrents', async () => {
    const [a, b] = await Promise.all([mod.statsFetch('/x'), mod.statsFetch('/x')])
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(a).toEqual(b)
    expect(a).not.toBe(b)
  })

  it('côté client : resert une réponse récente sans requête, copie isolée', async () => {
    const first = await mod.statsFetch<{ n: number }>('/x')
    first.n = 999
    vi.advanceTimersByTime(30_000)
    const second = await mod.statsFetch<{ n: number }>('/x')
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(second.n).toBe(1)
  })

  it('refait la requête après expiration', async () => {
    await mod.statsFetch('/x')
    vi.advanceTimersByTime(mod.STATS_CLIENT_CACHE_MS + 1)
    await mod.statsFetch('/x')
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('ne garde pas les erreurs', async () => {
    fetchMock.mockRejectedValueOnce(new Error('boom'))
    await expect(mod.statsFetch('/x')).rejects.toThrow('boom')
    await mod.statsFetch('/x')
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('côté serveur (SSR) : aucun cache entre requêtes', async () => {
    vi.unstubAllGlobals()
    vi.stubGlobal('$fetch', fetchMock)
    vi.resetModules()
    mod = await import('./statsFetch')
    await mod.statsFetch('/x')
    await mod.statsFetch('/x')
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })
})
