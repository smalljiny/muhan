import { describe, it, expect } from 'vitest'
import {
  maxWeight,
  type CarrierState,
  type ContainedObject,
  type ItemInstance,
  type ObjectInstance,
  type RoomNode,
} from 'shared'
import {
  makeCreature,
  makeItem,
  makeRoom,
  flagsHex,
  NO_FLAGS,
  roomFlags,
} from '../world/roomFixtures.testutil.js'
import { RDUMPR } from '../world/roomFlags.js'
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
import { makeObjectInstance } from './objectFixtures.testutil.js'
import { OEVENT, ONEWEV } from './flags.js'
import { planDropAll, planGetAll, type DropAllInput, type GetAllInput } from './all.js'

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
    isQuestDone: () => false,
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
  it('type>14 물건은 안내 없이 건너뛴다', () => {
    const notice = thing('i-n', '공고', { type: 15 })
    const board = thing('i-b', '게시물', { type: 15 })
    const ok = thing('i-a', '단검')
    const room = makeRoom({ items: [notice, board, ok] })

    expect(planGetAll(input(room))).toEqual({
      kind: 'taken',
      taken: [ok],
      gold: 0,
      tooHeavy: false,
    })
  })

  it('not-yet만으로 전부 건너뛰면 empty다', () => {
    const room = makeRoom({ items: [thing('i-b', '게시물', { type: 15 })] })

    expect(planGetAll(input(room))).toEqual({ kind: 'empty' })
  })

  it('무게·개수 실패가 하나라도 있고 성공이 없으면 all-failed다', () => {
    const board = thing('i-b', '게시물', { type: 15 })
    const huge = thing('i-a', '바위', { weight: MAX + 1 })
    const room = makeRoom({ items: [board, huge] })

    expect(planGetAll(input(room))).toEqual({ kind: 'all-failed' })
  })
})

/*
 * `모두` 버리기 계획 — 오라클 `drop_all_rom`(command2.c:1492-1574)과 사전 검사 `check_event_obj`(object.c:13-36).
 * 클래스 상수는 구현과 독립으로 옮겨 적는다 — mtype.h DM 12.
 */
const DM_CLASS = 12
const PLAYER_CLASS = DM_CLASS - 1

function owned(id: string, name: string, overrides: Partial<ObjectInstance> = {}): ObjectInstance {
  return makeObjectInstance({ _id: id, name, ...overrides })
}

/** 내장 내용물 — 소유 필드가 없다. */
function inner(name: string, overrides: Partial<ContainedObject> = {}): ContainedObject {
  const { _id, owner, slot, equipped, schemaVersion, objnum, ...props } = makeObjectInstance({
    name,
  })
  void [_id, owner, slot, equipped, schemaVersion, objnum]
  return { ...props, ...overrides }
}

function dropInput(
  inventory: readonly ObjectInstance[],
  overrides: Partial<DropAllInput> = {},
): DropAllInput {
  return {
    inventory,
    observerFlags: NO_FLAGS,
    observerClass: PLAYER_CLASS,
    roomFlags: roomFlags(),
    ...overrides,
  }
}

describe('planDropAll — 사전 검사 check_event_obj(object.c:13-36, DM 예외 없음)', () => {
  it.each<[string, ObjectInstance]>([
    ['소지품 OEVENT', owned('o-e', '증표', { flags: flagsHex(OEVENT) })],
    ['소지품 questnum', owned('o-q', '편지', { questnum: 2 })],
    [
      '내용물 OEVENT',
      owned('o-b', '자루', { contains: [inner('증표', { flags: flagsHex(OEVENT) })] }),
    ],
    ['내용물 questnum', owned('o-b', '자루', { contains: [inner('편지', { questnum: 2 })] })],
    [
      'OINVIS 소지품의 questnum(가시성과 무관)',
      owned('o-q', '편지', { questnum: 2, flags: flagsHex(OINVIS) }),
    ],
  ])('%s가 있으면 event-locked로 전체 거부한다', (_label, locked) => {
    const inventory = [owned('o-a', '장검'), locked]

    expect(planDropAll(dropInput(inventory))).toEqual({ kind: 'event-locked' })
    expect(planDropAll(dropInput(inventory, { observerClass: DM_CLASS }))).toEqual({
      kind: 'event-locked',
    })
  })

  it('이름 필터와 맞지 않는 소지품도 검사한다(필터 전에 본다)', () => {
    const inventory = [owned('o-a', '장검'), owned('o-q', '편지', { questnum: 2 })]

    expect(planDropAll(dropInput(inventory, { filter: '장검' }))).toEqual({ kind: 'event-locked' })
  })

  it('손자 내용물은 보지 않는다(한 단계만)', () => {
    const grandchild = inner('편지', { questnum: 2 })
    const bag = owned('o-b', '자루', { contains: [inner('주머니', { contains: [grandchild] })] })

    expect(planDropAll(dropInput([bag]))).toMatchObject({ kind: 'drop', objects: [bag] })
  })

  it('착용품은 보지 않는다(ready[]는 first_obj 밖)', () => {
    const worn = owned('o-w', '투구', { questnum: 2, equipped: true, slot: 0 })
    const sword = owned('o-a', '장검')

    expect(planDropAll(dropInput([worn, sword]))).toMatchObject({ kind: 'drop', objects: [sword] })
  })

  it('사전 검사는 빈 대상보다 먼저 걸린다', () => {
    const inventory = [owned('o-q', '편지', { questnum: 2 })]

    expect(planDropAll(dropInput(inventory, { filter: '방패' }))).toEqual({ kind: 'event-locked' })
  })
})

describe('planDropAll — 대상 순회(오라클 1516-1556)', () => {
  it('미착용 소지품을 소지품 순서대로 모두 고른다', () => {
    const a = owned('o-a', '장검')
    const worn = owned('o-w', '투구', { equipped: true, slot: 0 })
    const b = owned('o-b', '방패')

    expect(planDropAll(dropInput([a, worn, b]))).toEqual({
      kind: 'drop',
      objects: [a, b],
      sacrifice: false,
      sacrificeGold: 0,
    })
  })

  it.each<[string, string, boolean]>([
    ['PDINVI 없음', NO_FLAGS, false],
    ['PDINVI 관찰자', flagsHex(PDINVI), true],
  ])('OINVIS 소지품은 %s이면 포함 여부가 갈린다(1517)', (_label, observerFlags, included) => {
    const invisible = owned('o-i', '반지', { flags: flagsHex(OINVIS) })
    const plain = owned('o-a', '장검')

    expect(planDropAll(dropInput([invisible, plain], { observerFlags }))).toMatchObject({
      objects: included ? [invisible, plain] : [plain],
    })
  })

  it('이름 필터는 name·keys 접두 매칭으로 고른다(소지품 순서 유지)', () => {
    const longSword = owned('o-a', '장검')
    const shield = owned('o-b', '방패')
    const dagger = owned('o-c', '단검', { keys: ['검'] })
    const sheath = owned('o-d', '검집')

    expect(
      planDropAll(dropInput([longSword, shield, dagger, sheath], { filter: '검' })),
    ).toMatchObject({ objects: [dagger, sheath] })
  })

  it('ONEWEV 소지품은 class<DM이면 안내 없이 건너뛰고 DM이면 버린다(1532)', () => {
    const bound = owned('o-n', '귀속검', { flags: flagsHex(ONEWEV) })
    const plain = owned('o-a', '장검')

    expect(planDropAll(dropInput([bound, plain]))).toMatchObject({ objects: [plain] })
    expect(planDropAll(dropInput([bound, plain], { observerClass: DM_CLASS }))).toMatchObject({
      objects: [bound, plain],
    })
  })

  it('ONEWEV 내용물을 담은 컨테이너는 건너뛰지 않는다(순회는 내용물을 보지 않는다)', () => {
    const bag = owned('o-b', '자루', { contains: [inner('귀속검', { flags: flagsHex(ONEWEV) })] })

    expect(planDropAll(dropInput([bag]))).toMatchObject({ objects: [bag] })
  })

  it.each<[string, readonly ObjectInstance[], Partial<DropAllInput>]>([
    ['소지품이 없음', [], {}],
    ['착용품뿐', [owned('o-w', '투구', { equipped: true, slot: 0 })], {}],
    ['OINVIS뿐(PDINVI 없음)', [owned('o-i', '반지', { flags: flagsHex(OINVIS) })], {}],
    ['ONEWEV뿐(class<DM)', [owned('o-n', '귀속검', { flags: flagsHex(ONEWEV) })], {}],
    ['필터와 맞는 것 없음', [owned('o-a', '장검')], { filter: '방패' }],
  ])('%s이면 empty다', (_label, inventory, overrides) => {
    expect(planDropAll(dropInput(inventory, overrides))).toEqual({ kind: 'empty' })
  })
})

describe('planDropAll — 제물 방(RDUMPR, D9)', () => {
  it('물건마다 금화 10을 합산하고 경험치는 없다', () => {
    const inventory = [owned('o-a', '장검'), owned('o-b', '방패'), owned('o-c', '단검')]

    expect(planDropAll(dropInput(inventory, { roomFlags: roomFlags(RDUMPR) }))).toEqual({
      kind: 'drop',
      objects: inventory,
      sacrifice: true,
      sacrificeGold: 30,
    })
  })

  it('건너뛴 ONEWEV 물건은 보상에 세지 않는다', () => {
    const inventory = [owned('o-n', '귀속검', { flags: flagsHex(ONEWEV) }), owned('o-a', '장검')]

    expect(planDropAll(dropInput(inventory, { roomFlags: roomFlags(RDUMPR) }))).toMatchObject({
      sacrifice: true,
      sacrificeGold: 10,
    })
  })
})

describe('planDropAll — 불변', () => {
  it('입력 소지품을 바꾸지 않고 objects는 입력 원소 참조다', () => {
    const inventory = [owned('o-a', '장검'), owned('o-b', '자루', { contains: [inner('사과')] })]
    const before = structuredClone(inventory)

    const outcome = planDropAll(dropInput(inventory))

    expect(inventory).toStrictEqual(before)
    expect(outcome).toMatchObject({ kind: 'drop' })
    if (outcome.kind === 'drop') {
      expect(outcome.objects[0]).toBe(inventory[0])
      expect(outcome.objects).not.toBe(inventory)
    }
  })
})
