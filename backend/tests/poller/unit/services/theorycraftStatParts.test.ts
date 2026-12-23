import { describe, expect, it } from 'vitest'
import { theorycraftTooltipTestUtils } from '../../../../src/services/TheorycraftDataBuilderService.js'

const { extractBinDataValues, extractBinCalculations } = theorycraftTooltipTestUtils

type Part = Record<string, unknown>

const ON_TARGET = { '{a8cb9c14}': true }
const statPart = (mStat: number, mCoefficient: number, extra: Part = {}): Part => ({
  __type: 'StatByCoefficientCalculationPart',
  mStat,
  mCoefficient,
  ...extra,
})
const dataPart = (mDataValue: string): Part => ({ __type: 'NamedDataValueCalculationPart', mDataValue })
const numberPart = (mNumber: number): Part => ({ __type: 'NumberCalculationPart', mNumber })
const levelCurve = (mLevel1Value: number): Part => ({ __type: 'ByCharLevelBreakpointsCalculationPart', mLevel1Value })
const product = (mPart1: Part, mPart2: Part): Part => ({
  __type: 'ProductOfSubPartsCalculationPart',
  mPart1,
  mPart2,
})
const formula = (...mFormulaParts: Part[]): Part => ({ __type: 'GameCalculation', mFormulaParts })
const modified = (mModifiedGameCalculation: string, mMultiplier: Part): Part => ({
  __type: 'GameCalculationModified',
  mModifiedGameCalculation,
  mMultiplier,
})

/** Calculs d'un sort de bin dont les DataValues sont constantes par rang, indexés par clé. */
function calculate(values: Record<string, number>, mSpellCalculations: Record<string, Part>, championBin?: Part) {
  const spell = {
    DataValues: Object.entries(values).map(([name, value]) => ({ name, values: Array(7).fill(value) })),
    mSpellCalculations,
  }
  const calculations = extractBinCalculations(spell, extractBinDataValues(spell, 5), { maxRank: 5, championBin })
  return Object.fromEntries(calculations.map((calc) => [calc.key, calc]))
}

const five = (value: number) => Array(5).fill(value)

describe('stats de vie des bins', () => {
  it('réduit PV max × fraction de PV actuels en PV actuels (coût de Zac)', () => {
    const { cost } = calculate({ HPCost: 0.08 }, { cost: formula(product(dataPart('HPCost'), product(statPart(12, 1), statPart(14, 1)))) })
    expect(cost).toMatchObject({
      expression: '(+ 8% current Health)',
      baseValues: [],
      ratios: [{ stat: 'currentHP', coefficient: [0.08] }],
    })
  })

  it('réduit PV max × fraction de PV manquants en PV manquants (bouclier d\'Olaf)', () => {
    const { shield } = calculate(
      { BaseShield: 40, ShieldPercMissingHP: 0.175 },
      {
        shield: formula(dataPart('BaseShield'), {
          __type: 'StatBySubPartCalculationPart',
          mStat: 16,
          mSubpart: { __type: 'StatByNamedDataValueCalculationPart', mStat: 12, mDataValue: 'ShieldPercMissingHP' },
        }),
      },
    )
    expect(shield).toMatchObject({
      expression: '40 (+ 17.5% missing Health)',
      ratios: [{ stat: 'missingHP', coefficient: [0.175] }],
    })
  })

  it('n\'invente pas de ratio pour une fraction de PV seule', () => {
    const { calc } = calculate({}, { calc: formula(statPart(16, 0.5)) })
    expect(calc!.ratios).toEqual([])
  })

  it('lit le vol de vie (omnivampirisme d\'Ambessa)', () => {
    const { vamp } = calculate({}, { vamp: formula(statPart(18, 0.5)) })
    expect(vamp!.ratios).toMatchObject([{ stat: 'lifeSteal', coefficient: [0.5] }])
  })
})

describe('stats lues sur la cible', () => {
  it('distingue les PV max de la cible de ceux du champion (passif de Zed)', () => {
    const { own, target } = calculate(
      {},
      { own: formula(statPart(12, 0.02)), target: formula(statPart(12, 0.02, ON_TARGET)) },
    )
    expect(own!.ratios).toMatchObject([{ stat: 'totalHP' }])
    expect(target).toMatchObject({
      expression: '(+ 2% target max Health)',
      ratios: [{ stat: 'targetMaxHP', coefficient: [0.02] }],
    })
  })

  it('n\'attribue pas au champion une autre stat de la cible', () => {
    const { calc } = calculate({}, { calc: formula(statPart(1, 0.5, ON_TARGET)) })
    expect(calc!.ratios).toEqual([])
  })

  it('transforme un multiplicateur de stat en ratio (Kindred W, Ekko W)', () => {
    const { wolf, ekko } = calculate(
      { Percent: 0.015 },
      {
        PercentDamage: { ...formula(dataPart('Percent')), mDisplayAsPercent: true },
        wolf: modified('PercentDamage', {
          __type: 'StatBySubPartCalculationPart',
          mStat: 13,
          mSubpart: numberPart(1),
          ...ON_TARGET,
        }),
        ekko: modified('PercentDamage', statPart(15, 1, ON_TARGET)),
      },
    )
    expect(wolf).toMatchObject({
      expression: '(+ 1.5% target current Health)',
      baseValues: [],
      displayAsPercent: false,
      ratios: [{ stat: 'targetCurrentHP', coefficient: [0.015] }],
    })
    expect(ekko!.ratios).toMatchObject([{ stat: 'targetMissingHP', coefficient: [0.015] }])
  })
})

describe('multiplicateurs', () => {
  const damage = formula(dataPart('Base'), statPart(0, 0.4))

  it('multiplie la base et les ratios du calcul modifié (rebonds de Zac R)', () => {
    const { bounce } = calculate({ Base: 100 }, { damage, bounce: modified('damage', numberPart(0.5)) })
    expect(bounce).toMatchObject({
      expression: '50 (+ 20% AP)',
      baseValues: five(50),
      ratios: [{ stat: 'AP', coefficient: [0.2] }],
    })
  })

  it('garde les ratios d\'un calcul qui porte son propre multiplicateur (Zac Q)', () => {
    const { total } = calculate({ Base: 40 }, { total: { ...damage, mMultiplier: numberPart(2) } })
    expect(total).toMatchObject({ expression: '80 (+ 80% AP)', ratios: [{ stat: 'AP', coefficient: [0.8] }] })
  })

  it('résout un calcul modifié déclaré avant sa référence', () => {
    const { a } = calculate({ Base: 100 }, { a: modified('b', numberPart(2)), b: modified('damage', numberPart(2)), damage })
    expect(a!.baseValues).toEqual(five(400))
  })
})

describe('calculs chaînés', () => {
  const frenzy = {
    'Characters/Elise/Spells/EliseSpiderEInitial': {
      mSpell: { DataValues: [{ name: 'PBonusIncrease', values: [0.25, 0.4, 0.55, 0.7, 0.85, 1, 1.15] }] },
    },
  }
  const calculations = {
    PassiveTotalDamage: formula(dataPart('Bonus'), statPart(0, 0.15)),
    boosted: modified('PassiveTotalDamage', {
      __type: 'SumOfSubPartsCalculationPart',
      mSubparts: [
        { __type: '{9e9e2e5c}', SourceObject: 'Characters/Elise/Spells/EliseSpiderEInitial', DataValue: 'PBonusIncrease' },
        numberPart(1),
      ],
    }),
    inner: { __type: 'GameCalculationConditional', mDefaultGameCalculation: 'PassiveTotalDamage', mConditionalGameCalculation: 'boosted' },
    outer: { __type: 'GameCalculationConditional', mConditionalGameCalculation: 'inner' },
  }

  it('lit la valeur d\'un autre sort à son rang 1 et suit les conditions en chaîne (Elise R)', () => {
    const { outer, boosted } = calculate({ Bonus: 10 }, calculations, frenzy)
    expect(boosted).toMatchObject({ baseValues: five(14), ratios: [{ stat: 'AP', coefficient: [0.21] }] })
    expect(outer).toMatchObject({ expression: '10 (+ 15% AP)', baseValues: five(10) })
  })

  it('affiche la valeur sans le buff, l\'autre seulement sans valeur par défaut (Shen, Jax)', () => {
    const conditional = (mDefaultGameCalculation: string | undefined, mConditionalGameCalculation: string): Part => ({
      __type: 'GameCalculationConditional',
      mDefaultGameCalculation,
      mConditionalGameCalculation,
    })
    const { shield, buffed } = calculate(
      {},
      {
        normal: formula(numberPart(47)),
        quest: modified('normal', numberPart(1.3)),
        shield: conditional('normal', 'quest'),
        buffed: conditional(undefined, 'quest'),
      }
    )
    expect(shield!.baseValues).toEqual(five(47))
    expect(buffed!.baseValues).toEqual(five(61.1))
  })

  it('un pourcentage × stat donne un ratio en fraction (Swain passif)', () => {
    const { heal } = calculate(
      {},
      {
        percent: { ...formula(levelCurve(0.06)), mDisplayAsPercent: true },
        heal: modified('percent', statPart(12, 1)),
      }
    )
    expect(heal).toMatchObject({ expression: '(+ 6% max Health)', baseValues: [], displayAsPercent: false })
    expect(heal!.ratios).toMatchObject([{ stat: 'totalHP', coefficient: [0.06] }])
  })

  it('garde la précision d\'une courbe citée comme coefficient (Zed passif)', () => {
    const { damage } = calculate(
      {},
      {
        percent: { ...formula(levelCurve(0.075)), mDisplayAsPercent: true, mPrecision: 1 },
        damage: formula({
          __type: 'StatBySubPartCalculationPart',
          mStat: 12,
          ...ON_TARGET,
          mSubpart: { __type: '{f3cbe7b2}', mSpellCalculationKey: 'percent' },
        }),
      }
    )
    expect(damage!.expression).toBe('(+ 7.5% target max Health)')
  })

  it('développe base et ratios par un multiplicateur à plusieurs termes (Lucian R, Akshan E)', () => {
    const { total } = calculate(
      { Damage: 15 },
      {
        shots: formula(numberPart(22), statPart(0, 2)),
        total: modified('shots', {
          __type: 'SumOfSubPartsCalculationPart',
          mSubparts: [dataPart('Damage'), statPart(2, 0.25)],
        }),
      }
    )
    expect(total!.baseValues).toEqual(five(330))
    expect(total!.ratios).toMatchObject([
      { stat: 'AP', coefficient: [30] },
      { stat: 'totalAD', coefficient: [5.5] },
      { stat: 'AP', per: 'totalAD', coefficient: [0.5] },
    ])
  })

  it('garde le facteur d\'un produit sur ses ratios, sans compter la stat dans la base (Kai\'Sa Q, Maître Yi Q)', () => {
    const hit = { __type: 'SumOfSubPartsCalculationPart', mSubparts: [dataPart('Base'), statPart(2, 0.5)] }
    const { sum, reduced } = calculate({ Base: 40 }, { sum: formula(hit), reduced: formula(hit, product(hit, numberPart(1.25))) })
    expect(sum).toMatchObject({ expression: '40 (+ 50% AD)', baseValues: five(40) })
    expect(reduced!.baseValues).toEqual(five(90))
    expect(reduced!.ratios.map((ratio) => ratio.coefficient[0])).toEqual([0.5, 0.625])
  })

  it('un calcul multiplié garde la chance de critique, pas les dégâts critiques (Lucian R, nombre de tirs)', () => {
    const critBonus = { __type: 'SumOfSubPartsCalculationPart', mSubparts: [statPart(9, 1), numberPart(-1)] }
    const shots = { __type: 'SumOfSubPartsCalculationPart', mSubparts: [numberPart(1), product(statPart(8, 1), critBonus)] }
    const { total } = calculate(
      { Shots: 22 },
      { perShot: formula(shots), total: modified('perShot', dataPart('Shots')) }
    )
    expect(total).toMatchObject({ expression: '22 (+ 22 × Crit Chance)', baseValues: five(22) })
  })

  it('additionne les calculs cités par une même formule (Caitlyn passif)', () => {
    const reference = (mSpellCalculationKey: string): Part => ({ __type: '{f3cbe7b2}', mSpellCalculationKey })
    const { total } = calculate(
      { A: 50, B: 60 },
      { a: formula(dataPart('A')), b: formula(dataPart('B')), total: formula(reference('a'), reference('b')) }
    )
    expect(total).toMatchObject({ expression: '110', baseValues: five(110) })
  })

  it('s\'arrête sur une référence circulaire', () => {
    const { a, b } = calculate({}, { a: modified('b', numberPart(2)), b: modified('a', numberPart(2)) })
    expect([a, b]).toEqual([undefined, undefined])
  })
})

describe('stats particulières', () => {
  const bySubPart = (mSubpart: Part, extra: Part = {}): Part => ({ __type: 'StatBySubPartCalculationPart', mSubpart, ...extra })

  it('soustrait la réduction de délai et lit la portée bonus (Jhin E, Urgot W)', () => {
    const { ammo, range } = calculate(
      {},
      { ammo: formula(numberPart(28), statPart(10, 28)), range: formula(statPart(31, 1, { mStatFormula: 2 })) },
    )
    expect(ammo).toMatchObject({
      expression: '28 (- 28 × Cooldown Reduction)',
      ratios: [{ stat: 'cooldownReduction', coefficient: [-28] }],
    })
    expect(range!.expression).toBe('(+ 100% bonus Attack Range)')
  })

  it('compte en AP une stat absente (passif de Tahm Kench)', () => {
    const { calc } = calculate({ APRatio: 0.4 }, { calc: formula(bySubPart(dataPart('APRatio'))) })
    expect(calc!.expression).toBe('(+ 40% AP)')
  })

  it('compte les dégâts critiques bonus à zéro (Kindred E)', () => {
    const { calc, alone } = calculate(
      { Base: 0.05 },
      {
        base: { ...formula(dataPart('Base')), mDisplayAsPercent: true },
        calc: modified('base', {
          __type: 'SumOfSubPartsCalculationPart',
          mSubparts: [numberPart(1.5), statPart(9, 1, { mStatFormula: 2 })],
        }),
        alone: formula(numberPart(10), statPart(9, 1, { mStatFormula: 2 })),
      },
    )
    expect(calc!.expression).toBe('7.5%')
    expect(alone).toMatchObject({ expression: '10', ratios: [] })
  })

  it('garde le pourcentage d\'une base multipliée par une stat (Kindred E)', () => {
    const { bite } = calculate(
      { Base: 0.05 },
      {
        base: { ...formula(dataPart('Base')), mDisplayAsPercent: true },
        bite: modified('base', { __type: 'SumOfSubPartsCalculationPart', mSubparts: [numberPart(1), statPart(8, 0.5)] }),
      },
    )
    expect(bite).toMatchObject({ expression: '5% (+ 2.5% Crit Chance)', displayAsPercent: true })
  })

  it('multiplie une stat par une autre (passif d\'Ashe)', () => {
    const { calc } = calculate({}, { calc: formula(product(statPart(2, 1), statPart(8, 0.75))) })
    expect(calc).toMatchObject({
      expression: '(+ 75% AD × Crit Chance)',
      ratios: [{ stat: 'totalAD', per: 'critChance', coefficient: [0.75] }],
    })
  })

  it('n\'invente rien pour un produit de trois stats', () => {
    const { calc } = calculate({}, { calc: formula(product(statPart(2, 1), product(statPart(8, 1), statPart(4, 1)))) })
    expect(calc!.ratios).toEqual([])
  })

  it('garde le rang à zéro d\'un ratio (Nilah Q)', () => {
    const spell = {
      DataValues: [{ name: 'PerCrit', values: [0, 0, 7, 14, 21, 28, 35] }],
      mSpellCalculations: { calc: formula(product(dataPart('PerCrit'), statPart(8, 1))) },
    }
    const [calc] = extractBinCalculations(spell, extractBinDataValues(spell, 5), { maxRank: 5 })
    expect(calc!.expression).toBe('(+ 0 / 7 / 14 / 21 / 28 × Crit Chance)')
  })

  it('garde la précision d\'un très petit ratio (passif d\'Aurelion Sol)', () => {
    const { calc } = calculate({}, { calc: formula(product(numberPart(0.00031), statPart(12, 1))) })
    expect(calc!.expression).toBe('(+ 0.031% max Health)')
  })
})

describe('plafonds, durées et effets', () => {
  const clamp = (mSubparts: Part[], bounds: Part = {}): Part => ({ __type: 'ClampSubPartsCalculationPart', mSubparts, ...bounds })

  it('additionne les termes d\'un calcul plafonné (Kai\'Sa E, Kalista)', () => {
    const { sum, high, low } = calculate(
      { A: 40, B: 15 },
      {
        sum: formula(clamp([dataPart('A'), dataPart('B')], { mCeiling: 100 })),
        high: formula(clamp([dataPart('A'), dataPart('B')], { mCeiling: 50 })),
        low: formula(clamp([dataPart('A'), numberPart(-60)], { mFloor: 0, mCeiling: 50 })),
      },
    )
    expect(sum!.baseValues[0]).toBe(55)
    expect(high!.baseValues[0]).toBe(50)
    expect(low!.baseValues[0] ?? 0).toBe(0)
  })

  it('compte un bonus de durée comme non commencé (Rell W, Udyr E)', () => {
    const { calc } = calculate({}, { calc: formula(numberPart(20), { __type: 'PercentageOfBuffNameElapsed', buffName: 'x', Coefficient: 5 }) })
    expect(calc!.baseValues[0]).toBe(20)
  })

  it('lit le premier effet à l\'index 1 (Vel\'Koz R)', () => {
    const spell = {
      mSpell: { mEffectAmount: [{ value: five(1) }, { value: [0, 450, 700, 950, 950, 950, 950] }] },
      mSpellCalculations: { calc: formula({ __type: 'EffectValueCalculationPart', mEffectIndex: 2 }) },
    }
    const [calc] = extractBinCalculations(spell, [], { maxRank: 3 })
    expect(calc!.baseValues).toEqual([450, 700, 950])
  })
})
