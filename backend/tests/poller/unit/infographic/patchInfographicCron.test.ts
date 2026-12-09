import { describe, expect, test, vi } from 'vitest'
import { infographicDiscordEmbed, runPatchInfographicOnce } from '../../../../src/cron/patchInfographic.js'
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

function baseDeps(overrides: Partial<PatchInfographicDeps> = {}) {
  return {
    fetchJson: async (path: string) => {
      if (path === 'versions-with-matches') return { versions: [{ version: '16.23', matchCount: 9 }] }
      throw new Error('ECONNREFUSED')
    },
    loadNames: async () => new Map(),
    listGenerated: async () => new Set<string>(),
    renderPng: async () => {},
    writeText: async () => {},
    readText: async () => null,
    log: { info: async () => {}, error: async () => {} },
    minNextPatchMatches: 1,
    ...overrides,
  } satisfies PatchInfographicDeps
}

describe('infographicDiscordEmbed', () => {
  test('idle: no notification', () => {
    expect(infographicDiscordEmbed({ status: 'idle' })).toBeNull()
  })

  test('generated: green embed with patch and file count', () => {
    const embed = infographicDiscordEmbed({ status: 'generated', patch: '16.23', files: ['a.png', 'b.png'] })
    expect(embed?.color).toBe(0x2ecc71)
    expect(embed?.title).toContain('16.23')
    expect(embed?.description).toContain('2')
  })

  test('failed: red embed with the error', () => {
    const embed = infographicDiscordEmbed({ status: 'failed', patch: '16.23', error: 'HTTP 500 regions' })
    expect(embed?.color).toBe(0xe74c3c)
    expect(embed?.title).toContain('16.23')
    expect(embed?.description).toContain('HTTP 500 regions')
  })
})

describe('runPatchInfographicOnce notifications', () => {
  test('generation failure is sent to Discord', async () => {
    const notify = vi.fn(async () => {})
    await runPatchInfographicOnce({ patch: '16.23' }, { ...baseDeps(), notify })
    expect(notify).toHaveBeenCalledTimes(1)
    expect(notify.mock.calls[0][0]).toMatchObject({ color: 0xe74c3c })
  })

  test('crash before generation (API down) is sent to Discord', async () => {
    const notify = vi.fn(async () => {})
    const deps = baseDeps({ fetchJson: async () => { throw new Error('ECONNREFUSED') } })
    expect(await runPatchInfographicOnce({}, { ...deps, notify })).toBeNull()
    expect(notify).toHaveBeenCalledTimes(1)
    expect(notify.mock.calls[0][0].description).toContain('ECONNREFUSED')
  })

  test('nothing to generate: no notification', async () => {
    const notify = vi.fn(async () => {})
    const deps = baseDeps({ fetchJson: async () => ({ versions: [{ version: '16.23', matchCount: 9 }] }) })
    expect(await runPatchInfographicOnce({}, { ...deps, notify })).toEqual({ status: 'idle' })
    expect(notify).not.toHaveBeenCalled()
  })

  test('a failing notifier never breaks the job', async () => {
    const notify = vi.fn(async () => { throw new Error('discord down') })
    await expect(runPatchInfographicOnce({ patch: '16.23' }, { ...baseDeps(), notify })).resolves.toMatchObject({ status: 'failed' })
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
