import { describe, expect, test, vi } from 'vitest'
import { runPatchInfographicOnce } from '../../../../src/cron/patchInfographic.js'
import { isFinalManifest, parseChampionNames } from '../../../../src/infographic/patchInfographicIo.js'
import type { PatchInfographicDeps } from '../../../../src/infographic/patchInfographicJob.js'

describe('parseChampionNames', () => {
  test('maps numeric key to DDragon id, english and french names', () => {
    const map = parseChampionNames(
      { champions: [{ id: 'MasterYi', key: 11, name: 'Master Yi' }, { id: 'Zed', key: '238', name: 'Zed' }] },
      { '11': 'Maître Yi' },
    )
    expect(map.get(11)).toEqual({ id: 'MasterYi', en: 'Master Yi', fr: 'Maître Yi' })
    expect(map.get(238)).toEqual({ id: 'Zed', en: 'Zed', fr: 'Zed' })
  })
})

describe('runPatchInfographicOnce', () => {
  test('API down: logged, returns null, browser disposed', async () => {
    const dispose = vi.fn(async () => {})
    const error = vi.fn(async () => {})
    const deps = {
      fetchJson: async () => {
        throw new Error('ECONNREFUSED')
      },
      loadNames: async () => new Map(),
      listGenerated: async () => new Set<string>(),
      renderPng: async () => {},
      writeText: async () => {},
      readText: async () => null,
      log: { info: async () => {}, error },
      minNextPatchMatches: 1,
      dispose,
    } satisfies PatchInfographicDeps & { dispose: () => Promise<void> }
    expect(await runPatchInfographicOnce({}, deps)).toBeNull()
    expect(error).toHaveBeenCalled()
    expect(dispose).toHaveBeenCalled()
  })
})

describe('isFinalManifest', () => {
  test('provisional manifest is not final; legacy and final ones are', () => {
    expect(isFinalManifest('{"patch":"16.23","provisional":true}')).toBe(false)
    expect(isFinalManifest('{"patch":"16.23","provisional":false}')).toBe(true)
    expect(isFinalManifest('{"patch":"16.22"}')).toBe(true)
    expect(isFinalManifest('not json')).toBe(false)
  })
})
