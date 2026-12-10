import { describe, it, expect } from 'vitest'
import type { ContainedObject, ObjectInstance } from 'shared'
import { DM } from '../combat/constants.js'
import { OINVIS, PDINVI } from '../world/hexFlags.js'
import { flagsHex, NO_FLAGS, roomFlags } from '../world/roomFixtures.testutil.js'
import { makeObjectInstance } from './objectFixtures.testutil.js'
import { ONEWEV } from './flags.js'
import { RDUMPR } from '../world/roomFlags.js'
import { resolveDrop, resolveDropGold, type DropInput, type DropSelector } from './drop.js'

/**
 * 버리기 판정 게이트 표 테스트 — 오라클 `drop`(command2.c:1296-1340)의 행마다 앞 게이트를 통과하는 입력으로
 * 그 행의 결과를 고정한다(다층 guard 원칙).
 */

const PLAYER = DM - 1
const SEER_FLAGS = flagsHex(PDINVI)

/** 버릴 기본 물건 — 미착용·플래그 없음·퀘스트 없음. */
function sword(overrides: Partial<ObjectInstance> = {}): ObjectInstance {
  return makeObjectInstance({ _id: 'obj-sword', name: '장검', keys: ['검'], ...overrides })
}

/** 내장 내용물 — 소유 필드가 없다. */
function content(overrides: Partial<ContainedObject> = {}): ContainedObject {
  const { _id, owner, slot, equipped, schemaVersion, objnum, ...props } = makeObjectInstance({
    name: '사과',
  })
  void [_id, owner, slot, equipped, schemaVersion, objnum]
  return { ...props, ...overrides }
}

const BY_NAME: DropSelector = { kind: 'name', query: '장검' }

function input(overrides: Partial<DropInput> = {}): DropInput {
  return {
    inventory: [sword()],
    selector: BY_NAME,
    observerFlags: NO_FLAGS,
    observerClass: PLAYER,
    roomFlags: roomFlags(),
    ...overrides,
  }
}

describe('resolveDrop — 1행 not-found (command2.c:1296-1301)', () => {
  it('소지품에 없으면 not-found', () => {
    expect(resolveDrop(input({ inventory: [] }))).toEqual({ kind: 'not-found' })
  })

  it('착용품만 이름이 일치하면 not-found — 착용품은 대상이 아니다(first_obj)', () => {
    const worn = sword({ equipped: true, slot: 0 })
    expect(resolveDrop(input({ inventory: [worn] }))).toEqual({ kind: 'not-found' })
  })

  it('OINVIS 소지품을 PDINVI 없는 관찰자가 이름으로 지목하면 not-found', () => {
    const hidden = sword({ flags: flagsHex(OINVIS) })
    expect(resolveDrop(input({ inventory: [hidden] }))).toEqual({ kind: 'not-found' })
  })

  it('OINVIS 소지품도 PDINVI 관찰자는 이름으로 지목한다', () => {
    const hidden = sword({ flags: flagsHex(OINVIS) })
    const outcome = resolveDrop(input({ inventory: [hidden], observerFlags: SEER_FLAGS }))
    expect(outcome).toEqual({ kind: 'drop', object: hidden, sacrifice: false })
  })

  it('id 지목은 미착용 소지품 _id로 찾고 가시성 게이트가 없다', () => {
    const hidden = sword({ flags: flagsHex(OINVIS) })
    const outcome = resolveDrop(
      input({ inventory: [hidden], selector: { kind: 'object', objectId: 'obj-sword' } }),
    )
    expect(outcome).toEqual({ kind: 'drop', object: hidden, sacrifice: false })
  })

  it('id 지목이 착용품이거나 없는 id면 not-found', () => {
    const worn = sword({ equipped: true, slot: 0 })
    expect(
      resolveDrop(
        input({ inventory: [worn], selector: { kind: 'object', objectId: 'obj-sword' } }),
      ),
    ).toEqual({ kind: 'not-found' })
    expect(resolveDrop(input({ selector: { kind: 'object', objectId: 'obj-none' } }))).toEqual({
      kind: 'not-found',
    })
  })

  it('이름 서수는 미착용 후보 안에서 센다', () => {
    const first = sword({ _id: 'obj-a' })
    const second = sword({ _id: 'obj-b' })
    const outcome = resolveDrop(
      input({ inventory: [first, second], selector: { kind: 'name', query: '검', ordinal: 2 } }),
    )
    expect(outcome).toEqual({ kind: 'drop', object: second, sacrifice: false })
  })
})

describe('resolveDrop — 2행 quest (command2.c:1305)', () => {
  it('questnum이 있고 class<DM이면 quest', () => {
    expect(resolveDrop(input({ inventory: [sword({ questnum: 3 })] }))).toEqual({ kind: 'quest' })
  })

  it('DM이면 통과한다', () => {
    const quest = sword({ questnum: 3 })
    expect(resolveDrop(input({ inventory: [quest], observerClass: DM }))).toEqual({
      kind: 'drop',
      object: quest,
      sacrifice: false,
    })
  })

  it('퀘스트와 ONEWEV가 함께면 quest가 이긴다', () => {
    const both = sword({ questnum: 3, flags: flagsHex(ONEWEV) })
    expect(resolveDrop(input({ inventory: [both] }))).toEqual({ kind: 'quest' })
  })
})

describe('resolveDrop — 3행 event (command2.c:1309)', () => {
  it('ONEWEV이고 class<DM이면 event', () => {
    const event = sword({ flags: flagsHex(ONEWEV) })
    expect(resolveDrop(input({ inventory: [event] }))).toEqual({ kind: 'event' })
  })

  it('DM이면 통과한다', () => {
    const event = sword({ flags: flagsHex(ONEWEV) })
    expect(resolveDrop(input({ inventory: [event], observerClass: DM })).kind).toBe('drop')
  })

  it('자기 자신이 ONEWEV면 내용물보다 먼저 걸린다', () => {
    const bag = sword({ flags: flagsHex(ONEWEV), contains: [content({ questnum: 1 })] })
    expect(resolveDrop(input({ inventory: [bag] }))).toEqual({ kind: 'event' })
  })
})

describe('resolveDrop — 4행 내용물 잠금 (command2.c:1313-1324)', () => {
  it('내용물에 퀘스트 아이템이 있으면 contents-quest', () => {
    const bag = sword({ contains: [content({ questnum: 2 })] })
    expect(resolveDrop(input({ inventory: [bag] }))).toEqual({ kind: 'contents-quest' })
  })

  it('내용물에 ONEWEV가 있으면 contents-event', () => {
    const bag = sword({ contains: [content({ flags: flagsHex(ONEWEV) })] })
    expect(resolveDrop(input({ inventory: [bag] }))).toEqual({ kind: 'contents-event' })
  })

  it('내용물을 앞에서부터 보고 각 항목은 퀘스트 → ONEWEV 순이다', () => {
    const eventFirst = sword({
      contains: [content({ flags: flagsHex(ONEWEV) }), content({ questnum: 2 })],
    })
    expect(resolveDrop(input({ inventory: [eventFirst] }))).toEqual({ kind: 'contents-event' })
    const both = sword({ contains: [content({ questnum: 2, flags: flagsHex(ONEWEV) })] })
    expect(resolveDrop(input({ inventory: [both] }))).toEqual({ kind: 'contents-quest' })
  })

  it('DM이면 내용물 잠금을 통과한다', () => {
    const bag = sword({ contains: [content({ questnum: 2, flags: flagsHex(ONEWEV) })] })
    expect(resolveDrop(input({ inventory: [bag], observerClass: DM })).kind).toBe('drop')
  })

  it('내용물은 한 단계만 본다 — 손자 항목의 퀘스트는 막지 않는다', () => {
    const nested = content({ contains: [content({ questnum: 2 })] })
    const bag = sword({ contains: [nested] })
    expect(resolveDrop(input({ inventory: [bag] })).kind).toBe('drop')
  })
})

describe('resolveDrop — 5행 통과와 제물 방 (command2.c:1326-1340)', () => {
  it('일반 방이면 sacrifice:false로 그 소지품 참조를 돌려준다', () => {
    const item = sword()
    const outcome = resolveDrop(input({ inventory: [item] }))
    expect(outcome).toEqual({ kind: 'drop', object: item, sacrifice: false })
    if (outcome.kind === 'drop') expect(outcome.object).toBe(item)
  })

  it('방이 RDUMPR이면 sacrifice:true', () => {
    const outcome = resolveDrop(input({ roomFlags: roomFlags(RDUMPR) }))
    expect(outcome).toMatchObject({ kind: 'drop', sacrifice: true })
  })

  it('제물 방이어도 앞 게이트가 이긴다', () => {
    const quest = sword({ questnum: 1 })
    expect(resolveDrop(input({ inventory: [quest], roomFlags: roomFlags(RDUMPR) }))).toEqual({
      kind: 'quest',
    })
  })

  it('입력 소지품을 변형하지 않는다', () => {
    const inventory = Object.freeze([sword()])
    expect(() => resolveDrop(input({ inventory }))).not.toThrow()
  })
})

describe('resolveDropGold — 오라클 drop_money 게이트(command2.c:1456-1463)', () => {
  it.each([0, -5])('amount %d(<1) → negative', (amount) => {
    expect(resolveDropGold({ gold: 100, amount })).toEqual({ kind: 'negative' })
  })

  it('amount가 소지금보다 크면 insufficient', () => {
    expect(resolveDropGold({ gold: 100, amount: 101 })).toEqual({ kind: 'insufficient' })
  })

  it('amount<1이 소지금 초과보다 먼저다', () => {
    expect(resolveDropGold({ gold: -1, amount: 0 })).toEqual({ kind: 'negative' })
  })

  it('amount가 소지금과 같으면 통과한다', () => {
    expect(resolveDropGold({ gold: 100, amount: 100 })).toEqual({ kind: 'drop', amount: 100 })
  })

  it('amount가 소지금보다 작으면 통과한다', () => {
    expect(resolveDropGold({ gold: 100, amount: 1 })).toEqual({ kind: 'drop', amount: 1 })
  })
})
