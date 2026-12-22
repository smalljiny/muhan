import { describe, it, expect } from 'vitest'
import { DirtyTracker } from '../../save/dirtyTracker.js'
import { createMarkObjectDeleted } from '../../save/markObjectDeleted.js'
import { createMarkObjectDirty } from '../../save/markObjectDirty.js'
import {
  carryFor,
  FANG,
  fang,
  FANG_ID,
  ginseng,
  GINSENG_ID,
  NEW_OBJECT_ID,
  REWARD,
  setupTrade,
  TRADE,
  trader,
} from './trade.testutil.js'

/**
 * 교환의 영속 순서(스펙 D6, save-policy D8 "더하는 쪽 먼저, 지우는 쪽 나중") — 실제 `DirtyTracker`로 본다
 * (`incinerateMarkOrder.test.ts` 모양).
 *
 * 보상 문서 upsert를 일반 seam으로 먼저, 내놓은 아이템 툼스톤을 꼬리 이동 seam으로 나중에 마킹한다. 소지품은
 * `object.owner`에서 파생돼 캐릭터 문서는 대기 목록에 오르지 않는다.
 */

/** 첫 교환의 보상(비약)을 받고 이빨을 주는 둘째 교역 몬스터 — 연쇄 교환용. */
const KING = trader({
  instanceId: 'mon-2',
  name: '국왕',
  carry: [REWARD, 0, 0, 0, 0, FANG, 0, 0, 0, 0],
})

function trackedTrade(rewardObjnum?: number) {
  const h = setupTrade({
    inventory: [ginseng(), fang()],
    creatures: [trader(rewardObjnum === undefined ? {} : { carry: carryFor(rewardObjnum) }), KING],
  })
  const tracker = new DirtyTracker()
  const markObjectDirty = createMarkObjectDirty((c, i, s) => tracker.markDirty(c, i, s))
  const markObjectDeleted = createMarkObjectDeleted((c, i, s) =>
    tracker.markDirtyRelocating(c, i, s),
  )
  const run = (command = TRADE) => h.fire(command, { markObjectDirty, markObjectDeleted })
  return { tracker, markObjectDirty, run }
}

/** checkout 순서의 대기 키 전부 — `컬렉션:id:종류`. */
function checkoutOrder(tracker: DirtyTracker): string[] {
  return tracker.checkout().map(({ collection, id, snapshot }) => {
    const deleted = typeof snapshot === 'object' && snapshot !== null && 'deleted' in snapshot
    return `${collection}:${id}:${deleted ? 'delete' : 'upsert'}`
  })
}

/** 둘째 교환의 새 문서 id(일련번호 생성기의 두 번째 값). */
const SECOND_OBJECT_ID = '650000000000000000000002'
const REWARD_UPSERT = `objects:${NEW_OBJECT_ID}:upsert`
const OFFERED_DELETE = `objects:${GINSENG_ID}:delete`

describe('교환 마킹 순서 — 보상 upsert 먼저, 내놓은 툼스톤 나중', () => {
  it('대기 키는 보상 upsert → 내놓은 툼스톤 둘뿐이다(캐릭터 문서 없음)', () => {
    const { tracker, run } = trackedTrade()

    run()

    expect(checkoutOrder(tracker)).toEqual([REWARD_UPSERT, OFFERED_DELETE])
  })

  it('앞 명령이 내놓은 아이템 키를 대기시켜도 툼스톤이 꼬리로 간다', () => {
    const { tracker, markObjectDirty, run } = trackedTrade()
    markObjectDirty(ginseng())
    markObjectDirty(fang())

    run()

    expect(checkoutOrder(tracker)).toEqual([
      `objects:${FANG_ID}:upsert`,
      REWARD_UPSERT,
      OFFERED_DELETE,
    ])
  })

  it('줄 것이 없으면 툼스톤 1건만 대기한다', () => {
    const { tracker, run } = trackedTrade(0)

    run()

    expect(checkoutOrder(tracker)).toEqual([OFFERED_DELETE])
  })
})

describe('교환 마킹 순서 — 같은 flush의 연쇄 교환(보장 경계)', () => {
  it('첫 교환의 툼스톤이 맨 앞이고, 둘째 보상 → 첫 보상 툼스톤 순서다', () => {
    const { tracker, run } = trackedTrade()

    run()
    const second = run({ ...TRADE, target: '비약', trader: '국왕' })
    expect(second.at(-1)).toMatchObject({ type: 'item:traded', rewardName: '이빨' })

    // 보장은 명령 하나 단위다 — 첫 보상의 upsert가 툼스톤으로 바뀌어 꼬리로 가므로, 첫 툼스톤 뒤 중단되면
    // 내놓은 것과 받은 것이 모두 없다. save-policy의 팔아 → 사와 같은 잔여 위험이라 여기서 고치지 않는다.
    expect(checkoutOrder(tracker)).toEqual([
      OFFERED_DELETE,
      `objects:${SECOND_OBJECT_ID}:upsert`,
      `objects:${NEW_OBJECT_ID}:delete`,
    ])
  })
})
