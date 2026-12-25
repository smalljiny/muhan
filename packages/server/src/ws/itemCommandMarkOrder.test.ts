import { describe, it, expect } from 'vitest'
import type { ClientCommand, ItemInstance, ObjectInstance } from 'shared'
import { DirtyTracker } from '../save/dirtyTracker.js'
import { createMarkObjectDeleted } from '../save/markObjectDeleted.js'
import { makeObjectInstance } from '../items/objectFixtures.testutil.js'
import { CONTAINER, MONEY } from '../items/taxonomy.js'
import { OCONTN } from '../world/hexFlags.js'
import { flagsHex, makeItem, NO_FLAGS } from '../world/roomFixtures.testutil.js'
import { normalizeHandlerEvents } from './router.js'
import { assembleItemCommandDeps, type ItemCommandDeps } from './itemCommandDeps.js'
import { createGetHandler } from './handlers/get.js'
import { createPutHandler } from './handlers/put.js'
import { createTakeHandler } from './handlers/take.js'
import { ACTOR, ACTOR_ID, setupItemHandler } from './handlers/itemHandler.testutil.js'

/**
 * 같은 flush 창의 마킹 순서(D8 "더하는 쪽 먼저, 지우는 쪽 나중") — 실제 `DirtyTracker`로 write 시도 순서를 본다.
 *
 * 일반 markDirty는 이미 대기 중인 키의 자리를 유지한다. 줍기로 마킹된 컨테이너 키가 앞자리에 남은 채 꺼내기가
 * 그 컨테이너를 "빠지는 쪽"으로 다시 마킹하면, 빈 컨테이너 write가 꺼낸 새 문서(또는 소지금)보다 먼저 나가 그
 * 사이 중단 시 물건이 어디에도 없다. 빠지는 쪽 컨테이너 갱신은 꼬리 이동 seam으로 마킹해 더하는 쪽 뒤로 보낸다.
 *
 * 마지막 describe는 명령 하나 단위 보장의 **경계**를 고정한다 — 같은 flush에서 넣기 → 꺼내기로 한 물건이 새
 * `_id`로 돌아오면 앞 명령의 툼스톤이 뒤 명령의 새 문서보다 먼저다(save-policy.md #224 D8 잔여 위험).
 */

const DAGGER_ID = '650000000000000000000ddd'
/** 픽스처 `newObjectId` 발급 순서 — 주운 보따리, 꺼낸 단검. */
const BAG_DOC_ID = '650000000000000000000001'
const TAKEN_ID = '650000000000000000000002'

function dagger(): ObjectInstance {
  return makeObjectInstance({ _id: DAGGER_ID, name: '단검', keys: ['단검'], weight: 1 })
}

function floorBag(contains: ItemInstance[] = []): ItemInstance {
  return makeItem('i-bag', '보따리', flagsHex(OCONTN), contains, {
    type: CONTAINER,
    weight: 1,
    shotsmax: 5,
    shotscur: contains.length,
  })
}

function floorDagger(): ItemInstance {
  return makeItem('i-bag:0', '단검', NO_FLAGS, [], { type: 1, weight: 1, value: 10 })
}

function floorCoins(): ItemInstance {
  return makeItem('i-bag:1', '30냥', NO_FLAGS, [], { type: MONEY, value: 30 })
}

interface SetupOptions {
  readonly inventory?: readonly ObjectInstance[]
  readonly bagContents?: ItemInstance[]
}

/** 픽스처 레지스트리·방에 실제 tracker로 마킹하는 seam을 조립한다(wiring과 같은 seam 구성). */
function setup(options: SetupOptions = {}): { deps: ItemCommandDeps; tracker: DirtyTracker } {
  const tracker = new DirtyTracker()
  const markDirty = (c: string, i: string, s: unknown): void => tracker.markDirty(c, i, s)
  const markDirtyRelocating = (c: string, i: string, s: unknown): void =>
    tracker.markDirtyRelocating(c, i, s)
  const { deps: base } = setupItemHandler({
    inventory: options.inventory ?? [],
    room: { items: [floorBag(options.bagContents)] },
  })
  const deps = assembleItemCommandDeps(
    {
      liveRegistry: base.liveRegistry,
      now: base.now,
      logger: base.logger,
      markDirty,
      markDirtyRelocating,
    },
    {
      ...base,
      markCharacterDirty: (id, character) => markDirty('characters', id, character),
      markObjectDeleted: createMarkObjectDeleted(markDirtyRelocating),
    },
  )
  // 픽스처 `_id` 발급기를 그대로 쓴다 — 기대 id를 고정하려고.
  return { deps: { ...deps, newObjectId: base.newObjectId }, tracker }
}

function run(deps: ItemCommandDeps, command: ClientCommand): void {
  const handlers = [createGetHandler(deps), createPutHandler(deps), createTakeHandler(deps)]
  for (const handler of handlers) {
    const result = handler(command, ACTOR)
    if (result === undefined) continue
    expect(normalizeHandlerEvents(result).map((event) => event.type)).not.toContain('error')
    return
  }
  throw new Error(`처리기 없음: ${command.type}`)
}

/** checkout 순서의 `종류:id` — objects 툼스톤은 delete, 그 밖은 upsert(characters는 컬렉션 이름). */
function writeOrder(tracker: DirtyTracker): string[] {
  return tracker.checkout().map((entry) => {
    if (entry.collection !== 'objects') return `${entry.collection}:${entry.id}`
    const deleted =
      typeof entry.snapshot === 'object' &&
      entry.snapshot !== null &&
      'deleted' in entry.snapshot &&
      entry.snapshot.deleted === true
    return `${deleted ? 'delete' : 'upsert'}:${entry.id}`
  })
}

const GET_BAG: ClientCommand = { type: 'item:get', target: '보따리' }
const PUT_DAGGER: ClientCommand = { type: 'item:put', target: '단검', containerTarget: '보따리' }
const TAKE_DAGGER: ClientCommand = { type: 'item:take', target: '단검', containerTarget: '보따리' }
const TAKE_ALL: ClientCommand = { type: 'item:take', all: true, containerTarget: '보따리' }

describe('아이템 명령 마킹 순서 — 줍기 → 꺼내기(같은 flush)', () => {
  it('내용물이 든 보따리를 줍고 꺼내면 새 문서가 빈 컨테이너 write보다 먼저다', () => {
    const { deps, tracker } = setup({ bagContents: [floorDagger()] })

    run(deps, GET_BAG)
    run(deps, TAKE_DAGGER)

    expect(writeOrder(tracker)).toEqual([`upsert:${TAKEN_ID}`, `upsert:${BAG_DOC_ID}`])
  })

  it('`모두` 꺼내기도 새 문서가 빈 컨테이너 write보다 먼저다', () => {
    const { deps, tracker } = setup({ bagContents: [floorDagger()] })

    run(deps, GET_BAG)
    run(deps, TAKE_ALL)

    expect(writeOrder(tracker)).toEqual([`upsert:${TAKEN_ID}`, `upsert:${BAG_DOC_ID}`])
  })

  it('금화를 꺼내면 소지금(캐릭터) write가 빈 컨테이너 write보다 먼저다', () => {
    const { deps, tracker } = setup({ bagContents: [floorCoins()] })

    run(deps, GET_BAG)
    run(deps, { type: 'item:take', target: '30냥', containerTarget: '보따리' })

    expect(writeOrder(tracker)).toEqual([`characters:${ACTOR_ID}`, `upsert:${BAG_DOC_ID}`])
  })
})

describe('아이템 명령 마킹 순서 — 줍기 → 넣기 → 꺼내기(같은 flush, 보장 경계)', () => {
  it('꺼낸 새 문서가 컨테이너 write보다 먼저이고, 앞 명령(넣기)의 툼스톤은 그보다 앞이다', () => {
    const { deps, tracker } = setup({ inventory: [dagger()] })

    run(deps, GET_BAG)
    run(deps, PUT_DAGGER)
    run(deps, TAKE_DAGGER)

    expect(writeOrder(tracker)).toEqual([
      `delete:${DAGGER_ID}`,
      `upsert:${TAKEN_ID}`,
      `upsert:${BAG_DOC_ID}`,
    ])
  })

  it('`모두` 꺼내기도 같은 순서다', () => {
    const { deps, tracker } = setup({ inventory: [dagger()] })

    run(deps, GET_BAG)
    run(deps, PUT_DAGGER)
    run(deps, TAKE_ALL)

    expect(writeOrder(tracker)).toEqual([
      `delete:${DAGGER_ID}`,
      `upsert:${TAKEN_ID}`,
      `upsert:${BAG_DOC_ID}`,
    ])
  })
})
