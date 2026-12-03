import { describe, it, expect, vi, type Mock } from 'vitest'
import type { ObjectInstance } from 'shared'
import { makeObjectInstance } from '../items/objectFixtures.testutil.js'
import { overlayPendingObjects } from './overlayPendingObjects.js'

/**
 * overlayPendingObjects — 저장소 인벤 위에 objects 라우트의 미영속 스냅샷(문서·툼스톤)을 겹친다(D15).
 *
 * 규칙: 툼스톤 id 제외 · 이 캐릭터 소유 문서 추가·교체 · 다른 owner 문서 제외 · `compareIdBytes` 오름차순.
 * 검증 실패 스냅샷은 error 1건 뒤 그 건만 건너뛴다(진입을 막지 않는다).
 */
const CHAR = 'char-1'

function mine(id: string, overrides: Partial<ObjectInstance> = {}): ObjectInstance {
  return makeObjectInstance({ _id: id, owner: { type: 'character', id: CHAR }, ...overrides })
}

type LogFn = (context: Record<string, unknown>, message: string) => void

function makeLogger(): { warn: Mock<LogFn>; error: Mock<LogFn> } {
  return { warn: vi.fn<LogFn>(), error: vi.fn<LogFn>() }
}

describe('overlayPendingObjects', () => {
  it('pending이 없으면 저장소 인벤을 같은 내용·순서로 돌려준다', () => {
    const stored = [mine('a'), mine('b')]

    expect(overlayPendingObjects(stored, [], CHAR, makeLogger())).toEqual(stored)
  })

  it('툼스톤 id는 저장소 인벤에서 제외한다', () => {
    const stored = [mine('a'), mine('b')]

    const result = overlayPendingObjects(stored, [{ _id: 'a', deleted: true }], CHAR, makeLogger())

    expect(result.map((o) => o._id)).toEqual(['b'])
  })

  it('저장소에 없는 id의 툼스톤은 아무것도 바꾸지 않는다', () => {
    const stored = [mine('a')]

    const result = overlayPendingObjects(stored, [{ _id: 'z', deleted: true }], CHAR, makeLogger())

    expect(result).toEqual(stored)
  })

  it('이 캐릭터 소유 pending 문서는 새 id면 추가한다', () => {
    const stored = [mine('a')]
    const added = mine('b', { name: '새것' })

    const result = overlayPendingObjects(stored, [added], CHAR, makeLogger())

    expect(result).toEqual([mine('a'), added])
  })

  it('이 캐릭터 소유 pending 문서는 같은 id의 저장소 문서를 교체한다', () => {
    const stored = [mine('a', { shotscur: 1 })]
    const latest = mine('a', { shotscur: 7 })

    const result = overlayPendingObjects(stored, [latest], CHAR, makeLogger())

    expect(result).toEqual([latest])
  })

  it('다른 owner의 pending 문서는 제외한다 — 저장소에 같은 id가 있어도 빠진다(소유 이전)', () => {
    const stored = [mine('a'), mine('b')]
    const movedToBank = mine('a', { owner: { type: 'bank', id: CHAR } })
    const otherChar = mine('c', { owner: { type: 'character', id: 'char-2' } })

    const result = overlayPendingObjects(stored, [movedToBank, otherChar], CHAR, makeLogger())

    expect(result.map((o) => o._id)).toEqual(['b'])
  })

  it('결과를 _id의 UTF-8 바이트 오름차순으로 정렬한다(JS 기본 비교와 다른 보충 평면 포함)', () => {
    // '\u{10000}'(F0..)은 UTF-16 코드 단위(D800)로는 '｡'(EF BD A1)보다 앞이지만 바이트로는 뒤다.
    const stored = [mine('b'), mine('｡')]
    const pending = [mine('\u{10000}'), mine('a')]

    const result = overlayPendingObjects(stored, pending, CHAR, makeLogger())

    expect(result.map((o) => o._id)).toEqual(['a', 'b', '｡', '\u{10000}'])
  })

  it('문서도 툼스톤도 아닌 스냅샷은 error 1건 뒤 그 건만 건너뛴다(던지지 않는다)', () => {
    const logger = makeLogger()
    const stored = [mine('a')]
    const good = mine('b')

    const result = overlayPendingObjects(
      stored,
      [{ _id: 'bad', junk: true }, good, null],
      CHAR,
      logger,
    )

    expect(result).toEqual([mine('a'), good])
    expect(logger.error).toHaveBeenCalledTimes(2)
    expect(logger.error.mock.calls[0]?.[0]).toMatchObject({ characterId: CHAR })
  })

  it('입력 배열·pending 스냅샷을 mutate하지 않고 pending과 참조를 공유하지 않는다', () => {
    const stored = [mine('b'), mine('a')]
    const storedCopy = structuredClone(stored)
    const pendingDoc = mine('c')
    const pendingCopy = structuredClone(pendingDoc)

    const result = overlayPendingObjects(stored, [pendingDoc], CHAR, makeLogger())

    expect(stored).toEqual(storedCopy)
    expect(pendingDoc).toEqual(pendingCopy)
    const added = result.find((o) => o._id === 'c')
    expect(added).toEqual(pendingDoc)
    expect(added).not.toBe(pendingDoc)
  })
})
