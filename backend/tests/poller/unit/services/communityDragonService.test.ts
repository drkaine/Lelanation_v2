import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import sharp from 'sharp'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const fetchBuffer = vi.hoisted(() => vi.fn())
vi.mock('../../../../src/utils/httpFetch.js', () => ({ fetchBuffer }))

import { CommunityDragonService } from '../../../../src/services/CommunityDragonService.js'

let root: string
let png: Buffer

/** 2×2 red square inside a 6×6 transparent image: something to trim. */
function borderedPng(): Promise<Buffer> {
  const red = { r: 255, g: 0, b: 0, alpha: 1 }
  const clear = { r: 0, g: 0, b: 0, alpha: 0 }
  return sharp({ create: { width: 40, height: 40, channels: 4, background: red } })
    .extend({ top: 40, bottom: 40, left: 40, right: 40, background: clear })
    .png()
    .toBuffer()
}

describe('CommunityDragonService', () => {
  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'cdragon-'))
    png = await borderedPng()
    fetchBuffer.mockReset().mockResolvedValue(png)
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })

  afterEach(async () => {
    vi.restoreAllMocks()
    await rm(root, { recursive: true, force: true })
  })

  const service = () => new CommunityDragonService(join(root, 'data'), join(root, 'champion'))

  it('unit_writes_every_group_and_sums_the_reports', async () => {
    const report = (await service().syncAll()).unwrap()

    expect(await readdir(join(root, 'data', 'ranked-emblem'))).toHaveLength(10)
    expect(await readdir(join(root, 'data', 'scoreboard-objectives'))).toHaveLength(15)
    expect(await readdir(join(root, 'data', 'minimap-pings'))).toHaveLength(21)
    expect(await readdir(join(root, 'data', 'map-planner'))).toHaveLength(13)
    expect(await readdir(join(root, 'champion'))).toEqual(['kayn_ass_square.png', 'kayn_slay_square.png'])
    expect(report).toMatchObject({ synced: 61, failed: 0, errors: [] })
    expect(report.groups.objectiveIcons.synced).toBe(15)
  })

  it('unit_trims_ranked_emblems_only', async () => {
    await service().syncAll()

    const width = async (...path: string[]) => (await sharp(join(root, 'data', ...path)).metadata()).width
    expect(await width('ranked-emblem', 'emblem-iron.png')).toBe(40)
    expect(await width('minimap-pings', 'ping.png')).toBe(120)
  })

  it('unit_reports_the_file_and_goes_on_when_a_download_fails_or_is_empty', async () => {
    fetchBuffer.mockImplementation(async (url: string) => {
      if (url.endsWith('/map11.png')) throw new Error('HTTP 404')
      return url.endsWith('/tower-100.png') ? Buffer.alloc(0) : png
    })

    const report = (await service().syncGroup('mapPlanner')).unwrap()

    expect(report).toEqual({
      synced: 11,
      failed: 2,
      errors: [
        { file: 'map11.png', error: 'HTTP 404' },
        { file: 'tower-100.png', error: 'No data returned' },
      ],
    })
  })

  it('unit_returns_an_error_when_the_target_directory_cannot_be_created', async () => {
    await writeFile(join(root, 'champion'), 'a file, not a directory')

    expect((await service().syncAll()).isErr()).toBe(true)
  })
})
