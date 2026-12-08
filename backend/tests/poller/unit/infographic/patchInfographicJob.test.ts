import { describe, expect, test, vi } from 'vitest'
import { runPatchInfographicJob, type PatchInfographicDeps } from '../../../../src/infographic/patchInfographicJob.js'

const stats = {
  champions: { totalMatches: 10, champions: [{ championId: 1, games: 10, winrate: 50, banrate: 1, byRole: {} }] },
  'overview-sides': { sideWinrate: { blue: { winrate: 50 }, red: { winrate: 50 } } },
  'overview-teams': { objectiveFirstWinrateGlobal: { baron: 80 } },
  'overview-duration-winrate': { buckets: [{ durationMin: 25, matchCount: 10 }] },
  'overview-abandons': { earlySurrenderRate: 1, surrenderRate: 20 },
} as Record<string, unknown>

function makeDeps(over: Partial<PatchInfographicDeps> = {}) {
  const calls: string[] = []
  const written: Record<string, string> = {}
  const deps: PatchInfographicDeps = {
    fetchJson: vi.fn(async (path: string) => {
      calls.push(path)
      if (path.startsWith('versions-with-matches'))
        return { versions: [{ version: '16.23', matchCount: 1000 }, { version: '16.24', matchCount: 9000 }] }
      if (path.startsWith('regions')) return { regions: ['EUW1', 'KR'] }
      return stats[path.split('?')[0]]
    }),
    loadNames: async () => new Map([[1, { id: 'Annie', en: 'Annie', fr: 'Annie' }]]),
    listGenerated: async () => new Set<string>(),
    renderPng: vi.fn(async () => {}),
    writeText: async (rel: string, content: string) => {
      written[rel] = content
    },
    readText: async (rel: string) => written[rel] ?? null,
    log: { info: vi.fn(async () => {}), error: vi.fn(async () => {}) },
    minNextPatchMatches: 5000,
    ...over,
  }
  return { deps, calls, written }
}

describe('runPatchInfographicJob', () => {
  test('generates fr/en × all regions + each region for the closed patch', async () => {
    const { deps, calls, written } = makeDeps()
    const out = await runPatchInfographicJob(deps)
    expect(out).toEqual({
      status: 'generated',
      patch: '16.23',
      files: [
        '16.23/fr-ALL.png', '16.23/en-ALL.png',
        '16.23/fr-EUW1.png', '16.23/en-EUW1.png',
        '16.23/fr-KR.png', '16.23/en-KR.png',
      ],
    })
    expect(calls).toContain('champions?version=16.23')
    expect(calls).toContain('overview-teams?version=16.23&region=KR')
    expect(deps.renderPng).toHaveBeenCalledWith(expect.stringContaining('Bilan du patch'), '16.23/fr-ALL.png')
    expect(JSON.parse(written['16.23/manifest.json'])).toMatchObject({ patch: '16.23', files: out.status === 'generated' ? out.files : [] })
  })

  test('index.json lists generated patches, newest first, replacing a regenerated one', async () => {
    const { deps, written } = makeDeps()
    written['index.json'] = JSON.stringify({
      patches: [
        { patch: '16.9', regions: ['ALL'], generatedAt: 'x' },
        { patch: '16.23', regions: ['ALL'], generatedAt: 'old' },
      ],
    })
    await runPatchInfographicJob(deps)
    const idx = JSON.parse(written['index.json'])
    expect(idx.patches.map((p: { patch: string }) => p.patch)).toEqual(['16.23', '16.9'])
    expect(idx.patches[0]).toMatchObject({ patch: '16.23', regions: ['ALL', 'EUW1', 'KR'], langs: ['fr', 'en'] })
  })

  test('nothing to do while no patch is closed', async () => {
    const { deps } = makeDeps({ listGenerated: async () => new Set(['16.23']) })
    expect(await runPatchInfographicJob(deps)).toEqual({ status: 'idle' })
    expect(deps.renderPng).not.toHaveBeenCalled()
  })

  test('explicit patch bypasses the already-generated check and regenerates', async () => {
    const { deps, calls } = makeDeps({ listGenerated: async () => new Set(['16.22']) })
    const out = await runPatchInfographicJob(deps, { patch: '16.22' })
    expect(out.status).toBe('generated')
    expect(calls.some((c) => c.startsWith('versions-with-matches'))).toBe(true) // statut provisoire
    expect(calls).toContain('champions?version=16.22&region=EUW1')
  })

  test('API failure is logged and reported, no manifest written', async () => {
    const { deps, written } = makeDeps({
      fetchJson: async (p: string) => {
        if (p.startsWith('versions-with-matches'))
          return { versions: [{ version: '16.23', matchCount: 1 }, { version: '16.24', matchCount: 9000 }] }
        throw new Error('HTTP 500')
      },
    })
    const out = await runPatchInfographicJob(deps)
    expect(out).toEqual({ status: 'failed', patch: '16.23', error: 'Error: HTTP 500' })
    expect(written).toEqual({})
    expect(deps.log.error).toHaveBeenCalled()
  })

  test('forced on a still-open patch → manifest provisional (regenerated once it closes)', async () => {
    const { deps, written } = makeDeps()
    await runPatchInfographicJob(deps, { patch: '16.24' })
    expect(JSON.parse(written['16.24/manifest.json']).provisional).toBe(true)
  })

  test('forced on a closed patch → manifest final', async () => {
    const { deps, written } = makeDeps()
    await runPatchInfographicJob(deps, { patch: '16.23' })
    expect(JSON.parse(written['16.23/manifest.json']).provisional).toBe(false)
  })
})
