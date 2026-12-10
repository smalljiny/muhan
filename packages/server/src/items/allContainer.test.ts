import { describe, it, expect } from 'vitest'
import type { ObjectInstance } from 'shared'
import { DM } from '../combat/constants.js'
import { OCNDES, OCONTN, OINVIS, PDINVI } from '../world/hexFlags.js'
import { flagsHex, makeItem, makeRoom, NO_FLAGS } from '../world/roomFixtures.testutil.js'
import { makeObjectInstance } from './objectFixtures.testutil.js'
import { ONEWEV } from './flags.js'
import { planPutAll, type PutAllInput } from './allContainer.js'

/**
 * `모두` 넣기 계획 — 오라클 `drop_all_obj`(command2.c:1584-1683)와 그 앞 컨테이너 게이트(1352-1374).
 *
 * 순수 판정만 본다. 상태 변경·전송은 핸들러(`ws/handlers/putAll.ts`) 테스트가 맡는다. 각 행은 앞 게이트를
 * 통과하는 입력으로 만든다(다층 guard 원칙).
 */

const PLAYER = DM - 1
const BAG_FLAGS = flagsHex(OCONTN)
const DEVOUR_FLAGS = flagsHex(OCONTN, OCNDES)

function bag(overrides: Partial<ObjectInstance> = {}): ObjectInstance {
  return makeObjectInstance({
    _id: 'obj-bag',
    name: '자루',
    keys: ['자루'],
    flags: BAG_FLAGS,
    shotsmax: 5,
    ...overrides,
  })
}

function thing(id: string, name: string, overrides: Partial<ObjectInstance> = {}): ObjectInstance {
  return makeObjectInstance({ _id: id, name, ...overrides })
}

const SWORD = thing('obj-sword', '장검', { keys: ['검'] })
const SHIELD = thing('obj-shield', '방패')
const DAGGER = thing('obj-dagger', '단검', { keys: ['검'] })

function input(overrides: Partial<PutAllInput> = {}): PutAllInput {
  return {
    inventory: [bag(), SWORD, SHIELD],
    room: makeRoom(),
    container: { kind: 'name', query: '자루' },
    observerFlags: NO_FLAGS,
    observerClass: PLAYER,
    ...overrides,
  }
}

describe('planPutAll — 컨테이너 게이트(단일 넣기와 같은 문구로 전체 거부)', () => {
  it('컨테이너를 못 찾으면 container-not-found다', () => {
    expect(planPutAll(input({ inventory: [SWORD] }))).toEqual({ kind: 'container-not-found' })
  })

  it('OCONTN이 아니면 not-container다(1372)', () => {
    const plain = bag({ flags: NO_FLAGS })
    expect(planPutAll(input({ inventory: [plain, SWORD] }))).toEqual({ kind: 'not-container' })
  })

  it('컨테이너 게이트는 넣을 물건이 없어도 먼저 걸린다(empty보다 앞)', () => {
    expect(planPutAll(input({ inventory: [] }))).toEqual({ kind: 'container-not-found' })
  })
})

describe('planPutAll — 대상 순회(오라클 1605-1650)', () => {
  it('미착용 소지품을 소지품 순서대로 넣고 컨테이너 자신은 뺀다', () => {
    const container = bag()
    const outcome = planPutAll(input({ inventory: [SWORD, container, SHIELD] }))

    expect(outcome).toEqual({
      kind: 'put',
      target: { location: 'carried', container },
      put: [SWORD, SHIELD],
      destroyed: [],
      failed: [],
    })
  })

  it('착용품은 넣지 않는다(first_obj)', () => {
    const helm = thing('obj-helm', '투구', { equipped: true, slot: 0 })
    const outcome = planPutAll(input({ inventory: [bag(), helm, SWORD] }))

    expect(outcome).toMatchObject({ kind: 'put', put: [SWORD] })
  })

  it('PDINVI가 없으면 OINVIS 소지품을 뺀다(1606)', () => {
    const ghost = thing('obj-ghost', '유령검', { flags: flagsHex(OINVIS) })
    const outcome = planPutAll(input({ inventory: [bag(), ghost, SWORD] }))

    expect(outcome).toMatchObject({ kind: 'put', put: [SWORD] })
  })

  it('PDINVI 관찰자는 OINVIS 소지품도 넣는다', () => {
    const ghost = thing('obj-ghost', '유령검', { flags: flagsHex(OINVIS) })
    const outcome = planPutAll(
      input({ inventory: [bag(), ghost, SWORD], observerFlags: flagsHex(PDINVI) }),
    )

    expect(outcome).toMatchObject({ kind: 'put', put: [ghost, SWORD] })
  })

  it('이름 필터(`모든X`)는 name·keys 접두 매칭으로 고른다(소지품 순서 유지)', () => {
    const outcome = planPutAll(input({ inventory: [bag(), SWORD, SHIELD, DAGGER], filter: '검' }))

    expect(outcome).toMatchObject({ kind: 'put', put: [SWORD, DAGGER] })
  })

  it('이름 필터와 맞는 것이 없으면 empty다', () => {
    expect(planPutAll(input({ filter: '활' }))).toEqual({ kind: 'empty' })
  })

  it('컨테이너 말고 소지품이 없으면 empty다', () => {
    expect(planPutAll(input({ inventory: [bag()] }))).toEqual({ kind: 'empty' })
  })

  it('퀘스트 아이템은 class<DM이면 안내 없이 건너뛰고 DM이면 넣는다(1621)', () => {
    const quest = thing('obj-quest', '증표', { questnum: 3 })

    expect(planPutAll(input({ inventory: [bag(), quest, SWORD] }))).toMatchObject({
      put: [SWORD],
      failed: [],
    })
    expect(
      planPutAll(input({ inventory: [bag(), quest, SWORD], observerClass: DM })),
    ).toMatchObject({ put: [quest, SWORD] })
  })

  it('ONEWEV는 계급과 무관하게 안내 없이 건너뛴다(1622)', () => {
    const bound = thing('obj-bound', '귀속검', { flags: flagsHex(ONEWEV) })
    const outcome = planPutAll(input({ inventory: [bag(), bound, SWORD], observerClass: DM }))

    expect(outcome).toMatchObject({ put: [SWORD], failed: [] })
  })

  it('건너뛴 것뿐이면(퀘스트·ONEWEV) empty다', () => {
    const bound = thing('obj-bound', '귀속검', { flags: flagsHex(ONEWEV) })
    expect(planPutAll(input({ inventory: [bag(), bound] }))).toEqual({ kind: 'empty' })
  })

  it('OCONTN 물건은 failed로 세고 계속한다(1623-1626, 중첩 금지)', () => {
    const pouch = thing('obj-pouch', '주머니', { flags: BAG_FLAGS })
    const outcome = planPutAll(input({ inventory: [bag(), pouch, SWORD] }))

    expect(outcome).toMatchObject({ kind: 'put', put: [SWORD], failed: [pouch] })
  })
})

describe('planPutAll — 용량 누적(1636-1640)', () => {
  it('누적 shotscur가 shotsmax에 닿으면 뒤 물건을 failed로 센다(중단하지 않는다)', () => {
    const container = bag({ shotscur: 3 })
    const outcome = planPutAll(input({ inventory: [container, SWORD, SHIELD, DAGGER] }))

    expect(outcome).toMatchObject({ put: [SWORD, SHIELD], failed: [DAGGER] })
  })

  it('이미 가득 찬 컨테이너에 넣을 것이 있으면 all-failed(컨테이너 이름)다', () => {
    expect(planPutAll(input({ inventory: [bag({ shotscur: 5 }), SWORD] }))).toEqual({
      kind: 'all-failed',
      containerName: '자루',
    })
  })

  it('OCONTN 실패뿐이어도 all-failed다', () => {
    const pouch = thing('obj-pouch', '주머니', { flags: BAG_FLAGS })
    expect(planPutAll(input({ inventory: [bag(), pouch] }))).toEqual({
      kind: 'all-failed',
      containerName: '자루',
    })
  })

  it('바닥 컨테이너도 shotscur로 판정하고 target은 room.items 원소 참조다', () => {
    const floor = makeItem('i-bag', '자루', BAG_FLAGS, [], { shotsmax: 2, shotscur: 1 })
    const room = makeRoom({ items: [floor] })
    const outcome = planPutAll(input({ inventory: [SWORD, SHIELD], room }))

    expect(outcome).toMatchObject({ put: [SWORD], failed: [SHIELD] })
    expect(outcome.kind === 'put' && outcome.target.container).toBe(floor)
    expect(floor.shotscur).toBe(1)
  })

  it('착용 컨테이너에도 넣는다(location worn)', () => {
    const worn = bag({ equipped: true, slot: 4 })
    const outcome = planPutAll(input({ inventory: [worn, SWORD] }))

    expect(outcome).toMatchObject({ target: { location: 'worn', container: worn }, put: [SWORD] })
  })
})

describe('planPutAll — OCNDES 소멸(1627-1634, D10)', () => {
  it('OCNDES 컨테이너는 물건을 destroyed로 모으고 용량을 보지 않는다', () => {
    const devour = bag({ flags: DEVOUR_FLAGS, shotsmax: 1, shotscur: 1 })
    const outcome = planPutAll(input({ inventory: [devour, SWORD, SHIELD] }))

    expect(outcome).toEqual({
      kind: 'put',
      target: { location: 'carried', container: devour },
      put: [],
      destroyed: [SWORD, SHIELD],
      failed: [],
    })
  })

  it('OCONTN 물건은 OCNDES 컨테이너에서도 소멸이 아니라 failed다(1623이 1627보다 앞)', () => {
    const pouch = thing('obj-pouch', '주머니', { flags: BAG_FLAGS })
    const devour = bag({ flags: DEVOUR_FLAGS })
    const outcome = planPutAll(input({ inventory: [devour, pouch, SWORD] }))

    expect(outcome).toMatchObject({ put: [], destroyed: [SWORD], failed: [pouch] })
  })
})

describe('planPutAll — 불변', () => {
  it('입력 소지품·컨테이너를 바꾸지 않고 결과는 입력 원소 참조다', () => {
    const container = bag({ shotscur: 1 })
    const inventory = [container, SWORD, SHIELD]
    const snapshot = structuredClone(inventory)

    const outcome = planPutAll(input({ inventory }))

    expect(inventory).toEqual(snapshot)
    expect(container.shotscur).toBe(1)
    expect(outcome.kind === 'put' && outcome.put[0]).toBe(SWORD)
  })
})
