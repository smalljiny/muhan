import { describe, it, expect, beforeEach, vi } from 'vitest'
import { createMarkObjectDirty } from '../save/markObjectDirty.js'
import { createMarkObjectDeleted } from '../save/markObjectDeleted.js'
import { makeObjectInstance } from '../items/objectFixtures.testutil.js'
import {
  BOOK_INSTANCE_ID,
  CHAR,
  buildHarness,
  enterSession,
  expectNoSilentFallback,
  expireGrace,
  type Harness,
} from './reconnectRevert.testutil.js'

/**
 * 재접속 인벤 적재의 미영속 objects 반영(D15) — 엔트리 해제 뒤 flush 전 재진입.
 *
 * 하네스는 부팅과 같은 형태(실 `SaveEngine` + 번들 위임 + `createLiveWorldWiring`)라, 번들의
 * `peekPendingObjects` 위임이 빠지거나 진입 deps로 넘어가지 않는 조립은 이 층에서 드러난다.
 *
 * 두 케이스 모두 `saveEngine.start()`·tick을 하지 않는다 — 어떤 write도 저장소에 닿지 않은 상태에서
 * 재진입해야 "pending이 저장소를 가린다/보탠다"를 검증한다. 저장소 쪽 대조 앵커를 함께 단언해 vacuous
 * 통과(이미 저장돼서 보이는 것)를 막는다.
 */
const PICKED_ID = 'revert-picked-1'

function liveInventoryIds(h: Harness): string[] {
  return (h.liveRegistry.get(CHAR)?.inventory ?? []).map((o) => o._id)
}

describe('재접속 인벤 적재 — 미영속 objects 반영(D15)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('markObjectDirty한 새 문서는 엔트리 해제 뒤 flush 없이 재진입해도 라이브 인벤에 있다', async () => {
    const h = buildHarness()
    await enterSession(h)
    // 줍기 흉내 — 이 캐릭터 소유의 새 문서를 objects 라우트에 upsert 대기로 둔다.
    createMarkObjectDirty(h.bundle.markDirty)(
      makeObjectInstance({ _id: PICKED_ID, owner: { type: 'character', id: CHAR } }),
    )

    expireGrace(h)
    expect(h.liveRegistry.get(CHAR)).toBeUndefined()
    await enterSession(h)

    // 대조 앵커 — 저장소에는 아직 없다(보이는 것은 pending 덕분이다).
    expect(h.objects.has(PICKED_ID)).toBe(false)
    // 인벤 순서는 이름순이다 — 픽스처 이름 `test-item`(ASCII)이 비법서의 한글 이름보다 앞이다.
    expect(liveInventoryIds(h)).toEqual([PICKED_ID, BOOK_INSTANCE_ID])
    expectNoSilentFallback(h)
  })

  it('저장된 문서에 markObjectDeleted 후 flush 없이 재진입하면 라이브 인벤에 없다', async () => {
    const h = buildHarness()
    await enterSession(h)
    expect(liveInventoryIds(h)).toEqual([BOOK_INSTANCE_ID])
    createMarkObjectDeleted(h.bundle.markDirtyRelocating)(BOOK_INSTANCE_ID)

    expireGrace(h)
    expect(h.liveRegistry.get(CHAR)).toBeUndefined()
    await enterSession(h)

    // 대조 앵커 — 저장소에는 아직 남아 있다(가린 것은 pending 툼스톤이다).
    expect(h.objects.has(BOOK_INSTANCE_ID)).toBe(true)
    expect(liveInventoryIds(h)).toEqual([])
    expectNoSilentFallback(h)
  })
})
