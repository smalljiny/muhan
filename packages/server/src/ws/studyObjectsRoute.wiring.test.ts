import { describe, it, expect, beforeEach, vi } from 'vitest'
import { createMarkObjectDirty } from '../save/markObjectDirty.js'
import {
  BOOK_INSTANCE_ID,
  BOOK_SPELL_NO,
  buildHarness,
  enterSession,
  makeBookInstance,
  storedKnowsSpell,
  studyBook,
} from './reconnectRevert.testutil.js'

/**
 * 부팅 조립 경계에서 학습 저장 순서 — objects 라우트 툼스톤의 꼬리 이동이 경계를 그대로 통과한다.
 *
 * 하네스(`reconnectRevert.testutil.ts`)는 부팅(`index.ts`)과 같은 형태로 조립한다: 실 `SaveEngine`,
 * 메서드마다 화살표로 위임하는 번들(`markDirty`·`markDirtyRelocating`·`peekPending`), 그리고
 * `createLiveWorldWiring`. 하위 층 테스트는 엔진·seam을 직접 엮으므로, 번들 위임이 꼬리 이동을 잃는
 * 조립(예: `markDirtyRelocating`을 `saveEngine.markDirty`로 위임하거나 wiring이 `bundle.markDirty`로
 * 툼스톤 seam을 만드는 경우)은 이 층에서만 드러난다.
 *
 * 시나리오(스펙 §3.7 표 "tracker 대기" 행): 비법서 upsert가 tracker에 먼저 대기하고(줍기 흉내 —
 * flush 전), 그 뒤 학습이 "캐릭터 먼저, 툼스톤 나중"으로 마킹한다. 꼬리 이동이 없으면 objects 키가
 * 최초 삽입 위치(캐릭터 앞)를 유지해 삭제가 캐릭터 write보다 먼저 시도된다.
 */
describe('부팅 조립 경계 — 학습 저장 순서(objects 툼스톤 꼬리 이동)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('비법서 upsert가 tracker 대기일 때 학습하면 character → delete 순으로 쓰고 upsert는 없다', async () => {
    const h = buildHarness()
    await enterSession(h)
    // 줍기 흉내 — 부팅 번들의 markDirty seam으로 비법서 문서를 tracker에 둔다(flush 전).
    createMarkObjectDirty(h.bundle.markDirty)(makeBookInstance())
    expect(h.saveEngine.peekPendingObjects()).toEqual([
      expect.objectContaining({ _id: BOOK_INSTANCE_ID }),
    ])

    const studied = studyBook(h)
    expect(studied).toMatchObject({ type: 'progress:studied', spellNo: BOOK_SPELL_NO })
    await h.saveEngine.shutdown()

    // 어댑터 호출 로그 — 페이크의 저장 동작은 그대로 두고 호출 시점 순번만 읽는다.
    const writes = [
      ...h.characterRepo.updateById.mock.invocationCallOrder.map((n) => [n, 'character'] as const),
      ...h.objectRepo.deleteIfExists.mock.invocationCallOrder.map((n) => [n, 'delete'] as const),
      ...h.objectRepo.upsert.mock.invocationCallOrder.map((n) => [n, 'upsert'] as const),
    ]
      .sort(([a], [b]) => a - b)
      .map(([, route]) => route)
    expect(writes).toEqual(['character', 'delete'])
    expect(h.objectRepo.upsert).not.toHaveBeenCalled()
    expect(h.objectRepo.deleteIfExists).toHaveBeenCalledWith(BOOK_INSTANCE_ID)
    expect(h.saveEngine.peekPendingObjects()).not.toContainEqual(
      expect.objectContaining({ _id: BOOK_INSTANCE_ID }),
    )
    // 대조 앵커 — 두 write가 실제로 저장소에 반영됐다.
    expect(storedKnowsSpell(h)).toBe(true)
    expect(h.objects.has(BOOK_INSTANCE_ID)).toBe(false)
  })
})
