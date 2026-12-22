import { describe, expect, it } from 'vitest'
import { createFollowRegistry, type FollowRegistry } from './followRegistry.js'

/**
 * 라이브 추종 저장소(follow-group-commands 스펙 §3.2) — 원본 creature의 following·first_fol(mstruct.h:207-208).
 * 새로 따르는 사람은 목록 맨 앞에 붙는다(command4.c:702-707).
 */

/** [따르는 사람, 대장] 쌍을 순서대로 등록한 저장소. */
function registryWith(...pairs: ReadonlyArray<readonly [string, string]>): FollowRegistry {
  const registry = createFollowRegistry()
  for (const [follower, leader] of pairs) registry.follow(follower, leader)
  return registry
}

describe('createFollowRegistry — follow', () => {
  it('빈 저장소에는 대장도 따르는 사람도 그룹도 없다', () => {
    const registry = createFollowRegistry()
    expect(registry.leaderOf('a')).toBeUndefined()
    expect(registry.followersOf('a')).toEqual([])
    expect(registry.groupOf('a')).toBeUndefined()
  })

  it('따르는 사람 목록은 최근에 따른 사람이 먼저다', () => {
    const registry = registryWith(['a', 'lead'], ['b', 'lead'], ['c', 'lead'])
    expect(registry.followersOf('lead')).toEqual(['c', 'b', 'a'])
    expect(registry.leaderOf('a')).toBe('lead')
  })

  it('다른 대장으로 갈아타면 옛 목록에서 빠지고 새 목록 맨 앞에 온다', () => {
    const registry = registryWith(['a', 'old'], ['b', 'old'], ['c', 'new'], ['a', 'new'])
    expect(registry.followersOf('old')).toEqual(['b'])
    expect(registry.followersOf('new')).toEqual(['a', 'c'])
    expect(registry.leaderOf('a')).toBe('new')
  })

  it('같은 대장을 다시 따르면 중복 없이 맨 앞으로 옮긴다', () => {
    const registry = registryWith(['a', 'lead'], ['b', 'lead'], ['a', 'lead'])
    expect(registry.followersOf('lead')).toEqual(['a', 'b'])
  })

  it('자기 자신을 따르는 등록은 던지고 기존 관계를 바꾸지 않는다', () => {
    const registry = registryWith(['a', 'lead'])
    expect(() => registry.follow('a', 'a')).toThrow()
    expect(registry.leaderOf('a')).toBe('lead')
    expect(registry.followersOf('lead')).toEqual(['a'])
    expect(registry.followersOf('a')).toEqual([])
  })

  it('3-순환(A→B, B→C, C→A) 등록을 허용한다', () => {
    const registry = registryWith(['a', 'b'], ['b', 'c'], ['c', 'a'])
    expect([registry.leaderOf('a'), registry.leaderOf('b'), registry.leaderOf('c')]).toEqual([
      'b',
      'c',
      'a',
    ])
    expect(registry.followersOf('b')).toEqual(['a'])
  })

  it('저장소끼리 상태를 나누지 않는다', () => {
    registryWith(['a', 'lead'])
    expect(createFollowRegistry().leaderOf('a')).toBeUndefined()
  })
})

describe('createFollowRegistry — unfollow', () => {
  it('목록 가운데 사람을 빼고 옛 대장 id를 돌려준다', () => {
    const registry = registryWith(['a', 'lead'], ['b', 'lead'], ['c', 'lead'])
    expect(registry.unfollow('b')).toBe('lead')
    expect(registry.leaderOf('b')).toBeUndefined()
    expect(registry.followersOf('lead')).toEqual(['c', 'a'])
  })

  it('대장이 없으면 undefined를 돌려주고 아무것도 바꾸지 않는다', () => {
    const registry = registryWith(['a', 'lead'])
    expect(registry.unfollow('lead')).toBeUndefined()
    expect(registry.followersOf('lead')).toEqual(['a'])
  })
})

describe('createFollowRegistry — groupOf', () => {
  it('대장과 따르는 사람은 같은 그룹을 본다', () => {
    const registry = registryWith(['a', 'lead'], ['b', 'lead'])
    const group = { leaderId: 'lead', memberIds: ['b', 'a'] }
    expect(registry.groupOf('lead')).toEqual(group)
    expect(registry.groupOf('a')).toEqual(group)
  })

  it('사슬 가운데 사람은 자기 목록이 아니라 대장의 목록을 본다', () => {
    const registry = registryWith(['mid', 'top'], ['low', 'mid'])
    expect(registry.groupOf('mid')).toEqual({ leaderId: 'top', memberIds: ['mid'] })
    expect(registry.groupOf('low')).toEqual({ leaderId: 'mid', memberIds: ['low'] })
  })

  it('마지막 따르는 사람이 떠나면 대장도 혼자라 undefined다', () => {
    const registry = registryWith(['a', 'lead'])
    registry.unfollow('a')
    expect(registry.groupOf('lead')).toBeUndefined()
    expect(registry.groupOf('a')).toBeUndefined()
  })
})

describe('createFollowRegistry — release', () => {
  it('대장 쪽과 따르는 사람 쪽을 모두 끊고 끊은 관계를 돌려준다', () => {
    const registry = registryWith(['mid', 'top'], ['x', 'top'], ['a', 'mid'], ['b', 'mid'])
    expect(registry.release('mid')).toEqual({ leaderId: 'top', followerIds: ['b', 'a'] })
    expect(registry.followersOf('top')).toEqual(['x'])
    expect(registry.followersOf('mid')).toEqual([])
    expect([registry.leaderOf('mid'), registry.leaderOf('a'), registry.leaderOf('b')]).toEqual([
      undefined,
      undefined,
      undefined,
    ])
  })

  it('관계가 없는 사람은 빈 결과다', () => {
    const released = createFollowRegistry().release('a')
    expect(released.leaderId).toBeUndefined()
    expect(released.followerIds).toEqual([])
  })
})

describe('createFollowRegistry — 반환 배열', () => {
  it('돌려준 배열을 바꿔도 저장소에 영향이 없다', () => {
    const registry = registryWith(['a', 'lead'], ['b', 'lead'])
    ;(registry.followersOf('lead') as string[]).push('침입')
    ;(registry.groupOf('a')!.memberIds as string[]).length = 0
    expect(registry.followersOf('lead')).toEqual(['b', 'a'])
  })
})
