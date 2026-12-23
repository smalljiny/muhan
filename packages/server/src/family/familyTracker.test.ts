import { describe, expect, it } from 'vitest'
import { createFamilyTracker } from './familyTracker.js'

/** 소속 추적기 — 캐릭터별 소속 판과 미확인 표시(family-membership-hardening 스펙 §3.1). */

describe('소속 판', () => {
  it('캐릭터마다 따로 오른다', () => {
    const tracker = createFamilyTracker()
    const before = { a: tracker.revisionOf('a'), b: tracker.revisionOf('b') }

    tracker.bumpRevision('a')
    const once = tracker.revisionOf('a')
    tracker.bumpRevision('a')

    expect(once).toBeGreaterThan(before.a)
    expect(tracker.revisionOf('a')).toBeGreaterThan(once)
    expect(tracker.revisionOf('b')).toBe(before.b)
  })

  it('읽기만 해서는 오르지 않는다', () => {
    const tracker = createFamilyTracker()

    expect(tracker.revisionOf('a')).toBe(tracker.revisionOf('a'))
  })
})

describe('미확인 표시', () => {
  it('표시하지 않은 캐릭터는 미확인이 아니다', () => {
    const tracker = createFamilyTracker()

    expect(tracker.isUnverified('a')).toBe(false)
    expect(tracker.unverifiedTokenOf('a')).toBeUndefined()
    expect(tracker.unverifiedIds()).toEqual([])
  })

  it('표시할 때 받은 토큰으로 지운다', () => {
    const tracker = createFamilyTracker()

    const token = tracker.markUnverified('a')
    expect(tracker.isUnverified('a')).toBe(true)
    expect(tracker.unverifiedTokenOf('a')).toBe(token)

    tracker.clearUnverified('a', token)
    expect(tracker.isUnverified('a')).toBe(false)
    expect(tracker.unverifiedTokenOf('a')).toBeUndefined()
  })

  it('다시 배치하면 옛 토큰으로 지워지지 않고 새 토큰으로 지워진다', () => {
    const tracker = createFamilyTracker()
    const old = tracker.markUnverified('a')
    const fresh = tracker.markUnverified('a')

    tracker.clearUnverified('a', old)
    expect(tracker.isUnverified('a')).toBe(true)
    expect(tracker.unverifiedTokenOf('a')).toBe(fresh)

    tracker.clearUnverified('a', fresh)
    expect(tracker.isUnverified('a')).toBe(false)
  })

  it('지운 뒤 다시 배치해도 옛 토큰은 듣지 않는다', () => {
    const tracker = createFamilyTracker()
    const old = tracker.markUnverified('a')
    tracker.clearUnverified('a', old)
    tracker.markUnverified('a')

    tracker.clearUnverified('a', old)

    expect(tracker.isUnverified('a')).toBe(true)
  })

  it('다른 캐릭터의 토큰으로는 지워지지 않는다', () => {
    const tracker = createFamilyTracker()
    tracker.markUnverified('a')
    const other = tracker.markUnverified('b')

    tracker.clearUnverified('a', other)

    expect(tracker.isUnverified('a')).toBe(true)
    expect(tracker.isUnverified('b')).toBe(true)
  })

  it('미확인 캐릭터를 모두 싣고, 돌면서 지워도 받은 목록은 그대로다', () => {
    const tracker = createFamilyTracker()
    const token = tracker.markUnverified('a')
    tracker.markUnverified('b')

    const ids = tracker.unverifiedIds()
    tracker.clearUnverified('a', token)

    expect([...ids].sort()).toEqual(['a', 'b'])
    expect(tracker.unverifiedIds()).toEqual(['b'])
  })

  it('소속 판과 서로 건드리지 않는다', () => {
    const tracker = createFamilyTracker()
    const revision = tracker.revisionOf('a')
    const token = tracker.markUnverified('a')
    expect(tracker.revisionOf('a')).toBe(revision)

    tracker.bumpRevision('a')
    expect(tracker.unverifiedTokenOf('a')).toBe(token)
  })
})
