import { readFileSync, existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

// Nuxt préfixe les composants de components/statistics/ (StatisticsX) : un <ChampionX> sans import ne rend rien.
describe('ChampionStatsPage : composants Champion* importés', () => {
  it('chaque balise <ChampionX> du template a un import ou un composant racine', () => {
    const src = readFileSync(
      resolve(__dirname, '../../../components/statistics/pages/ChampionStatsPage.vue'),
      'utf8'
    )
    const template = src.slice(0, src.indexOf('<script'))
    const tags = [...new Set([...template.matchAll(/<(Champion[A-Za-z]+)/g)].map(m => m[1]))]
    const missing = tags.filter(
      t =>
        !new RegExp(`^(import ${t}\\b|const ${t} = defineAsyncComponent)`, 'm').test(src) &&
        !existsSync(resolve(__dirname, `../../../components/${t}.vue`))
    )
    expect(missing).toEqual([])
  })

  it('graphiques (évolution + durée) dans l’onglet Graphiques, plus dans l’aperçu ni items', () => {
    const src = readFileSync(
      resolve(__dirname, '../../../components/statistics/pages/ChampionStatsPage.vue'),
      'utf8'
    )
    const panel = (id: string): string => {
      const start = src.indexOf(`id="champion-tab-panel-${id}"`)
      if (start < 0) return ''
      const end = src.indexOf('id="champion-tab-panel-', start + 1)
      return src.slice(start, end < 0 ? undefined : end)
    }
    const charts = panel('charts')
    expect(charts).toContain('<ChampionDurationByTierCharts')
    expect(charts).toContain('statisticsPage.ovEvolutionTitle')
    expect(panel('items')).not.toContain('<ChampionDurationByTierCharts')
    const overview = src.slice(
      src.indexOf('<ChampionOverviewCards'),
      src.indexOf('</ChampionOverviewCards>')
    )
    expect(overview).not.toContain('<ChampionDurationByTierCharts')
    expect(overview).not.toContain('ovEvolutionTitle')
    expect(src).toMatch(
      /\{ id: 'charts' as const, label: 'statisticsPage\.championStatsTabCharts' \}/
    )
    const groups = readFileSync(resolve(__dirname, '../championTabGroups.ts'), 'utf8')
    expect(groups).toMatch(/tabs: \['overview', 'charts'\]/)
  })
})

describe('aperçu : parcours d’items à la place des objets les plus achetés', () => {
  it('cartes d’aperçu : plus de liste ovTopItems, un slot items', () => {
    const cards = readFileSync(
      resolve(__dirname, '../../../components/statistics/ChampionOverviewCards.vue'),
      'utf8'
    )
    expect(cards).not.toContain('ovTopItems')
    expect(cards).toContain('<slot name="items"')
  })
  it('page : slot items rempli par le parcours (path-only)', () => {
    const page = readFileSync(
      resolve(__dirname, '../../../components/statistics/pages/ChampionStatsPage.vue'),
      'utf8'
    )
    const overview = page.slice(
      page.indexOf("activeChampionTab === 'overview'"),
      page.indexOf('id="champion-tab-panel-items"')
    )
    expect(overview).toMatch(/<template #items>\s*<ChampionItemSlotsTab[^>]*mode="path"/)
  })
  it('onglet items : grille par ordre d’achat seule (parcours déplacé dans l’aperçu)', () => {
    const page = readFileSync(
      resolve(__dirname, '../../../components/statistics/pages/ChampionStatsPage.vue'),
      'utf8'
    )
    const start = page.indexOf('id="champion-tab-panel-items"')
    const items = page.slice(start, page.indexOf('id="champion-tab-panel-', start + 1))
    expect(items).toMatch(/<ChampionItemSlotsTab[^>]*mode="order"/)
  })
})
