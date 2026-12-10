import { describe, it, expect } from 'vitest'
import { maxWeight, type CarrierState, type ItemInstance, type RoomNode } from 'shared'
import {
  makeCreature,
  makeItem,
  makeRoom,
  flagsHex,
  NO_FLAGS,
} from '../world/roomFixtures.testutil.js'
import {
  MGUARD,
  OCONTN,
  OHIDDN,
  OINVIS,
  ONOTAK,
  OSCENE,
  OWTLES,
  PBLIND,
  PDINVI,
} from '../world/hexFlags.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { carryState } from './carryState.js'
import { planGetAll, type GetAllInput } from './all.js'

/**
 * `모두` 줍기 계획 — 오라클 `get_all_rom`(command2.c:909-1030)과 그 앞 사전 게이트(718-744).
 *
 * 순수 판정만 본다. 상태 변경·전송은 핸들러(`ws/handlers/getAll.ts`) 테스트가 맡는다. 거부 케이스는 앞 게이트를
 * 모두 통과하는 입력으로 만든다(다층 guard 원칙).
 */

/** 오라클 상수를 구현과 독립으로 옮겨 적는다 — mtype.h:103 CARETAKER, MONEY 타입 10. */
const CARETAKER_CLASS = 10
const MONEY_TYPE = 10
const STONE_VALUE = 1001

/** 빈 인벤 소지 상태 — 무게·개수 여유. */
const ROOMY: CarrierState = carryState({ character: makeCharacter(), inventory: [] }, NO_FLAGS)
const MAX = maxWeight(ROOMY.context)

function thing(id: string, name: string, overrides: Partial<ItemInstance> = {}): ItemInstance {
  return makeItem(id, name, NO_FLAGS, [], { type: 1, weight: 1, ...overrides })
}

function coin(id: string, value: number): ItemInstance {
  return makeItem(id, `${value}냥`, NO_FLAGS, [], { type: MONEY_TYPE, value, keys: ['돈'] })
}

function input(room: RoomNode, overrides: Partial<GetAllInput> = {}): GetAllInput {
  return {
    room,
    observerFlags: NO_FLAGS,
    observerClass: 0,
    gold: 0,
    carrier: ROOMY,
    ...overrides,
  }
}

describe('planGetAll — 사전 게이트(오라클 718-744, `모두` 분기보다 앞)', () => {
  it('서수 1의 초인의 돌(value 1001)이 있으면 전체를 stone으로 거부한다', () => {
    const stone = { ...thing('i-stone', '초인의 돌'), value: STONE_VALUE }
    const room = makeRoom({ items: [thing('i-a', '장검'), stone] })

    expect(planGetAll(input(room))).toEqual({ kind: 'stone' })
  })

  it('돌이 둘이면 첫 돌만 본다 — 첫 돌이 1001이 아니면 통과한다', () => {
    const first = { ...thing('i-s1', '초인의 돌'), value: 1 }
    const second = { ...thing('i-s2', '초인의 돌'), value: STONE_VALUE }
    const room = makeRoom({ items: [first, second] })

    expect(planGetAll(input(room))).toMatchObject({ kind: 'taken', taken: [first, second] })
  })

  it('CARETAKER 이상은 돌·경비를 통과한다', () => {
    const stone = { ...thing('i-stone', '초인의 돌'), value: STONE_VALUE }
    const room = makeRoom({
      items: [stone],
      creatures: [makeCreature('m-1', '문지기', { flags: flagsHex(MGUARD) })],
    })

    expect(planGetAll(input(room, { observerClass: CARETAKER_CLASS }))).toMatchObject({
      kind: 'taken',
      taken: [stone],
    })
  })

  it('MGUARD 몬스터가 있으면 guarded(경비 이름)로 거부한다', () => {
    const room = makeRoom({
      items: [thing('i-a', '장검')],
      creatures: [makeCreature('m-1', '문지기', { flags: flagsHex(MGUARD) })],
    })

    expect(planGetAll(input(room))).toEqual({ kind: 'guarded', guardName: '문지기' })
  })

  it('실명이면 blind로 거부한다', () => {
    const room = makeRoom({ items: [thing('i-a', '장검')] })

    expect(planGetAll(input(room, { observerFlags: flagsHex(PBLIND) }))).toEqual({
      kind: 'blind',
    })
  })

  it('사전 게이트는 바닥이 비어 있어도 먼저 걸린다(empty보다 앞)', () => {
    const room = makeRoom({ items: [] })

    expect(planGetAll(input(room, { observerFlags: flagsHex(PBLIND) }))).toEqual({
      kind: 'blind',
    })
  })
})

describe('planGetAll — 대상 고정(오라클 935-937 제외 조건)', () => {
  it.each<[string, number, string, boolean]>([
    ['OSCENE', OSCENE, NO_FLAGS, false],
    ['ONOTAK', ONOTAK, NO_FLAGS, false],
    ['OHIDDN', OHIDDN, NO_FLAGS, false],
    ['OINVIS(PDINVI 없음)', OINVIS, NO_FLAGS, false],
    ['OINVIS(PDINVI 관찰자)', OINVIS, flagsHex(PDINVI), true],
  ])('%s 아이템 포함 여부', (_label, bit, observerFlags, included) => {
    const flagged = makeItem('i-x', '장검', flagsHex(bit), [], { type: 1, weight: 1 })
    const plain = thing('i-p', '방패')
    const room = makeRoom({ items: [flagged, plain] })

    const outcome = planGetAll(input(room, { observerFlags }))

    expect(outcome).toMatchObject({
      kind: 'taken',
      taken: included ? [flagged, plain] : [plain],
    })
  })

  it('제외 아이템뿐이면 empty다', () => {
    const room = makeRoom({
      items: [makeItem('i-x', '장식', flagsHex(OSCENE)), makeItem('i-y', '바위', flagsHex(ONOTAK))],
    })

    expect(planGetAll(input(room))).toEqual({ kind: 'empty' })
  })

  it('바닥이 비어 있으면 empty다', () => {
    expect(planGetAll(input(makeRoom({ items: [] })))).toEqual({ kind: 'empty' })
  })

  it('이름 필터는 name·keys 접두 매칭으로 고른다(바닥 순서 유지)', () => {
    const longSword = thing('i-a', '장검')
    const shield = thing('i-b', '방패')
    const dagger = thing('i-c', '단검', { keys: ['검'] })
    const sheath = thing('i-d', '검집')
    const room = makeRoom({ items: [longSword, shield, dagger, sheath] })

    expect(planGetAll(input(room, { filter: '검' }))).toMatchObject({
      kind: 'taken',
      taken: [dagger, sheath],
    })
  })

  it('이름 필터와 맞는 것이 없으면 empty다', () => {
    const room = makeRoom({ items: [thing('i-a', '장검')] })

    expect(planGetAll(input(room, { filter: '방패' }))).toEqual({ kind: 'empty' })
  })

  it('이름 필터는 제외 아이템을 고르지 않는다', () => {
    const hidden = makeItem('i-h', '검집', flagsHex(OHIDDN), [], { type: 1 })
    const room = makeRoom({ items: [hidden] })

    expect(planGetAll(input(room, { filter: '검' }))).toEqual({ kind: 'empty' })
  })
})

describe('planGetAll — 누적 판정(앞 성공이 다음 판정에 반영된다)', () => {
  it('무게 초과는 건너뛰고 뒤 물건을 계속 판정한다(중단하지 않는다)', () => {
    const big = thing('i-a', '갑옷', { weight: MAX - 5 })
    const tooBig = thing('i-b', '바위', { weight: 10 })
    const small = thing('i-c', '단검', { weight: 5 })
    const room = makeRoom({ items: [big, tooBig, small] })

    expect(planGetAll(input(room))).toEqual({
      kind: 'taken',
      taken: [big, small],
      gold: 0,
      tooHeavy: true,
    })
  })

  it('실패한 물건의 무게는 누적하지 않는다', () => {
    const huge = thing('i-a', '바위', { weight: MAX + 1 })
    const exact = thing('i-b', '갑옷', { weight: MAX })
    const room = makeRoom({ items: [huge, exact] })

    expect(planGetAll(input(room))).toEqual({
      kind: 'taken',
      taken: [exact],
      gold: 0,
      tooHeavy: true,
    })
  })

  it('OWTLES 물건은 주운 뒤 소지 무게에 더하지 않는다(carryState 미착용 규칙)', () => {
    const weightless = makeItem('i-a', '주머니', flagsHex(OWTLES), [], { type: 1, weight: MAX })
    const full = thing('i-b', '갑옷', { weight: MAX })
    const room = makeRoom({ items: [weightless, full] })

    expect(planGetAll(input(room))).toMatchObject({ taken: [weightless, full], tooHeavy: false })
  })

  it('개수는 성공마다 1씩 늘어 150을 넘으면 뒤 물건이 실패한다', () => {
    const carrier: CarrierState = { ...ROOMY, invCount: 150 }
    const first = thing('i-a', '단검')
    const second = thing('i-b', '장검')
    const room = makeRoom({ items: [first, second] })

    expect(planGetAll(input(room, { carrier }))).toEqual({
      kind: 'taken',
      taken: [first],
      gold: 0,
      tooHeavy: true,
    })
  })

  it('컨테이너는 1 + shotscur만큼 개수를 늘린다', () => {
    const carrier: CarrierState = { ...ROOMY, invCount: 148 }
    const bag = makeItem('i-a', '자루', flagsHex(OCONTN), [], { type: 8, shotscur: 2 })
    const next = thing('i-b', '단검')
    const room = makeRoom({ items: [bag, next] })

    expect(planGetAll(input(room, { carrier }))).toMatchObject({ taken: [bag], tooHeavy: true })
  })

  it('컨테이너가 아니면 shotscur를 개수에 더하지 않는다', () => {
    const carrier: CarrierState = { ...ROOMY, invCount: 148 }
    const wand = thing('i-a', '지팡이', { shotscur: 5 })
    const next = thing('i-b', '단검')
    const room = makeRoom({ items: [wand, next] })

    expect(planGetAll(input(room, { carrier }))).toMatchObject({
      taken: [wand, next],
      tooHeavy: false,
    })
  })

  it('입력 소지 상태·방을 바꾸지 않는다(불변)', () => {
    const items = [thing('i-a', '갑옷', { weight: MAX - 1 }), coin('i-c', 10), thing('i-b', '돌')]
    const room = makeRoom({ items })
    const carrier: CarrierState = { ...ROOMY }
    const before = structuredClone({ items: room.items, carrier })

    planGetAll(input(room, { carrier }))

    expect({ items: room.items, carrier }).toStrictEqual(before)
    expect(room.items).toHaveLength(3)
  })
})

describe('planGetAll — 금화', () => {
  it('금화는 합산하고 무게·개수를 보지 않으며 바닥 순서대로 taken에 들어간다', () => {
    const carrier: CarrierState = { ...ROOMY, invCount: 151 }
    const c1 = coin('i-c1', 30)
    const blocked = thing('i-a', '단검')
    const c2 = coin('i-c2', 7)
    const room = makeRoom({ items: [c1, blocked, c2] })

    expect(planGetAll(input(room, { carrier, gold: 100 }))).toEqual({
      kind: 'taken',
      taken: [c1, c2],
      gold: 37,
      tooHeavy: true,
    })
  })

  it('누적 금화가 안전한 정수를 넘으면 그 금화를 안내 없이 건너뛴다', () => {
    const first = coin('i-c1', 10)
    const second = coin('i-c2', 10)
    const room = makeRoom({ items: [first, second] })

    expect(planGetAll(input(room, { gold: Number.MAX_SAFE_INTEGER - 15 }))).toEqual({
      kind: 'taken',
      taken: [first],
      gold: 10,
      tooHeavy: false,
    })
  })

  it('금화 overflow만으로 전부 건너뛰면 empty다', () => {
    const room = makeRoom({ items: [coin('i-c1', 10)] })

    expect(planGetAll(input(room, { gold: Number.MAX_SAFE_INTEGER }))).toEqual({ kind: 'empty' })
  })
})

describe('planGetAll — 포트 not-yet과 전부 실패', () => {
  it('퀘스트·type>14 물건은 안내 없이 건너뛴다', () => {
    const quest = thing('i-q', '편지', { questnum: 3 })
    const board = thing('i-b', '게시물', { type: 15 })
    const ok = thing('i-a', '단검')
    const room = makeRoom({ items: [quest, board, ok] })

    expect(planGetAll(input(room))).toEqual({
      kind: 'taken',
      taken: [ok],
      gold: 0,
      tooHeavy: false,
    })
  })

  it('not-yet만으로 전부 건너뛰면 empty다', () => {
    const room = makeRoom({ items: [thing('i-q', '편지', { questnum: 3 })] })

    expect(planGetAll(input(room))).toEqual({ kind: 'empty' })
  })

  it('무게·개수 실패가 하나라도 있고 성공이 없으면 all-failed다', () => {
    const quest = thing('i-q', '편지', { questnum: 3 })
    const huge = thing('i-a', '바위', { weight: MAX + 1 })
    const room = makeRoom({ items: [quest, huge] })

    expect(planGetAll(input(room))).toEqual({ kind: 'all-failed' })
  })
})
