import { describe, expect, test } from 'vitest'
import type { InfographicData } from '../../../../src/infographic/patchInfographicData.js'
import { formatPct, renderInfographicHtml } from '../../../../src/infographic/patchInfographicHtml.js'

const champ = (id: string, en: string, fr: string) => ({ id, name: { en, fr }, pop: 23.92, wr: 52.5, ban: 10 })

const data: InfographicData = {
  patch: '16.23',
  region: 'ALL',
  matches: 434338,
  blue: 49.8,
  red: 50.2,
  surrender: 31.06,
  otp: 3.02,
  pop: [champ('Ezreal', 'Ezreal', 'Ezreal')],
  wr: [champ('Belveth', "Bel'Veth", "Bel'Veth")],
  ban: [champ('Nunu', 'Nunu & Willump', 'Nunu et Willump')],
  roles: [{ ...champ('Yone', 'Yone', 'Yone'), role: 'TOP' }],
  obj: [
    ['inhibitor', 90.46],
    ['horde', 55.76],
  ],
  dur: [
    { label: '20-25', pct: 17.07 },
    { label: '25-30', pct: 30.47 },
  ],
}

describe('formatPct', () => {
  test('fr: comma decimal, narrow space before %', () => {
    expect(formatPct(50.2, 'fr')).toBe('50,2 %')
    expect(formatPct(75, 'fr')).toBe('75 %')
  })
  test('en: dot decimal, trailing zeros dropped', () => {
    expect(formatPct(52.5, 'en')).toBe('52.5%')
    expect(formatPct(49.1, 'en')).toBe('49.1%')
  })
})

describe('renderInfographicHtml', () => {
  test('fr KPIs: surrender and OTP share, short labels', () => {
    const html = renderInfographicHtml(data, 'fr', { assetBase: '/' })
    expect(html).toContain(`Pourcentage Surrender</small><b class="t">${formatPct(31.06, 'fr')}`)
    expect(html).toContain(`Pourcentage d’OTP</small><b class="t">${formatPct(3.02, 'fr')}`)
    expect(html).toContain('Meilleur WR')
    expect(html).toContain(' PR')
    expect(html).toContain('Winrate par côtés et durée')
    expect(html).not.toContain('Gagne après')
  })

  test('en KPIs and labels', () => {
    const html = renderInfographicHtml(data, 'en', { assetBase: '/' })
    expect(html).toContain('Surrender rate</small><b class="t">31.06%')
    expect(html).toContain('OTP rate</small><b class="t">3.02%')
    expect(html).toContain('Highest WR')
    expect(html).toContain('Winrate by side & length')
  })

  test('role kings: Supp label, no rank number', () => {
    const html = renderInfographicHtml({ ...data, roles: [{ ...data.roles[0], role: 'SUPPORT' }] }, 'fr', { assetBase: '/' })
    expect(html).toContain('Supp ·')
    expect(html).not.toContain('Support')
    // un numéro par ligne de pop / wr / ban, aucun pour les rôles
    expect(html.match(/class="n"/g)?.length).toBe(3)
  })

  test('french labels, number format and region', () => {
    const html = renderInfographicHtml(data, 'fr', { assetBase: '/' })
    expect(html).toContain('<html lang="fr">')
    expect(html).toContain('Bilan du patch')
    expect(html).toContain('434 338')
    expect(html).toContain('Toutes régions')
    expect(html).toContain('Larves')
    expect(html).toContain('Nunu et Willump')
  })

  test('english labels, number format and region', () => {
    const html = renderInfographicHtml({ ...data, region: 'KR' }, 'en', { assetBase: '/' })
    expect(html).toContain('Patch recap')
    expect(html).toContain('434,338')
    expect(html).toContain('Korea')
    expect(html).toContain('Voidgrubs')
  })

  test('champion portraits use the asset base', () => {
    const html = renderInfographicHtml(data, 'en', { assetBase: 'file:///srv/public/' })
    expect(html).toContain('src="file:///srv/public/images/game/latest/champion/Ezreal.png"')
    expect(html).toContain('src="file:///srv/public/favicon.svg"')
  })

  test('names are html-escaped', () => {
    const html = renderInfographicHtml(data, 'en', { assetBase: '/' })
    expect(html).toContain('Nunu &amp; Willump')
    expect(html).toContain('Bel&#39;Veth')
  })

  test('most common length is the biggest bucket', () => {
    const html = renderInfographicHtml(data, 'en', { assetBase: '/' })
    expect(html).toContain('25-30 min')
  })

  test('unknown region code is shown as is', () => {
    expect(renderInfographicHtml({ ...data, region: 'NA1' }, 'en', { assetBase: '/' })).toContain('NA1')
  })
})
