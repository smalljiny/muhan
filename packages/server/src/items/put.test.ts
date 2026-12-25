import { describe, it, expect } from 'vitest'
import type { ObjectInstance } from 'shared'
import { DM } from '../combat/constants.js'
import { OCNDES, OCONTN, OINVIS } from '../world/hexFlags.js'
import { flagsHex, makeItem, makeRoom, NO_FLAGS } from '../world/roomFixtures.testutil.js'
import { makeObjectInstance } from './objectFixtures.testutil.js'
import { ONEWEV } from './flags.js'
import { resolvePut, type PutInput } from './put.js'

/**
 * 넣기 판정 게이트 표 — 오라클 `drop` 2인자 분기(command2.c:1344-1438)의 행마다 앞 게이트를 모두 통과하는
 * 입력으로 그 행의 결과를 고정한다(다층 guard 원칙). 기본 입력은 모든 게이트를 통과하는 일반 넣기다.
 */

const PLAYER = DM - 1
const BAG_FLAGS = flagsHex(OCONTN)

function bag(overrides: Partial<ObjectInstance> = {}): ObjectInstance {
  return makeObjectInstance({
    _id: 'obj-bag',
    name: '자루',
    keys: ['자루'],
    flags: BAG_FLAGS,
    shotsmax: 5,
    shotscur: 0,
    ...overrides,
  })
}

function sword(overrides: Partial<ObjectInstance> = {}): ObjectInstance {
  return makeObjectInstance({ _id: 'obj-sword', name: '장검', keys: ['검'], ...overrides })
}

function input(overrides: Partial<PutInput> = {}): PutInput {
  return {
    inventory: [bag(), sword()],
    room: makeRoom(),
    object: { kind: 'name', query: '장검' },
    container: { kind: 'name', query: '자루' },
    observerFlags: NO_FLAGS,
    observerClass: PLAYER,
    ...overrides,
  }
}

describe('resolvePut — 게이트 순서(command2.c:1344-1438)', () => {
  it('1행 container-not-found — 소지·바닥·착용 어디에도 없다', () => {
    expect(resolvePut(input({ inventory: [sword()] }))).toEqual({ kind: 'container-not-found' })
  })

  it('1행이 3행보다 먼저다 — 물건도 컨테이너도 없으면 container-not-found', () => {
    expect(resolvePut(input({ inventory: [] }))).toEqual({ kind: 'container-not-found' })
  })

  it('2행 not-container — OCONTN이 아니면 거부(1372)', () => {
    const plain = bag({ flags: NO_FLAGS })
    expect(resolvePut(input({ inventory: [plain, sword()] }))).toEqual({ kind: 'not-container' })
  })

  it('2행이 3행보다 먼저다 — 물건이 없어도 not-container', () => {
    expect(resolvePut(input({ inventory: [bag({ flags: NO_FLAGS })] }))).toEqual({
      kind: 'not-container',
    })
  })

  it('3행 object-not-found — 소지품에 넣을 물건이 없다', () => {
    expect(resolvePut(input({ inventory: [bag()] }))).toEqual({ kind: 'object-not-found' })
  })

  it('3행 — 착용품은 넣을 물건 대상이 아니다(first_obj)', () => {
    const worn = sword({ equipped: true, slot: 0 })
    expect(resolvePut(input({ inventory: [bag(), worn] }))).toEqual({ kind: 'object-not-found' })
  })

  it('3행 — OINVIS 물건을 PDINVI 없는 관찰자가 이름으로 지목하면 object-not-found', () => {
    const hidden = sword({ flags: flagsHex(OINVIS) })
    expect(resolvePut(input({ inventory: [bag(), hidden] }))).toEqual({ kind: 'object-not-found' })
  })

  it('4행 self — 같은 소지품을 자기 자신에게 넣을 수 없다(1394)', () => {
    const outcome = resolvePut(input({ object: { kind: 'name', query: '자루' } }))
    expect(outcome).toEqual({ kind: 'self' })
  })

  it('4행 self — id 지목으로 같은 문서를 고르면 self', () => {
    const outcome = resolvePut(
      input({
        object: { kind: 'object', objectId: 'obj-bag' },
        container: { kind: 'object', objectId: 'obj-bag' },
      }),
    )
    expect(outcome).toEqual({ kind: 'self' })
  })

  it('5행 quest — questnum>0·class<DM(1399)', () => {
    const quest = sword({ questnum: 3 })
    expect(resolvePut(input({ inventory: [bag(), quest] }))).toEqual({ kind: 'quest' })
  })

  it('6행 event — ONEWEV·class<DM(1403)', () => {
    const event = sword({ flags: flagsHex(ONEWEV) })
    expect(resolvePut(input({ inventory: [bag(), event] }))).toEqual({ kind: 'event' })
  })

  it('quest와 event가 함께면 quest가 이긴다', () => {
    const both = sword({ questnum: 3, flags: flagsHex(ONEWEV) })
    expect(resolvePut(input({ inventory: [bag(), both] }))).toEqual({ kind: 'quest' })
  })

  it('DM은 quest·event 게이트를 통과한다', () => {
    const both = sword({ questnum: 3, flags: flagsHex(ONEWEV) })
    const outcome = resolvePut(input({ inventory: [bag(), both], observerClass: DM }))
    expect(outcome.kind).toBe('put')
  })

  it('7행 full — shotscur >= shotsmax면 컨테이너 이름을 싣고 거부(1408)', () => {
    const full = bag({ shotscur: 5, shotsmax: 5 })
    expect(resolvePut(input({ inventory: [full, sword()] }))).toEqual({
      kind: 'full',
      containerName: '자루',
    })
  })

  it('7행 full — shotsmax 0인 컨테이너는 늘 가득 찼다', () => {
    const zero = bag({ shotsmax: 0 })
    expect(resolvePut(input({ inventory: [zero, sword()] })).kind).toBe('full')
  })

  it('8행 nested — 넣을 물건이 OCONTN이면 거부(D5 known-divergence, 1413)', () => {
    const pouch = sword({ name: '주머니', keys: [], flags: BAG_FLAGS })
    const outcome = resolvePut(
      input({ inventory: [bag(), pouch], object: { kind: 'name', query: '주머니' } }),
    )
    expect(outcome).toEqual({ kind: 'nested' })
  })

  it('7행이 8행보다 먼저다 — 가득 찬 컨테이너에 컨테이너를 넣으면 full', () => {
    const pouch = sword({ name: '주머니', keys: [], flags: BAG_FLAGS })
    const outcome = resolvePut(
      input({
        inventory: [bag({ shotscur: 5 }), pouch],
        object: { kind: 'name', query: '주머니' },
      }),
    )
    expect(outcome.kind).toBe('full')
  })

  it('9행 destroy — 컨테이너가 OCNDES면 소멸 결과(1417)', () => {
    const devour = bag({ flags: flagsHex(OCONTN, OCNDES) })
    const object = sword()
    expect(resolvePut(input({ inventory: [devour, object] }))).toEqual({
      kind: 'destroy',
      target: { location: 'carried', container: devour },
      object,
    })
  })

  it('9행 — OCNDES여도 가득 차 있으면 full이 먼저다', () => {
    const devour = bag({ flags: flagsHex(OCONTN, OCNDES), shotscur: 5 })
    expect(resolvePut(input({ inventory: [devour, sword()] })).kind).toBe('full')
  })

  it('10행 put — 통과하면 위치·컨테이너·물건 참조를 싣는다', () => {
    const container = bag()
    const object = sword()
    expect(resolvePut(input({ inventory: [container, object] }))).toEqual({
      kind: 'put',
      target: { location: 'carried', container },
      object,
    })
  })

  it('무게 게이트가 없다 — 아주 무거운 물건도 넣는다', () => {
    const heavy = sword({ weight: 1_000_000 })
    expect(resolvePut(input({ inventory: [bag(), heavy] })).kind).toBe('put')
  })

  it('바닥 컨테이너면 location floor', () => {
    const floor = makeItem('i-bag', '자루', BAG_FLAGS, [], { shotsmax: 5 })
    const object = sword()
    const outcome = resolvePut(input({ inventory: [object], room: makeRoom({ items: [floor] }) }))
    expect(outcome).toEqual({
      kind: 'put',
      target: { location: 'floor', container: floor },
      object,
    })
  })

  it('착용 컨테이너면 location worn', () => {
    const worn = bag({ equipped: true, slot: 4 })
    const object = sword()
    expect(resolvePut(input({ inventory: [worn, object] }))).toEqual({
      kind: 'put',
      target: { location: 'worn', container: worn },
      object,
    })
  })

  it('물건 id 지목은 가시성 게이트 없이 미착용 소지품에서 찾는다', () => {
    const hidden = sword({ flags: flagsHex(OINVIS) })
    const outcome = resolvePut(
      input({ inventory: [bag(), hidden], object: { kind: 'object', objectId: 'obj-sword' } }),
    )
    expect(outcome.kind).toBe('put')
  })

  it('입력을 변형하지 않는다', () => {
    const inventory = [bag(), sword()]
    const snapshot = structuredClone(inventory)
    resolvePut(input({ inventory }))
    expect(inventory).toEqual(snapshot)
  })
})
