import { describe, expect, it } from 'vitest'
import { getItemTableGold } from '../formatItemStats'

describe('getItemTableGold : colonne Coût des stats items', () => {
  it('potion sans stats → prix Data Dragon', () => {
    expect(getItemTableGold({ id: '2003', gold: { total: 50, sell: 20 }, stats: {} })).toBe(50)
    expect(getItemTableGold({ id: '2031', gold: { total: 150, sell: 60 } })).toBe(150)
  })

  it('item avec stats → valeur or des stats', () => {
    expect(
      getItemTableGold({
        id: '1036',
        gold: { total: 350, sell: 245 },
        stats: { FlatPhysicalDamageMod: 10 },
      })
    ).toBe(350)
  })

  it('ni stats ni prix → null', () => {
    expect(getItemTableGold({ id: '0', gold: { total: 0, sell: 0 } })).toBeNull()
    expect(getItemTableGold(undefined)).toBeNull()
  })
})
