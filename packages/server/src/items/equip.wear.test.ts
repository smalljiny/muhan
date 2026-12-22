import { describe, it, expect } from 'vitest'
import type { ObjectInstance } from 'shared'
import { F_SET, OINVIS, PDINVI } from '../world/hexFlags.js'
import { NO_FLAGS } from '../world/roomFixtures.testutil.js'
import { FIGHTER } from '../combat/constants.js'
import { ARMOR, BODY, HEAD, FINGER3, LEGS } from './taxonomy.js'
import { MALE, HUMAN, OGOODO } from './flags.js'
import { OMARRI } from './flags.js'
import type { WearActor } from './wear.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { toWearActor } from './wearActor.js'
import { makeObjectInstance } from './objectFixtures.testutil.js'
import { resolveWear, WEAR_COMMAND_REJECT_CODES, type WearInput } from './equip.js'

/**
 * `resolveWear` — 미착용 소지품 지목(이름은 OINVIS 게이트, id는 게이트 없음) 뒤 `wearGate`를 부르고, 점유 거부에는
 * 점유 아이템 문서를 붙인다(스펙 §3.3, T-P8). 게이트 행 자체는 `wear.codes.test.ts`가 고정한다.
 */

const ARMOR_ID = '650000000000000000000a01'
const HELMET_ID = '650000000000000000000a02'

/** 기준 방어구 — 모든 게이트를 통과하는 BODY 갑옷(armor 0 → 레벨 면제). */
function armor(overrides: Partial<ObjectInstance> = {}): ObjectInstance {
  return makeObjectInstance({
    _id: ARMOR_ID,
    name: '갑옷',
    keys: ['갑옷'],
    type: ARMOR,
    wearflag: BODY,
    shotsmax: 10,
    shotscur: 10,
    ...overrides,
  })
}

function actor(): WearActor {
  return { class: FIGHTER, level: 1, gender: MALE, alignment: 0, race: HUMAN, married: false }
}

function input(overrides: Partial<WearInput> = {}): WearInput {
  return {
    inventory: [armor()],
    selector: { kind: 'name', query: '갑옷' },
    observerFlags: NO_FLAGS,
    actor: actor(),
    ...overrides,
  }
}

describe('resolveWear — 지목', () => {
  it('이름 지목으로 미착용 소지품을 찾아 착용 결과(새 인스턴스)를 돌려준다', () => {
    const result = resolveWear(input())

    expect(result).toEqual({
      kind: 'equipped',
      object: { ...armor(), equipped: true, slot: BODY - 1 },
      target: armor(),
    })
  })

  it('id 지목도 같은 결과다', () => {
    const result = resolveWear(input({ selector: { kind: 'object', objectId: ARMOR_ID } }))

    expect(result.kind).toBe('equipped')
  })

  it('이름 지목 실패는 not-found-name이다', () => {
    expect(resolveWear(input({ selector: { kind: 'name', query: '방패' } }))).toEqual({
      kind: 'rejected',
      code: 'not-found-name',
    })
  })

  it('id 지목 실패는 not-found-id다', () => {
    expect(resolveWear(input({ selector: { kind: 'object', objectId: 'nope' } }))).toEqual({
      kind: 'rejected',
      code: 'not-found-id',
    })
  })

  it('OINVIS 소지품은 PDINVI 없는 이름 지목에서 not-found-name이다', () => {
    const hidden = armor({ flags: F_SET(NO_FLAGS, OINVIS) })

    expect(resolveWear(input({ inventory: [hidden] }))).toEqual({
      kind: 'rejected',
      code: 'not-found-name',
    })
  })

  it('OINVIS 소지품도 PDINVI 관찰자는 이름으로 찾는다', () => {
    const hidden = armor({ flags: F_SET(NO_FLAGS, OINVIS) })

    const result = resolveWear(
      input({ inventory: [hidden], observerFlags: F_SET(NO_FLAGS, PDINVI) }),
    )

    expect(result.kind).toBe('equipped')
  })

  it('OINVIS 소지품도 id 지목은 게이트 없이 찾는다', () => {
    const hidden = armor({ flags: F_SET(NO_FLAGS, OINVIS) })

    const result = resolveWear(
      input({ inventory: [hidden], selector: { kind: 'object', objectId: ARMOR_ID } }),
    )

    expect(result.kind).toBe('equipped')
  })

  it('착용품은 대상이 아니다(이름·id 모두)', () => {
    const worn = armor({ equipped: true, slot: BODY - 1 })

    expect(resolveWear(input({ inventory: [worn] })).kind).toBe('rejected')
    expect(
      resolveWear(input({ inventory: [worn], selector: { kind: 'object', objectId: ARMOR_ID } })),
    ).toEqual({ kind: 'rejected', code: 'not-found-id' })
  })

  it('서수로 두 번째 같은 이름을 고른다', () => {
    const second = armor({ _id: '650000000000000000000a09', name: '갑옷' })

    const result = resolveWear(
      input({
        inventory: [armor(), second],
        selector: { kind: 'name', query: '갑옷', ordinal: 2 },
      }),
    )

    expect(result).toMatchObject({ kind: 'equipped', target: second })
  })
})

describe('resolveWear — 게이트 결과 전달', () => {
  it('게이트 거부는 코드와 대상 문서를 싣는다', () => {
    const result = resolveWear(input({ inventory: [armor({ wearflag: 0 })] }))

    expect(result).toEqual({
      kind: 'rejected',
      code: 'not-wearable',
      target: armor({ wearflag: 0 }),
    })
  })

  it.each([-1, 21, 1000])(
    '범위 밖 wearflag %i 대상은 not-wearable을 그대로 전달한다',
    (wearflag) => {
      const result = resolveWear(input({ inventory: [armor({ wearflag })] }))

      expect(result).toMatchObject({ kind: 'rejected', code: 'not-wearable' })
    },
  )

  it('소각 결과는 코드와 대상 문서를 싣는다', () => {
    const result = resolveWear(input({ inventory: [armor({ shotsmax: 1002 })] }))

    expect(result).toEqual({ kind: 'burned', code: 'shots', target: armor({ shotsmax: 1002 }) })
  })

  it('튕김 결과는 코드와 대상 문서를 싣는다', () => {
    const good = armor({ flags: F_SET(NO_FLAGS, OGOODO) })
    const result = resolveWear(input({ inventory: [good], actor: { ...actor(), alignment: -100 } }))

    expect(result).toMatchObject({ kind: 'bounced', code: 'alignment', target: good })
  })

  it('결혼 전용 방어구는 기혼 캐릭터만 입는다(command3.c:105)', () => {
    const inventory = [armor({ flags: F_SET(NO_FLAGS, OMARRI) })]
    const wearAs = (spouseName: string | null) =>
      resolveWear(input({ inventory, actor: toWearActor(makeCharacter({ spouseName })) }))

    expect(wearAs('춘향').kind).toBe('equipped')
    expect(wearAs(null)).toMatchObject({ kind: 'rejected', code: 'married-only' })
  })
})

describe('resolveWear — 점유 슬롯', () => {
  const helmet = makeObjectInstance({
    _id: HELMET_ID,
    name: '투구',
    keys: ['투구'],
    type: ARMOR,
    wearflag: HEAD,
    equipped: true,
    slot: HEAD - 1,
  })

  it('HEAD 점유는 occupied-head와 점유 아이템 문서를 싣는다', () => {
    const cap = armor({ name: '모자', keys: ['모자'], wearflag: HEAD })

    const result = resolveWear(
      input({ inventory: [helmet, cap], selector: { kind: 'name', query: '모자' } }),
    )

    expect(result).toEqual({
      kind: 'rejected',
      code: 'occupied-head',
      slot: HEAD - 1,
      target: cap,
      occupant: helmet,
    })
  })

  it('그 밖 슬롯 점유는 occupied와 점유 아이템 문서를 싣는다', () => {
    const worn = armor({
      _id: '650000000000000000000a03',
      name: '바지',
      wearflag: LEGS,
      equipped: true,
      slot: LEGS - 1,
    })
    const pants = armor({ name: '반바지', keys: ['반바지'], wearflag: LEGS })

    const result = resolveWear(
      input({ inventory: [worn, pants], selector: { kind: 'name', query: '반바지' } }),
    )

    expect(result).toMatchObject({
      kind: 'rejected',
      code: 'occupied',
      target: pants,
      occupant: worn,
    })
  })

  it('점유 슬롯은 isSlotted 착용품에서만 만든다 — 범위 밖 slot 착용 문서는 점유로 보지 않는다', () => {
    const broken = armor({ _id: '650000000000000000000a04', equipped: true, slot: 20 })

    const result = resolveWear(input({ inventory: [broken, armor()] }))

    expect(result.kind).toBe('equipped')
  })

  it('미착용 소지품은 점유로 보지 않는다', () => {
    const spare = armor({ _id: '650000000000000000000a05', slot: BODY - 1 })

    const result = resolveWear(input({ inventory: [spare, armor({ name: '갑옷' })] }))

    expect(result.kind).toBe('equipped')
  })

  it('개별 손가락 wearflag(11)는 wearflag-1 칸에 착용한다(§3.7)', () => {
    const ring = armor({ name: '반지', keys: ['반지'], wearflag: FINGER3 })

    const result = resolveWear(
      input({ inventory: [ring], selector: { kind: 'name', query: '반지' } }),
    )

    expect(result).toMatchObject({
      kind: 'equipped',
      object: { equipped: true, slot: FINGER3 - 1 },
    })
  })
})

describe('WEAR_COMMAND_REJECT_CODES', () => {
  it('명령 수준 코드는 지목 실패 둘이다', () => {
    expect([...WEAR_COMMAND_REJECT_CODES]).toEqual(['not-found-name', 'not-found-id'])
  })
})
