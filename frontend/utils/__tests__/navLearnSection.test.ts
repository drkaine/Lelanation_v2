import { describe, expect, it } from 'vitest'
import { learnSectionActiveId } from '../navLearnSection'

describe('learnSectionActiveId', () => {
  it('reconnaît items, vidéos, guides et theorycraft, avec ou sans préfixe de langue', () => {
    expect(learnSectionActiveId('/items')).toBe('items')
    expect(learnSectionActiveId('/en/items/')).toBe('items')
    expect(learnSectionActiveId('/videos')).toBe('videos')
    expect(learnSectionActiveId('/en/videos/some-channel')).toBe('videos')
    expect(learnSectionActiveId('/guides/champion')).toBe('guides')
    expect(learnSectionActiveId('/en/guides/champion/ahri')).toBe('guides')
    expect(learnSectionActiveId('/theorycraft')).toBe('theorycraft')
    expect(learnSectionActiveId('/en/theorycraft')).toBe('theorycraft')
    expect(learnSectionActiveId('/draft')).toBe('draft')
    expect(learnSectionActiveId('/en/draft')).toBe('draft')
    expect(learnSectionActiveId('/statistics/draft')).toBeNull()
  })

  it('ignore les autres pages', () => {
    expect(learnSectionActiveId('/')).toBeNull()
    expect(learnSectionActiveId('/builds/create')).toBeNull()
    expect(learnSectionActiveId('/builds/create/theorycraft')).toBeNull()
    expect(learnSectionActiveId('/statistics/champion')).toBeNull()
    expect(learnSectionActiveId('/itemsets')).toBeNull()
    expect(learnSectionActiveId('/builds/items')).toBeNull()
  })
})
