import { describe, it, expect } from 'vitest'
import type { ObjectInstance } from 'shared'
import { F_SET, OINVIS, PDINVI } from '../world/hexFlags.js'
import { NO_FLAGS } from '../world/roomFixtures.testutil.js'
import { CLERIC, FIGHTER, INVINCIBLE, MAGE } from '../combat/constants.js'
import { ARMOR, BODY, FINGER1, HEAD, HELD, LEGS, NECK1, NECK2, WIELD, MAXWEAR } from './taxonomy.js'
import {
  FEMALE,
  HUMAN,
  MALE,
  OCLSEL,
  OEVILO,
  OGOODO,
  OMARRI,
  ONEWEV,
  ONOFEM,
  ONOMAG,
  ONOMAL,
  OSIZE1,
  OSIZE2,
} from './flags.js'
import { wearGate, type WearActor } from './wear.js'
import { makeObjectInstance } from './objectFixtures.testutil.js'
import { isWearAllAcSkip, planWearAll, type WearAllInput } from './equip.js'

/**
 * `planWearAll` — 오라클 `wear_all`(command3.c:287-477)의 건너뛰기 규칙과 슬롯 누적(스펙 §3.1·D19, T-P6·T-P6a·T-P7).
 *
 * 다층 guard 원칙: 기준 후보(모든 규칙 통과)에서 필드 하나만 바꿔 그 규칙만 걸리게 한다. 건너뛰기는 안내가 없으므로
 * 결과에 그 후보가 없음(빈 계획)으로 본다. flags는 항상 `F_SET(NO_FLAGS, …)`로 16자리를 유지한다.
 */

/** NO_FLAGS 위에 비트를 차례로 켠다(16자리 hex 유지). */
function withFlags(...bits: readonly number[]): string {
  return bits.reduce((hex, bit) => F_SET(hex, bit), NO_FLAGS)
}

let seq = 0
/** 기준 후보 — 미착용 BODY 방어구, armor 0(check_ac 0 → 레벨 면제), 무플래그. */
function candidate(overrides: Partial<ObjectInstance> = {}): ObjectInstance {
  seq += 1
  return makeObjectInstance({
    _id: `obj-${seq}`,
    name: `방어구${seq}`,
    type: ARMOR,
    wearflag: BODY,
    shotsmax: 10,
    shotscur: 10,
    ...overrides,
  })
}

/** 착용 중인 방어구 — slot은 호출부가 정한다. */
function worn(wearflag: number, slot: number): ObjectInstance {
  return candidate({ wearflag, equipped: true, slot })
}

/** 기준 액터 — FIGHTER·레벨 1·남성·인간·성향 0·미혼. */
function baseActor(overrides: Partial<WearActor> = {}): WearActor {
  return {
    class: FIGHTER,
    level: 1,
    gender: MALE,
    alignment: 0,
    race: HUMAN,
    married: false,
    ...overrides,
  }
}

function input(inventory: readonly ObjectInstance[], overrides: Partial<WearAllInput> = {}) {
  return { inventory, observerFlags: NO_FLAGS, actor: baseActor(), ...overrides }
}

function equipped(doc: ObjectInstance, slot: number): ObjectInstance {
  return { ...doc, equipped: true, slot }
}

describe('planWearAll — 기준 후보', () => {
  it('규칙을 모두 통과한 미착용 후보를 equipped:true·slot을 단 새 문서로 돌려준다', () => {
    const item = candidate()

    expect(planWearAll(input([item]))).toEqual([equipped(item, BODY - 1)])
  })

  it('착용품은 다시 고르지 않고 입은 순서는 소지품 순서다', () => {
    const helmet = candidate({ wearflag: HEAD })
    const wornLegs = worn(LEGS, LEGS - 1)
    const body = candidate()

    expect(planWearAll(input([helmet, wornLegs, body]))).toEqual([
      equipped(helmet, HEAD - 1),
      equipped(body, BODY - 1),
    ])
  })

  it('입력 소지품을 변형하지 않는다', () => {
    const item = candidate()
    const inventory = Object.freeze([Object.freeze(item)])

    planWearAll(input(inventory))

    expect(item.equipped).toBe(false)
    expect(item.slot).toBeNull()
  })

  it('소지품이 비면 빈 계획이다', () => {
    expect(planWearAll(input([]))).toEqual([])
  })
})

describe('planWearAll — 건너뛰기 규칙(안내 없이 남긴다)', () => {
  it.each<[string, Partial<ObjectInstance>, Partial<WearActor>]>([
    ['wearflag 0', { wearflag: 0 }, {}],
    ['wearflag HELD', { wearflag: HELD }, {}],
    ['wearflag WIELD', { wearflag: WIELD }, {}],
    ['범위 밖 wearflag −1', { wearflag: -1 }, {}],
    ['범위 밖 wearflag 21', { wearflag: MAXWEAR + 1 }, {}],
    ['범위 밖 wearflag 1000', { wearflag: 1000 }, {}],
    ['ARMOR+ONOMAG+MAGE', { flags: withFlags(ONOMAG) }, { class: MAGE }],
    ['ARMOR+ONOMAG+CLERIC', { flags: withFlags(ONOMAG) }, { class: CLERIC }],
    ['ARMOR+ONOFEM+비남성', { flags: withFlags(ONOFEM) }, { gender: FEMALE }],
    ['ARMOR+ONOMAL+남성', { flags: withFlags(ONOMAL) }, { gender: MALE }],
    ['ARMOR+OMARRI+미혼', { flags: withFlags(OMARRI) }, { married: false }],
    ['shotsmax > 1001(소각 없이)', { shotsmax: 1002 }, {}],
    ['shotscur > 1001(소각 없이)', { shotscur: 1002, shotsmax: 1002 }, {}],
    ['레벨 부족(HEAD armor 10 → check_ac 50)', { wearflag: HEAD, armor: 10 }, { level: 49 }],
    ['shotscur < 1', { shotscur: 0 }, {}],
    ['OCLSEL 직업 비트 없음', { flags: withFlags(OCLSEL) }, {}],
    ['OGOODO+성향 < −50(튕김 없이)', { flags: withFlags(OGOODO) }, { alignment: -51 }],
    ['OEVILO+성향 > 50(튕김 없이)', { flags: withFlags(OEVILO) }, { alignment: 51 }],
    ['OSIZE 대형+인간', { flags: withFlags(OSIZE1, OSIZE2) }, {}],
    [
      'OSIZE 대형+인간 INVINCIBLE(class 예외 없음)',
      { flags: withFlags(OSIZE1, OSIZE2) },
      { class: INVINCIBLE },
    ],
  ])('%s → 건너뛴다', (_label, item, actor) => {
    const result = planWearAll(input([candidate(item)], { actor: baseActor(actor) }))

    expect(result).toEqual([])
  })

  it('PDINVI 없는 관찰자에게 OINVIS 후보는 건너뛰고 PDINVI면 입는다', () => {
    const item = candidate({ flags: withFlags(OINVIS) })

    expect(planWearAll(input([item]))).toEqual([])
    expect(planWearAll(input([item], { observerFlags: withFlags(PDINVI) }))).toEqual([
      equipped(item, BODY - 1),
    ])
  })

  it('shots 초과도 questnum이 있으면 건너뛰지 않는다', () => {
    const item = candidate({ shotsmax: 1002, questnum: 1 })

    expect(planWearAll(input([item]))).toEqual([equipped(item, BODY - 1)])
  })

  it('questnum이 있으면 AC 건너뜀과 레벨 게이트가 모두 면제된다', () => {
    const item = candidate({ armor: 76, questnum: 1 })

    expect(planWearAll(input([item]))).toEqual([equipped(item, BODY - 1)])
  })

  it('INVINCIBLE 이상 직업은 레벨 게이트가 면제된다', () => {
    const item = candidate({ wearflag: HEAD, armor: 10 })

    expect(
      planWearAll(input([item], { actor: baseActor({ class: INVINCIBLE, level: 1 }) })),
    ).toEqual([equipped(item, HEAD - 1)])
  })

  it('check_ac가 30 미만이면 0으로 보아 레벨 게이트를 통과한다', () => {
    const item = candidate({ wearflag: HEAD, armor: 5 })

    expect(planWearAll(input([item], { actor: baseActor({ level: 1 }) }))).toEqual([
      equipped(item, HEAD - 1),
    ])
  })

  it('레벨이 check_ac 이상이면 입는다(레벨 경계)', () => {
    const item = candidate({ wearflag: HEAD, armor: 10 })

    expect(planWearAll(input([item], { actor: baseActor({ level: 50 }) }))).toEqual([
      equipped(item, HEAD - 1),
    ])
  })

  it('목 두 칸이 이미 차 있으면 목걸이를 건너뛴다', () => {
    const inventory = [
      worn(NECK1, NECK1 - 1),
      worn(NECK2, NECK2 - 1),
      candidate({ wearflag: NECK1 }),
    ]

    expect(planWearAll(input(inventory))).toEqual([])
  })

  it('손가락 여덟 칸이 이미 차 있으면 반지를 건너뛴다', () => {
    const rings = Array.from({ length: 8 }, (_, i) => worn(FINGER1 + i, FINGER1 - 1 + i))

    expect(planWearAll(input([...rings, candidate({ wearflag: FINGER1 })]))).toEqual([])
  })

  it('같은 슬롯이 이미 차 있으면 건너뛴다', () => {
    expect(planWearAll(input([worn(BODY, BODY - 1), candidate()]))).toEqual([])
  })
})

describe('planWearAll — 슬롯 누적', () => {
  it('목걸이 셋이면 둘만 입고(slot 3·4) 셋째는 건너뛴다', () => {
    const necks = [1, 2, 3].map(() => candidate({ wearflag: NECK1 }))

    expect(planWearAll(input(necks))).toEqual([
      equipped(necks[0] as ObjectInstance, NECK1 - 1),
      equipped(necks[1] as ObjectInstance, NECK2 - 1),
    ])
  })

  it('반지 아홉이면 여덟만 입고(slot 8~15) 아홉째는 건너뛴다', () => {
    const rings = Array.from({ length: 9 }, () => candidate({ wearflag: FINGER1 }))

    const result = planWearAll(input(rings))

    expect(result.map((doc) => doc.slot)).toEqual([8, 9, 10, 11, 12, 13, 14, 15])
    expect(result.map((doc) => doc._id)).toEqual(rings.slice(0, 8).map((doc) => doc._id))
  })

  it('같은 BODY 둘이면 첫째만 입는다', () => {
    const [first, second] = [candidate(), candidate()]

    expect(planWearAll(input([first, second]))).toEqual([equipped(first, BODY - 1)])
  })

  it('wearflag 5·11은 단일 착용과 같은 slot 4·10에 입는다', () => {
    const neck2 = candidate({ wearflag: 5 })
    const finger3 = candidate({ wearflag: 11 })

    expect(planWearAll(input([neck2, finger3]))).toEqual([
      equipped(neck2, 4),
      equipped(finger3, 10),
    ])
  })
})

describe('planWearAll — AC 경계(단일과 모두의 처리 차이)', () => {
  const ac150 = () => candidate({ armor: 75, flags: withFlags(ONEWEV) })
  const ac152 = () => candidate({ armor: 76, flags: withFlags(ONEWEV) })

  it('BODY armor 75(check_ac 150)+ONEWEV는 입는다', () => {
    const item = ac150()

    expect(planWearAll(input([item]))).toEqual([equipped(item, BODY - 1)])
  })

  it('BODY armor 76(check_ac 152)은 소각 없이 건너뛴다', () => {
    const item = ac152()

    expect(planWearAll(input([item]))).toEqual([])
  })

  it('같은 후보에서 단일 wearGate는 76을 소각하고 75를 입힌다', () => {
    const gate = (doc: ObjectInstance) =>
      wearGate({
        flags: doc.flags,
        type: doc.type,
        wearflag: doc.wearflag,
        armor: doc.armor,
        shotsmax: doc.shotsmax,
        shotscur: doc.shotscur,
        questnum: doc.questnum,
        instance: doc,
        occupiedSlots: new Set(),
        actor: baseActor(),
      }).kind

    expect(gate(ac152())).toBe('burned')
    expect(gate(ac150())).toBe('equipped')
  })
})

describe('isWearAllAcSkip — 모두 착용 AC 건너뜀 술어(오라클 `> 150`)', () => {
  it.each([
    [150, false],
    [151, true],
    [152, true],
  ])('check_ac %i → %s', (checkAc, expected) => {
    expect(isWearAllAcSkip(checkAc)).toBe(expected)
  })
})
