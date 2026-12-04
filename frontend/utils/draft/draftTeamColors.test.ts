import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const src = readFileSync(resolve(__dirname, '../../pages/draft.vue'), 'utf8')

function rule(selector: string): string {
  const m = src.match(new RegExp(`\\n${selector.replace('.', '\\.')} \\{([^}]*)\\}`))
  return m?.[1] ?? ''
}

describe('draft : couleur des titres d’équipe', () => {
  it('titre alliée = bleu de la barre (pas --color-blue-400, trop foncé)', () => {
    const bar = rule('.draft-bar-ally').match(/background: rgb\((\d+ \d+ \d+)/)?.[1]
    expect(bar).toBeTruthy()
    expect(rule('.draft-ally')).toContain(`color: rgb(${bar})`)
    expect(rule('.draft-ally')).not.toContain('--color-blue-400')
  })
})

describe('draft : équipes, duos et suggestions dans une seule section', () => {
  it('grille = une surface, cellules sans carte séparée ni espace', () => {
    const grid = src.match(/<div\s+class="(draft-board[^"]*)"/)?.[1] ?? ''
    expect(grid).toContain('statistics-panel-surface')
    expect(grid).toContain('gap-0')
    const cells = [...src.matchAll(/'(draft-cell[^']*)'|class="(draft-cell[^"]*)"/g)]
    expect(cells.length).toBe(3)
    for (const c of cells) expect(c[1] ?? c[2]).not.toContain('statistics-panel-surface')
    expect(rule('.draft-cell')).toMatch(/box-shadow/)
  })
})

describe('draft : portraits seuls, pas de nom de champion écrit', () => {
  it('aucun championName() affiché en texte (attributs et filtre seulement)', () => {
    const template = src.slice(0, src.indexOf('<script'))
    expect(template).not.toMatch(/\{\{[^}]*championName\(/)
  })
})

describe('draft : pas de nombre de parties par ligne', () => {
  it('aucun .games affiché dans le template', () => {
    const template = src.slice(0, src.indexOf('<script'))
    expect(template).not.toMatch(/\.games\.toLocaleString\(\)/)
  })
})
