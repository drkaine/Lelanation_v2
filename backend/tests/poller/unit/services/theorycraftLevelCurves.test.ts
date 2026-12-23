import { describe, expect, it } from 'vitest'
import { theorycraftTooltipTestUtils } from '../../../../src/services/TheorycraftDataBuilderService.js'

const { extractBinDataValues, extractBinCalculations, parseTooltip } = theorycraftTooltipTestUtils

/** Sort de bin réduit à ses DataValues (constantes par rang) et à un calcul nommé « calc ». */
function binSpell(values: Record<string, number | null>, part: Record<string, unknown>) {
  return {
    DataValues: Object.entries(values).map(([name, value]) => ({
      name,
      ...(value == null ? {} : { values: Array(7).fill(value) }),
    })),
    mSpellCalculations: { calc: { mFormulaParts: [part], __type: 'GameCalculation' } },
  }
}

function resolveCalc(spell: ReturnType<typeof binSpell>) {
  const [calc] = extractBinCalculations(spell, extractBinDataValues(spell, 5), { maxRank: 5, isPassive: true })
  return calc!
}

const belvethSpell = binSpell(
  { level1: 0.1, initial: 0.05, after6: 0.1, after11: 0.15, additional: null },
  {
    __type: '{4ce08984}',
    '{91d404a5}': 'level1',
    '{bbd778a2}': 'initial',
    '{9823b29a}': [
      { level: 6, '{ae9b464d}': 'additional', '{b0d8b2ac}': 'after6' },
      { level: 11, '{ae9b464d}': 'additional', '{b0d8b2ac}': 'after11' },
    ],
  },
)

describe('courbes par niveau qui nomment des DataValues', () => {
  it('interpole du niveau 1 au niveau 18 (Gnar, vie du Méga Gnar)', () => {
    const calc = resolveCalc(
      binSpell(
        { start: 100, end: 831 },
        { __type: '{ee18a47b}', StartDataValue: 'start', EndDataValue: 'end' },
      ),
    )
    expect(calc.expression).toBe('100 / 272 / 444 / 616 / 788')
  })

  it('ajoute un bonus fixe par niveau (Irelia, passif)', () => {
    const calc = resolveCalc(
      binSpell(
        { base: 10, perLevel: 3 },
        { __type: '{b22609db}', '{91d404a5}': 'base', '{b2cd0eb0}': 'perLevel' },
      ),
    )
    expect(calc.expression).toBe('10 / 22 / 34 / 46 / 58')
  })

  it('change de bonus aux paliers (Bel’Veth, passif)', () => {
    expect(resolveCalc(belvethSpell).expression).toContain('0.1 / 0.3 / 0.7 / 1.25 / 1.85')
  })

  it('sert de coefficient de statistique (Rek’Sai, soin)', () => {
    const calc = resolveCalc(
      binSpell(
        { start: 0.09, end: 0.2 },
        {
          __type: 'StatBySubPartCalculationPart',
          mStat: 12,
          mSubpart: { __type: '{ee18a47b}', StartDataValue: 'start', EndDataValue: 'end' },
        },
      ),
    )
    expect(calc.expression).toContain('9 / 11.59 / 14.18 / 16.76 / 19.35%')
  })

  it('ne double pas le « % » déjà écrit dans le texte (Bel’Veth)', () => {
    const { descriptionText } = parseTooltip(
      '{{ calc }}% Attack Speed',
      { id: 'BelvethPassive', maxrank: 5 } as never,
      { maxLevel: 5 } as never,
      belvethSpell,
      undefined,
      { isPassive: true },
    )
    expect(descriptionText).toContain('1.85% Attack Speed')
    expect(descriptionText).not.toMatch(/%\s*%/)
  })
})

/** Niveaux lus : 1 / 5 / 9 / 13 / 17. */
describe('paliers de bonus par niveau', () => {
  const curve = (part: Record<string, unknown>) =>
    resolveCalc(binSpell({}, { __type: 'ByCharLevelBreakpointsCalculationPart', ...part })).expression

  it.each([
    [
      'un palier sans bonus arrête la progression (Tahm Kench)',
      { mLevel1Value: 5, mInitialBonusPerLevel: 5, mBreakpoints: [{ mLevel: 12 }] },
      '5 / 25 / 45 / 55 / 55',
    ],
    [
      'un bonus ponctuel ne compte qu’une fois (Senna)',
      { mLevel1Value: 1, mBreakpoints: [{ mLevel: 4, mAdditionalBonusAtThisLevel: 3 }] },
      '1 / 4 / 4 / 4 / 4',
    ],
    [
      'bonus ponctuel et bonus par niveau s’ajoutent au même palier (Xin Zhao)',
      {
        mLevel1Value: 50,
        mInitialBonusPerLevel: 3,
        mBreakpoints: [{ mLevel: 16, mBonusPerLevelAtAndAfter: 4, mAdditionalBonusAtThisLevel: 10 }],
      },
      '50 / 62 / 74 / 86 / 110',
    ],
    [
      'un palier sans niveau vaut dès le niveau 1 (Yone)',
      {
        mLevel1Value: 30,
        mBreakpoints: [
          { mBonusPerLevelAtAndAfter: 10 },
          { mLevel: 9, mBonusPerLevelAtAndAfter: 20 },
          { mLevel: 14, mBonusPerLevelAtAndAfter: 40 },
        ],
      },
      '30 / 70 / 120 / 200 / 360',
    ],
  ])('%s', (_name, part, expected) => {
    expect(curve(part)).toBe(expected)
  })
})

describe('statistique visée par un ratio', () => {
  const ratioStats = (part: Record<string, unknown>) =>
    (
      resolveCalc(
        binSpell({}, { __type: 'StatByCoefficientCalculationPart', mCoefficient: 0.5, ...part }),
      )?.ratios ?? []
    ).map((ratio) => ratio.stat)

  it.each([
    [1, 'armor', 'bonusArmor'],
    [2, 'totalAD', 'bonusAD'],
    [4, 'attackSpeed', 'bonusAttackSpeed'],
    [6, 'magicResist', 'bonusMagicResist'],
    [7, 'moveSpeed', 'bonusMoveSpeed'],
    [12, 'totalHP', 'bonusHP'],
    [29, 'lethality', 'lethality'],
  ])('stat %i : totale sans formule, bonus avec la formule 2', (mStat, total, bonus) => {
    expect(ratioStats({ mStat })).toEqual([total])
    expect(ratioStats({ mStat, mStatFormula: 2 })).toEqual([bonus])
  })

  it('n’invente pas de ratio pour une stat non identifiée', () => {
    expect(ratioStats({ mStat: 99 })).toEqual([])
  })
})
