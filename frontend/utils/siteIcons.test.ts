import { readFileSync, existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const pub = resolve(__dirname, '../public')

describe('site icons', () => {
  it('chaque icône du manifest existe dans public/', () => {
    const manifest = JSON.parse(readFileSync(resolve(pub, 'manifest.json'), 'utf8'))
    expect(manifest.icons.length).toBeGreaterThan(0)
    for (const icon of manifest.icons) {
      expect(existsSync(resolve(pub, icon.src.replace(/^\//, '')))).toBe(true)
    }
  })

  it('favicon.ico est un vrai ICO (pas un JPEG renommé)', () => {
    const head = readFileSync(resolve(pub, 'favicon.ico')).subarray(0, 4)
    expect([...head]).toEqual([0, 0, 1, 0])
  })

  it('les liens icon du head pointent vers des fichiers présents', () => {
    const config = readFileSync(resolve(__dirname, '../nuxt.config.ts'), 'utf8')
    const hrefs = [
      ...config.matchAll(/rel: '(?:icon|apple-touch-icon|manifest)'[^}]*href: '([^']+)'/g),
    ].map(m => m[1] ?? '')
    expect(hrefs).toContain('/favicon.svg')
    for (const href of hrefs) expect(existsSync(resolve(pub, href.slice(1)))).toBe(true)
  })
})
