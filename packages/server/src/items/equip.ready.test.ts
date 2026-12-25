import { describe, it, expect } from 'vitest'
import type { ObjectInstance } from 'shared'
import { F_SET, OINVIS, PDINVI } from '../world/hexFlags.js'
import { NO_FLAGS } from '../world/roomFixtures.testutil.js'
import { FIGHTER } from '../combat/constants.js'
import { SHARP, WIELD, WIELD_SLOT } from './taxonomy.js'
import { MALE, HUMAN, OGOODO, ONEWEV } from './flags.js'
import { READY_GATE_REJECT_CODES, type WearActor } from './wear.js'
import { makeObjectInstance } from './objectFixtures.testutil.js'
import {
  READY_COMMAND_REJECT_CODES,
  READY_REJECT_CODES,
  resolveReady,
  type ReadyInput,
} from './equip.js'

/**
 * `resolveReady` — 미착용 소지품 지목(이름은 OINVIS 게이트, id는 게이트 없음) 뒤 `readyGate`를 부르고, 점유 거부에는
 * WIELD 칸의 무기 문서를 붙인다(스펙 §3.3, T-P9). 귀속 소유 일치는 `isBoundOwner`(`wearActor.ts`)로 계산한다. 게이트
 * 행 자체는 `wear.codes.test.ts`가 고정한다.
 */

const SWORD_ID = '650000000000000000000e01'
const WIELDED_ID = '650000000000000000000e02'
const ACTOR_NAME = '무한도사'

/** 기준 무기 — 모든 게이트를 통과하는 장검(1d10 → 주사위 합 10, 소각·레벨 면제). */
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
    shotsmax: 10,
    shotscur: 10,
    ...overrides,
  })
}

/** WIELD 칸에 이미 든 무기. */
function wielded(): ObjectInstance {
  return sword({
    _id: WIELDED_ID,
    name: '단검',
    keys: ['단검'],
    equipped: true,
    slot: WIELD_SLOT,
  })
}

function actor(): WearActor {
  return { class: FIGHTER, level: 1, gender: MALE, alignment: 0, race: HUMAN, married: false }
}

function input(overrides: Partial<ReadyInput> = {}): ReadyInput {
  return {
    inventory: [sword()],
    selector: { kind: 'name', query: '장검' },
    observerFlags: NO_FLAGS,
    actor: actor(),
    actorName: ACTOR_NAME,
    ...overrides,
  }
}

describe('무장 거부 코드 배열', () => {
  it('명령 수준 코드는 not-found 하나다(이름·id 같은 문구, D17)', () => {
    expect(READY_COMMAND_REJECT_CODES).toEqual(['not-found'])
  })

  it('무장 코드 전부 = 게이트 코드 ∪ 명령 수준 코드', () => {
    expect(new Set(READY_REJECT_CODES)).toEqual(
      new Set([...READY_GATE_REJECT_CODES, ...READY_COMMAND_REJECT_CODES]),
    )
    expect(READY_REJECT_CODES).toHaveLength(READY_GATE_REJECT_CODES.length + 1)
  })
})

describe('resolveReady — 지목', () => {
  it('이름 지목으로 미착용 무기를 찾아 WIELD 칸 착용 결과(새 인스턴스)를 돌려준다', () => {
    const result = resolveReady(input())

    expect(result).toEqual({
      kind: 'equipped',
      object: { ...sword(), equipped: true, slot: WIELD_SLOT },
      target: sword(),
    })
  })

  it('id 지목도 같은 결과다', () => {
    const result = resolveReady(input({ selector: { kind: 'object', objectId: SWORD_ID } }))

    expect(result).toMatchObject({ kind: 'equipped', target: sword() })
  })

  it('이름 지목 실패는 not-found다', () => {
    expect(resolveReady(input({ selector: { kind: 'name', query: '방패' } }))).toEqual({
      kind: 'rejected',
      code: 'not-found',
    })
  })

  it('id 지목 실패도 not-found다', () => {
    expect(resolveReady(input({ selector: { kind: 'object', objectId: 'nope' } }))).toEqual({
      kind: 'rejected',
      code: 'not-found',
    })
  })

  it('착용 중인 무기는 대상이 아니다(이름·id 모두 not-found)', () => {
    const inventory = [wielded()]

    expect(resolveReady(input({ inventory, selector: { kind: 'name', query: '단검' } }))).toEqual({
      kind: 'rejected',
      code: 'not-found',
    })
    expect(
      resolveReady(input({ inventory, selector: { kind: 'object', objectId: WIELDED_ID } })),
    ).toEqual({ kind: 'rejected', code: 'not-found' })
  })

  it('OINVIS 무기는 PDINVI 없는 이름 지목에서 not-found이고 PDINVI·id 지목은 찾는다', () => {
    const hidden = sword({ flags: F_SET(NO_FLAGS, OINVIS) })

    expect(resolveReady(input({ inventory: [hidden] }))).toEqual({
      kind: 'rejected',
      code: 'not-found',
    })
    expect(
      resolveReady(input({ inventory: [hidden], observerFlags: F_SET(NO_FLAGS, PDINVI) })).kind,
    ).toBe('equipped')
    expect(
      resolveReady(input({ inventory: [hidden], selector: { kind: 'object', objectId: SWORD_ID } }))
        .kind,
    ).toBe('equipped')
  })

  it('서수로 두 번째 같은 이름을 고른다', () => {
    const second = sword({ _id: '650000000000000000000e09' })

    const result = resolveReady(
      input({
        inventory: [sword(), second],
        selector: { kind: 'name', query: '장검', ordinal: 2 },
      }),
    )

    expect(result).toMatchObject({ kind: 'equipped', target: second })
  })

  it('입력 소지품을 변형하지 않는다', () => {
    const inventory = [sword()]

    resolveReady(input({ inventory }))

    expect(inventory).toEqual([sword()])
  })
})

describe('resolveReady — 점유 WIELD 칸', () => {
  it('occupied는 WIELD 칸 slot과 그 칸의 무기 문서를 싣는다', () => {
    const result = resolveReady(input({ inventory: [wielded(), sword()] }))

    expect(result).toEqual({
      kind: 'rejected',
      code: 'occupied',
      slot: WIELD_SLOT,
      target: sword(),
      occupant: wielded(),
    })
  })
})

describe('resolveReady — 귀속 소유 일치(isBoundOwner)', () => {
  it('ONEWEV 무기의 keys[2]가 행위자 이름이면 무장한다', () => {
    const bound = sword({ flags: F_SET(NO_FLAGS, ONEWEV), keys: ['장검', '', ACTOR_NAME] })

    expect(resolveReady(input({ inventory: [bound] })).kind).toBe('equipped')
  })

  it('ONEWEV 무기의 keys[2]가 다른 이름이면 bound-other다', () => {
    const bound = sword({ flags: F_SET(NO_FLAGS, ONEWEV), keys: ['장검', '', '남의이름'] })

    expect(resolveReady(input({ inventory: [bound] }))).toEqual({
      kind: 'rejected',
      code: 'bound-other',
      target: bound,
    })
  })
})

describe('resolveReady — 게이트 결과 전달', () => {
  it('게이트 거부는 코드와 대상 문서를 싣는다', () => {
    const notWeapon = sword({ wearflag: 1 })

    expect(resolveReady(input({ inventory: [notWeapon] }))).toEqual({
      kind: 'rejected',
      code: 'not-wieldable',
      target: notWeapon,
    })
  })

  it('소각 결과는 코드와 대상 문서를 싣는다', () => {
    const heavy = sword({ ndice: 5, sdice: 10 })

    expect(resolveReady(input({ inventory: [heavy] }))).toEqual({
      kind: 'burned',
      code: 'dice',
      target: heavy,
    })
  })

  it('튕김 결과는 코드와 대상 문서를 싣는다', () => {
    const good = sword({ flags: F_SET(NO_FLAGS, OGOODO) })

    const result = resolveReady(
      input({ inventory: [good], actor: { ...actor(), alignment: -100 } }),
    )

    expect(result).toEqual({ kind: 'bounced', code: 'alignment', target: good })
  })
})
