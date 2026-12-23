import { promises as fs } from 'fs'
import { join } from 'path'
import sharp from 'sharp'
import { Result } from '../utils/Result.js'
import type { AppError } from '../utils/errors.js'
import { FileManager } from '../utils/fileManager.js'
import { fetchBuffer } from '../utils/httpFetch.js'

const CD_BASE = 'https://raw.communitydragon.org/latest'
const CD_PLUGINS = `${CD_BASE}/plugins`
const CD_GAME_ASSETS = `${CD_BASE}/game/assets`

export type AssetGroup = 'rankedEmblems' | 'objectiveIcons' | 'pingIcons' | 'mapPlanner' | 'kaynHud'

export interface AssetSyncReport {
  synced: number
  failed: number
  errors: Array<{ file: string; error: string }>
}

export interface FullSyncReport extends AssetSyncReport {
  groups: Record<AssetGroup, AssetSyncReport>
}

interface AssetGroupConfig {
  /** Folder under the data directory; absent = champion images folder. */
  folder?: string
  sources: Array<{ baseUrl: string; files: string[] }>
  transform?: (image: Buffer) => Promise<Buffer>
}

const trimPng = (image: Buffer): Promise<Buffer> => sharp(image).trim({ threshold: 0 }).png().toBuffer()

const ASSET_GROUPS: Record<AssetGroup, AssetGroupConfig> = {
  rankedEmblems: {
    folder: 'ranked-emblem',
    transform: trimPng,
    sources: [
      {
        baseUrl: `${CD_PLUGINS}/rcp-fe-lol-static-assets/global/default/images/ranked-emblem`,
        files: [
          'emblem-iron.png',
          'emblem-bronze.png',
          'emblem-silver.png',
          'emblem-gold.png',
          'emblem-platinum.png',
          'emblem-emerald.png',
          'emblem-diamond.png',
          'emblem-master.png',
          'emblem-grandmaster.png',
          'emblem-challenger.png',
        ],
      },
    ],
  },
  objectiveIcons: {
    folder: 'scoreboard-objectives',
    sources: [
      {
        baseUrl: `${CD_GAME_ASSETS}/ux/scoreboard`,
        files: [
          '_baronnashor.png',
          '_dragon.png',
          '_elderdrake.png',
          '_riftherald.png',
          '_mountaindrake.png',
          '_oceandrake.png',
          '_clouddrake.png',
          '_infernaldrake.png',
          '_hextechdrake.png',
          '_chemtechdrake.png',
        ],
      },
      {
        baseUrl: `${CD_GAME_ASSETS}/ux/minimap/icons`,
        files: [
          'tower.png',
          'inhibitor.png',
          'kindred_minimap_icon.png',
          'kindred_minimap_icon_enemy.png',
          'grub.png',
        ],
      },
    ],
  },
  pingIcons: {
    folder: 'minimap-pings',
    sources: [
      {
        baseUrl: `${CD_GAME_ASSETS}/ux/minimap/pings`,
        files: [
          'all_in.png',
          'area_is_warded_small_red_new.png',
          'assist.png',
          'bait.png',
          'caution.png',
          'cleared.png',
          'dive.png',
          'enemychampsighted.png',
          'focus.png',
          'get_back_small.png',
          'group.png',
          'hold.png',
          'kite_back.png',
          'mia_new.png',
          'need_ward.png',
          'on_my_way_new.png',
          'ping.png',
          'push.png',
          'reset.png',
          'retreat.png',
          'target.png',
        ],
      },
    ],
  },
  mapPlanner: {
    folder: 'map-planner',
    sources: [
      {
        baseUrl: `${CD_PLUGINS}/rcp-fe-lol-match-history/global/default`,
        files: [
          'map11.png',
          'inhibitor-200.png',
          'inhibitor-100.png',
          'herald-200.png',
          'herald-100.png',
          'dead_blue.png',
          'dead_red.png',
          'baron-200.png',
          'baron-100.png',
          'nexus_building_blue.png',
          'nexus_building_red.png',
          'tower-100.png',
          'tower-200.png',
        ],
      },
    ],
  },
  kaynHud: {
    sources: [
      {
        baseUrl: `${CD_GAME_ASSETS}/characters/kayn/hud`,
        files: ['kayn_slay_square.png', 'kayn_ass_square.png'],
      },
    ],
  },
}

const FRONTEND_PUBLIC = join(process.cwd(), '..', 'frontend', 'public')

/**
 * Sync Community Dragon static assets (emblems, scoreboard icons, pings, map planner, Kayn HUD).
 * Champion spell data for theorycraft is fetched by TheorycraftDataBuilderService.
 */
export class CommunityDragonService {
  constructor(
    private readonly dataDir = join(FRONTEND_PUBLIC, 'data', 'community-dragon'),
    private readonly championDir = join(FRONTEND_PUBLIC, 'images', 'game', 'latest', 'champion')
  ) {}

  /** All groups in parallel. A failed file is only reported; a missing target folder is an error. */
  async syncAll(): Promise<Result<FullSyncReport, AppError>> {
    const names = Object.keys(ASSET_GROUPS) as AssetGroup[]
    const results = await Promise.all(names.map(name => this.syncGroup(name)))
    const failure = results.find(result => result.isErr())
    if (failure) return Result.err(failure.unwrapErr())

    const reports = results.map(result => result.unwrap())
    return Result.ok({
      synced: reports.reduce((sum, report) => sum + report.synced, 0),
      failed: reports.reduce((sum, report) => sum + report.failed, 0),
      errors: reports.flatMap(report => report.errors),
      groups: Object.fromEntries(names.map((name, i) => [name, reports[i]])) as FullSyncReport['groups'],
    })
  }

  async syncGroup(name: AssetGroup): Promise<Result<AssetSyncReport, AppError>> {
    const { folder, sources, transform } = ASSET_GROUPS[name]
    const targetDir = folder ? join(this.dataDir, folder) : this.championDir
    const dirResult = await FileManager.ensureDir(targetDir)
    if (dirResult.isErr()) return Result.err(dirResult.unwrapErr())

    const report: AssetSyncReport = { synced: 0, failed: 0, errors: [] }
    for (const { baseUrl, files } of sources) {
      for (const file of files) {
        try {
          const image = await this.download(`${baseUrl}/${file}`)
          await fs.writeFile(join(targetDir, file), transform ? await transform(image) : image)
          report.synced++
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error)
          report.failed++
          report.errors.push({ file, error: message })
          console.error(`[CommunityDragon] Failed to sync ${name} ${file}: ${message}`)
        }
      }
    }
    return Result.ok(report)
  }

  private async download(url: string): Promise<Buffer> {
    const image = await fetchBuffer(url, { timeoutMs: 30_000, headers: { 'User-Agent': 'Lelanation/1.0' } })
    if (image.byteLength === 0) throw new Error('No data returned')
    return image
  }
}
