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
