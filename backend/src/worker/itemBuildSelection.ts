import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { isBootsItemId } from '../parsers/bootItemClassification.js'

export type ItemMeta = {
  id: string
  name: string
  tags?: string[]
  from?: string[]
  into?: string[]
  isMasterwork?: boolean
}

let itemMetaCache: Map<number, ItemMeta> | null = null
let itemMetaLoadPromise: Promise<Map<number, ItemMeta>> | null = null

export async function loadItemMeta(): Promise<Map<number, ItemMeta>> {
  if (itemMetaCache) return itemMetaCache
  if (itemMetaLoadPromise) return itemMetaLoadPromise
  itemMetaLoadPromise = (async () => {
    const versionPath = join(process.cwd(), 'data', 'game', 'version.json')
    let currentVersion = ''
    try {
      const raw = JSON.parse(await readFile(versionPath, 'utf-8')) as { currentVersion?: string }
      currentVersion = String(raw.currentVersion ?? '')
    } catch {
      itemMetaCache = new Map()
      return itemMetaCache
    }
    if (!currentVersion) {
      itemMetaCache = new Map()
      return itemMetaCache
    }
    const candidatePaths = [
      join(process.cwd(), 'data', 'game', currentVersion, 'fr_FR', 'item.json'),
      join(process.cwd(), '..', 'frontend', 'public', 'data', 'game', currentVersion, 'fr_FR', 'item.json'),
      join(process.cwd(), 'data', 'game', currentVersion, 'en_US', 'item.json'),
      join(process.cwd(), '..', 'frontend', 'public', 'data', 'game', currentVersion, 'en_US', 'item.json'),
    ]
    for (const path of candidatePaths) {
      try {
        const raw = JSON.parse(await readFile(path, 'utf-8')) as { data?: Record<string, Omit<ItemMeta, 'id'>> }
        const data = raw.data ?? {}
        const map = new Map<number, ItemMeta>()
        for (const [id, item] of Object.entries(data)) {
          const numId = Number(id)
          if (!Number.isFinite(numId)) continue
          map.set(numId, { id, ...item })
        }
        itemMetaCache = map
        return map
      } catch {
        // try next path
      }
    }
    itemMetaCache = new Map()
    return itemMetaCache
  })()
  return itemMetaLoadPromise
}

function isBoots(item: ItemMeta | undefined, itemId: number): boolean {
  if (isBootsItemId(itemId)) return true
  if (item?.tags?.includes('Boots')) return true
  if (item?.from?.some((parentId) => isBootsItemId(Number(parentId)))) return true
  return false
}

/** Bottes (tags / arbre d’objets) — pour stats overview hors agrégat solo général. */
export function isBootsItem(item: ItemMeta | undefined, itemId: number): boolean {
  return isBoots(item, itemId)
}
