/**
 * group/followRegistry — 라이브 추종 저장소. 원본 creature의 `following`(대장 포인터)과 `first_fol`(따르는 사람
 * 연결 리스트, mstruct.h)을 캐릭터 id 두 Map으로 옮긴다.
 *
 * - 저장하지 않는다. 원본도 플레이어를 읽을 때 두 포인터를 0으로 초기화한다. 캐릭터 문서나 라이브 엔트리에
 *   필드를 더하지 않고 이 저장소 하나가 관계를 갖는다(follow-group-commands 스펙 D1).
 * - 라이브 가변 저장소다. 밖으로 나가는 배열은 복사본이다.
 * - 불변식: `leaderOf(f) === l` ⇔ `followersOf(l)`에 `f`가 정확히 한 번 있다. 자기 자신을 따르지 않는다.
 * - 2-순환은 여기서 막지 않는다. `judgeFollow`(followRules.ts)가 거부한다. 3-순환은 원본처럼 허용한다(D3).
 */

/** 그룹 하나 — 대장과 대장의 목록(최근 순). 대장은 `memberIds`에 없다. */
export interface FollowGroup {
  readonly leaderId: string
  readonly memberIds: readonly string[]
}

/** `release`가 끊은 관계. 접속 종료 통지 대상이 된다. */
export interface ReleasedFollow {
  readonly leaderId?: string
  readonly followerIds: readonly string[]
}

export interface FollowRegistry {
  /** 내가 따르는 대장(원본 `following`). 없으면 undefined. */
  leaderOf(id: string): string | undefined
  /** 나를 따르는 사람(원본 `first_fol`), 최근에 따른 사람이 먼저다. */
  followersOf(id: string): readonly string[]
  /** 대장이 있으면 (대장, 대장의 목록), 없으면 (나, 내 목록). 목록이 비면 undefined. */
  groupOf(id: string): FollowGroup | undefined
  /** 옛 대장 목록에서 빼고 새 대장 목록 맨 앞에 넣는다. 자기 자신이면 던진다. */
  follow(followerId: string, leaderId: string): void
  /** 대장 목록에서 빼고 옛 대장 id를 돌려준다. 대장이 없었으면 undefined. */
  unfollow(followerId: string): string | undefined
  /** 접속 종료 — 대장 쪽과 따르는 사람 쪽을 모두 끊고, 끊은 관계를 돌려준다. */
  release(id: string): ReleasedFollow
}

export function createFollowRegistry(): FollowRegistry {
  const leaders = new Map<string, string>()
  const followers = new Map<string, readonly string[]>()

  const followersOf = (id: string): readonly string[] => [...(followers.get(id) ?? [])]

  const unfollow = (followerId: string): string | undefined => {
    const leaderId = leaders.get(followerId)
    if (leaderId === undefined) return undefined
    leaders.delete(followerId)
    const rest = followersOf(leaderId).filter((id) => id !== followerId)
    if (rest.length === 0) followers.delete(leaderId)
    else followers.set(leaderId, rest)
    return leaderId
  }

  return {
    leaderOf: (id) => leaders.get(id),
    followersOf,
    groupOf(id) {
      const leaderId = leaders.get(id) ?? id
      const memberIds = followersOf(leaderId)
      return memberIds.length === 0 ? undefined : { leaderId, memberIds }
    },
    follow(followerId, leaderId) {
      if (followerId === leaderId) {
        throw new Error(`followRegistry: 자기 자신을 따를 수 없다 (${followerId})`)
      }
      unfollow(followerId)
      leaders.set(followerId, leaderId)
      followers.set(leaderId, [followerId, ...followersOf(leaderId)])
    },
    unfollow,
    release(id) {
      const leaderId = unfollow(id)
      const followerIds = followersOf(id)
      for (const followerId of followerIds) leaders.delete(followerId)
      followers.delete(id)
      return { leaderId, followerIds }
    },
  }
}
