import { describe, it, expect, vi } from 'vitest'
import { SPELL_NO, type ObjectInstance } from 'shared'
import { INVINCIBLE, MAGE } from '../../combat/constants.js'
import { INFO_MESSAGES } from '../../info/messages.js'
import { makeObjectInstance } from '../../items/objectFixtures.testutil.js'
import { ARMOR, BODY, POTION } from '../../items/taxonomy.js'
import { OINVIS } from '../../world/hexFlags.js'
import { flagsHex } from '../../world/roomFixtures.testutil.js'
import { NOW, ruleError, setupInfo } from './infoCommand.testutil.js'

/**
 * info:query 비교(compare) — 원본 `obj_compare`(command12.c:20). 게이트 순서(계획 "다층 guard 테스트"):
 * 라이브·방 해석 → 인자 없음 → 미착용 소지품 해석(P1, 가시성 게이트 포함) → 종류(무기·방어구 밖 거부).
 * 각 거부 테스트는 앞선 게이트를 모두 통과하는 입력을 쓴다.
 */

vi.mock('../../character/flags.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../character/flags.js')>()
  return { ...actual, composeCharacterFlags: vi.fn(actual.composeCharacterFlags) }
})

function sword(overrides: Partial<ObjectInstance> = {}): ObjectInstance {
  return makeObjectInstance({
    _id: 'sword-1',
    name: '장검',
    keys: ['장검', '검'],
    type: 1,
    ndice: 2,
    sdice: 8,
    pdice: 0,
    ...overrides,
  })
}

function bodyArmor(overrides: Partial<ObjectInstance> = {}): ObjectInstance {
  return makeObjectInstance({
    _id: 'armor-1',
    name: '갑옷',
    keys: ['갑옷'],
    type: ARMOR,
    wearflag: BODY,
    armor: 15,
    ...overrides,
  })
}

const DETECT_INVISIBLE = { buffs: { [String(SPELL_NO.SDINVI)]: { until: NOW + 100 } } }

describe('비교 compare — 거부', () => {
  it('인자가 없으면(target "") 원본 문구로 거부하고 id를 반향한다', () => {
    const h = setupInfo({ inventory: [sword()] })

    expect(h.run({ action: 'compare', target: '' })).toEqual([
      ruleError(INFO_MESSAGES.compareNoArg),
    ])
  })

  it('인자가 있지만 소지품에 없으면 갖고 있지 않다고 거부한다', () => {
    const h = setupInfo({ inventory: [] })

    expect(h.run({ action: 'compare', target: '장검' })).toEqual([
      ruleError(INFO_MESSAGES.compareNotCarried),
    ])
  })

  it('같은 이름이 착용품에만 있으면 갖고 있지 않다고 거부한다(P1, 미착용 소지품만 찾는다)', () => {
    const h = setupInfo({ inventory: [sword({ equipped: true, slot: 16 })] })

    expect(h.run({ action: 'compare', target: '장검' })).toEqual([
      ruleError(INFO_MESSAGES.compareNotCarried),
    ])
  })

  it('미착용 OINVIS 아이템은 은둔감지 없는 관찰자에게 갖고 있지 않은 것이다', () => {
    const h = setupInfo({ inventory: [sword({ flags: flagsHex(OINVIS) })] })

    expect(h.run({ action: 'compare', target: '장검' })).toEqual([
      ruleError(INFO_MESSAGES.compareNotCarried),
    ])
  })

  it('미착용 물약(무기·방어구 밖)은 무기나 방어구만 가능하다고 거부한다', () => {
    const potion = makeObjectInstance({
      _id: 'pot-1',
      name: '회복약',
      keys: ['회복약'],
      type: POTION,
    })
    const h = setupInfo({ inventory: [potion] })

    expect(h.run({ action: 'compare', target: '회복약' })).toEqual([
      ruleError(INFO_MESSAGES.compareNotWeaponOrArmor),
    ])
  })
})

describe('비교 compare — 결과', () => {
  it('은둔감지 중인 관찰자는 미착용 OINVIS 아이템을 비교한다(보정 없는 MAGE, 2d8 → 16×3)', () => {
    const h = setupInfo({
      character: { ...DETECT_INVISIBLE, class: MAGE },
      inventory: [sword({ flags: flagsHex(OINVIS) })],
    })

    expect(h.run({ action: 'compare', target: '장검' })).toEqual([
      {
        type: 'info:result',
        action: 'compare',
        item: '장검',
        kind: 'weapon',
        minLevel: 48,
        perClass: null,
      },
    ])
  })

  it('서수 2로 두 번째 같은 이름 BODY 방어구(armor 15)를 지목해 minLevel 30을 싣는다', () => {
    const h = setupInfo({
      inventory: [
        bodyArmor({ _id: 'armor-1', armor: 1 }),
        bodyArmor({ _id: 'armor-2', name: '갑옷', armor: 15 }),
      ],
    })

    expect(h.run({ action: 'compare', target: '갑옷', ordinal: 2 })).toEqual([
      { type: 'info:result', action: 'compare', item: '갑옷', kind: 'armor', minLevel: 30 },
    ])
  })

  it('서수 없이 첫 번째 방어구(armor 1)를 지목하면 누구나 입을 수 있다(minLevel null)', () => {
    const h = setupInfo({
      inventory: [bodyArmor({ _id: 'armor-1', armor: 1 }), bodyArmor({ _id: 'armor-2' })],
    })

    expect(h.run({ action: 'compare', target: '갑옷' })).toEqual([
      { type: 'info:result', action: 'compare', item: '갑옷', kind: 'armor', minLevel: null },
    ])
  })

  it('INVINCIBLE 관찰자가 2d8 무기를 비교하면 직업별 레벨을 싣고 minLevel은 null이다', () => {
    const h = setupInfo({ character: { class: INVINCIBLE }, inventory: [sword()] })

    expect(h.run({ action: 'compare', target: '장검' })).toEqual([
      {
        type: 'info:result',
        action: 'compare',
        item: '장검',
        kind: 'weapon',
        minLevel: null,
        perClass: { fighter: 27, assassinThief: 39, paladinRanger: 42, others: 48 },
      },
    ])
  })
})
