import { describe, it, expect } from 'vitest'
import type { ObjectInstance } from 'shared'
import { F_SET, OINVIS, PDINVI } from '../world/hexFlags.js'
import { NO_FLAGS } from '../world/roomFixtures.testutil.js'
import { FIGHTER } from '../combat/constants.js'
import { HELD, SHARP, WIELD, WIELD_SLOT } from './taxonomy.js'
import { MALE, HUMAN, OCLSEL, OGOODO } from './flags.js'
import { HOLD_GATE_REJECT_CODES, type WearActor } from './wear.js'
import { makeObjectInstance } from './objectFixtures.testutil.js'
import {
  HOLD_COMMAND_REJECT_CODES,
  HOLD_REJECT_CODES,
  resolveHold,
  type HoldInput,
} from './equip.js'

/**
 * `resolveHold` — 미착용 소지품 지목(이름은 OINVIS 게이트, id는 게이트 없음) 뒤 `holdGate`를 부르고 지목한 원본
 * 문서를 붙인다(스펙 §3.3). WIELD 무기도 HELD 칸(slot 16)에 든다. 게이트 행 자체는 `wear.codes.test.ts`가 고정한다.
 */

const TORCH_ID = '650000000000000000000e11'
const HELD_ID = '650000000000000000000e12'
const SWORD_ID = '650000000000000000000e13'
const HELD_SLOT = HELD - 1

/** 기준 쥘 물건 — 모든 게이트를 통과하는 횃불(1d4 → 주사위 합 4). */
function torch(overrides: Partial<ObjectInstance> = {}): ObjectInstance {
  return makeObjectInstance({
    _id: TORCH_ID,
    name: '횃불',
    keys: ['횃불'],
    wearflag: HELD,
    ndice: 1,
    sdice: 4,
    pdice: 0,
    ...overrides,
  })
}

/** HELD 칸에 이미 든 물건. */
function held(): ObjectInstance {
  return torch({ _id: HELD_ID, name: '방패', keys: ['방패'], equipped: true, slot: HELD_SLOT })
}

/** 미착용 무기 — WIELD 무기도 쥘 수 있다(command3.c:887). */
function sword(overrides: Partial<ObjectInstance> = {}): ObjectInstance {
  return makeObjectInstance({
    _id: SWORD_ID,
    name: '장검',
    keys: ['장검'],
    type: SHARP,
    wearflag: WIELD,
    ndice: 1,
    sdice: 10,
    pdice: 0,
    ...overrides,
  })
}

function actor(): WearActor {
  return { class: FIGHTER, level: 1, gender: MALE, alignment: 0, race: HUMAN, married: false }
}

function input(overrides: Partial<HoldInput> = {}): HoldInput {
  return {
    inventory: [torch()],
    selector: { kind: 'name', query: '횃불' },
    observerFlags: NO_FLAGS,
    actor: actor(),
    ...overrides,
  }
}

describe('쥐기 거부 코드 배열', () => {
  it('명령 수준 코드는 not-found 하나다(이름·id 같은 문구, D17)', () => {
    expect(HOLD_COMMAND_REJECT_CODES).toEqual(['not-found'])
  })

  it('쥐기 코드 전부 = 게이트 코드 ∪ 명령 수준 코드', () => {
    expect(new Set(HOLD_REJECT_CODES)).toEqual(
      new Set([...HOLD_GATE_REJECT_CODES, ...HOLD_COMMAND_REJECT_CODES]),
    )
    expect(HOLD_REJECT_CODES).toHaveLength(HOLD_GATE_REJECT_CODES.length + 1)
  })
})

describe('resolveHold — 지목', () => {
  it('이름 지목으로 미착용 물건을 찾아 HELD 칸(slot 16) 착용 결과(새 인스턴스)를 돌려준다', () => {
    const result = resolveHold(input())

    expect(result).toEqual({
      kind: 'equipped',
      object: { ...torch(), equipped: true, slot: 16 },
      target: torch(),
    })
  })

  it('id 지목도 같은 결과다', () => {
    const result = resolveHold(input({ selector: { kind: 'object', objectId: TORCH_ID } }))

    expect(result).toMatchObject({ kind: 'equipped', target: torch() })
  })

  it('이름 지목 실패는 not-found다', () => {
    expect(resolveHold(input({ selector: { kind: 'name', query: '사과' } }))).toEqual({
      kind: 'rejected',
      code: 'not-found',
    })
  })

  it('id 지목 실패도 not-found다', () => {
    expect(resolveHold(input({ selector: { kind: 'object', objectId: 'nope' } }))).toEqual({
      kind: 'rejected',
      code: 'not-found',
    })
  })

  it('착용 중인 물건은 대상이 아니다(이름·id 모두 not-found)', () => {
    const inventory = [held()]

    expect(resolveHold(input({ inventory, selector: { kind: 'name', query: '방패' } }))).toEqual({
      kind: 'rejected',
      code: 'not-found',
    })
    expect(
      resolveHold(input({ inventory, selector: { kind: 'object', objectId: HELD_ID } })),
    ).toEqual({ kind: 'rejected', code: 'not-found' })
  })

  it('OINVIS 물건은 PDINVI 없는 이름 지목에서 not-found이고 PDINVI·id 지목은 찾는다', () => {
    const hidden = torch({ flags: F_SET(NO_FLAGS, OINVIS) })

    expect(resolveHold(input({ inventory: [hidden] }))).toEqual({
      kind: 'rejected',
      code: 'not-found',
    })
    expect(
      resolveHold(input({ inventory: [hidden], observerFlags: F_SET(NO_FLAGS, PDINVI) })).kind,
    ).toBe('equipped')
    expect(
      resolveHold(input({ inventory: [hidden], selector: { kind: 'object', objectId: TORCH_ID } }))
        .kind,
    ).toBe('equipped')
  })

  it('입력 소지품을 변형하지 않는다', () => {
    const inventory = [torch()]

    resolveHold(input({ inventory }))

    expect(inventory).toEqual([torch()])
  })
})

describe('resolveHold — WIELD 무기', () => {
  it('미착용 WIELD 무기도 HELD 칸(slot 16)에 든다', () => {
    const result = resolveHold(
      input({ inventory: [sword()], selector: { kind: 'name', query: '장검' } }),
    )

    expect(result).toEqual({
      kind: 'equipped',
      object: { ...sword(), equipped: true, slot: 16 },
      target: sword(),
    })
  })

  it('WIELD 칸이 차 있어도 HELD 칸이 비면 쥔다', () => {
    const wielded = sword({ _id: '650000000000000000000e19', equipped: true, slot: WIELD_SLOT })

    const result = resolveHold(input({ inventory: [wielded, torch()] }))

    expect(result).toMatchObject({ kind: 'equipped', object: { slot: 16 } })
  })
})

describe('resolveHold — 게이트 결과 전달', () => {
  it('held-occupied는 코드와 대상 문서만 싣는다(점유물 없음)', () => {
    expect(resolveHold(input({ inventory: [held(), torch()] }))).toEqual({
      kind: 'rejected',
      code: 'held-occupied',
      target: torch(),
    })
  })

  it('not-holdable은 코드와 대상 문서를 싣는다', () => {
    const ring = torch({ wearflag: 1 })

    expect(resolveHold(input({ inventory: [ring] }))).toEqual({
      kind: 'rejected',
      code: 'not-holdable',
      target: ring,
    })
  })

  it('class는 코드와 대상 문서를 싣는다', () => {
    const classed = torch({ flags: F_SET(NO_FLAGS, OCLSEL) })

    expect(resolveHold(input({ inventory: [classed] }))).toEqual({
      kind: 'rejected',
      code: 'class',
      target: classed,
    })
  })

  it('튕김 결과는 코드와 대상 문서를 싣는다', () => {
    const good = torch({ flags: F_SET(NO_FLAGS, OGOODO) })

    const result = resolveHold(input({ inventory: [good], actor: { ...actor(), alignment: -100 } }))

    expect(result).toEqual({ kind: 'bounced', code: 'alignment', target: good })
  })
})
