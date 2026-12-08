import { describe, it, expect, vi } from 'vitest'
import { ZodError } from 'zod'
import type { ObjectInstance } from 'shared'
import { createMarkObjectDirty } from './markObjectDirty.js'
import type { RawMarkDirty } from './markObjectDeleted.js'
import { makeObjectInstance } from '../items/objectFixtures.testutil.js'

/**
 * markObjectDirty — objects 라우트 문서(upsert) 마킹의 단일 계약 지점.
 *
 * 세 가지를 고정한다: (a) collection 리터럴이 `objects`이고 id가 문서 `_id`다,
 * (b) 스냅샷은 스키마 검증으로 새로 만든 값이라 라이브 객체(중첩 `contains` 포함)를 별칭하지 않는다,
 * (c) `_id` 형태 가드와 스키마 검증이 markDirty에 도달하기 전에 잘못된 입력을 막는다.
 */

function harness() {
  const markDirty = vi.fn<RawMarkDirty>()
  const markObjectDirty = createMarkObjectDirty(markDirty)
  return { markDirty, markObjectDirty }
}

/** 내용물 1건을 가진 비법서 문서 — 중첩 별칭 검사용. */
function bookWithContents(): ObjectInstance {
  const {
    _id: _omit,
    owner: _o,
    slot: _s,
    equipped: _e,
    schemaVersion: _v,
    objnum: _n,
    ...props
  } = makeObjectInstance()
  return makeObjectInstance({ _id: 'obj-9', contains: [{ ...props, name: 'inner', contains: [] }] })
}

describe('createMarkObjectDirty', () => {
  it("collection 'objects', id는 문서 _id로 1회 위임하고 스냅샷은 같은 값이다", () => {
    const h = harness()
    const doc = bookWithContents()

    h.markObjectDirty(doc)

    expect(h.markDirty).toHaveBeenCalledTimes(1)
    expect(h.markDirty).toHaveBeenCalledWith('objects', 'obj-9', doc)
  })

  it('스냅샷은 라이브 문서·중첩 contains와 다른 참조다(라이브 참조 금지)', () => {
    const h = harness()
    const doc = bookWithContents()

    h.markObjectDirty(doc)

    const snapshot = h.markDirty.mock.calls[0]?.[2] as ObjectInstance
    expect(snapshot).not.toBe(doc)
    expect(snapshot.contains).not.toBe(doc.contains)
    expect(snapshot.contains[0]).not.toBe(doc.contains[0])
    expect(snapshot.owner).not.toBe(doc.owner)
  })

  it('마킹 뒤 라이브 문서를 바꿔도 마킹된 스냅샷은 그대로다', () => {
    const h = harness()
    const doc = bookWithContents()

    h.markObjectDirty(doc)
    const live = doc as { shotscur: number }
    live.shotscur = 77

    const snapshot = h.markDirty.mock.calls[0]?.[2] as ObjectInstance
    expect(snapshot.shotscur).toBe(0)
  })

  it.each<[string, unknown]>([
    ['빈 문자열', ''],
    ['연산자 객체', { $ne: '' }],
    ['undefined', undefined],
  ])('_id가 %s이면 거부하고 markDirty에 도달시키지 않는다', (_label, badId) => {
    const h = harness()
    const doc = { ...makeObjectInstance(), _id: badId } as unknown as ObjectInstance

    expect(() => h.markObjectDirty(doc)).toThrow()
    expect(h.markDirty).not.toHaveBeenCalled()
  })

  it('스키마를 통과하지 못한 문서는 ZodError로 거부하고 markDirty에 도달시키지 않는다', () => {
    const h = harness()

    expect(() => h.markObjectDirty(makeObjectInstance({ type: 99 }))).toThrow(ZodError)
    expect(h.markDirty).not.toHaveBeenCalled()
  })
})
