import { describe, expect, it } from 'vitest'
import { formatBuyTime, itemSlotLabel } from './itemSlotColumns'
import { championTabGroupOf, championTabsInGroup } from './championTabGroups'

describe('colonnes items par slot', () => {
  it('temps moyen d’achat en m:ss', () => {
    expect(formatBuyTime(540_000)).toBe('9:00')
    expect(formatBuyTime(605_400)).toBe('10:05')
    expect(formatBuyTime(0)).toBe('—')
  })

  it('libellé : bottes pour le slot 0, sinon Item N', () => {
    expect(itemSlotLabel(0)).toEqual({ key: 'statisticsPage.itemSlotBoots', n: 0 })
    expect(itemSlotLabel(3)).toEqual({ key: 'statisticsPage.itemSlotN', n: 3 })
  })

  it('onglet items en tête du groupe build', () => {
    expect(championTabsInGroup('build')[0]).toBe('items')
    expect(championTabGroupOf('items')).toBe('build')
  })
})
