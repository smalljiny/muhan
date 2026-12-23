/**
 * 소속 추적기(family-membership-hardening 스펙 §3.1) — 서버 메모리에만 두는 두 가지 기억이다.
 *
 * - **소속 판**: 캐릭터별 숫자. 저장소 묶음이 소속 쓰기가 끝날 때마다 올린다. 소속을 읽기 전과 뒤의 판이 같으면
 *   읽은 값이 낡지 않았다. 읽는 중인 정리가 있을 때 지우면 비교가 깨지므로 지우지 않는다. 항목은 많아야
 *   캐릭터 수만큼이다.
 * - **미확인 표시**: 새로 배치됐으나 소속 정리가 아직 성공하지 않은 캐릭터. 배치마다 새 토큰을 주므로, 이전
 *   배치의 늦은 정리가 새 배치의 표시를 지우지 못한다.
 */

/** 배치 하나를 가리키는 값. 같은 캐릭터라도 배치마다 다르다. */
export type PlacementToken = symbol

export interface FamilyTracker {
  /** 지금 소속 판. 쓴 적이 없으면 0이다. */
  revisionOf(characterId: string): number
  bumpRevision(characterId: string): void
  /** 새 배치를 미확인으로 표시한다. 앞 배치의 표시는 덮는다. */
  markUnverified(characterId: string): PlacementToken
  /** 지금 표시의 토큰. 미확인이 아니면 `undefined`다. */
  unverifiedTokenOf(characterId: string): PlacementToken | undefined
  /** 표시가 그 토큰의 것일 때만 지운다. */
  clearUnverified(characterId: string, token: PlacementToken): void
  isUnverified(characterId: string): boolean
  /** 미확인 캐릭터 id의 사본. 접속이 끊긴 사람도 표시를 지우기 전까지 들어 있다. */
  unverifiedIds(): readonly string[]
}

export function createFamilyTracker(): FamilyTracker {
  const revisions = new Map<string, number>()
  const unverified = new Map<string, PlacementToken>()
  const revisionOf = (characterId: string): number => revisions.get(characterId) ?? 0

  return {
    revisionOf,
    bumpRevision: (characterId) => {
      revisions.set(characterId, revisionOf(characterId) + 1)
    },
    markUnverified: (characterId) => {
      const token = Symbol('placement')
      unverified.set(characterId, token)
      return token
    },
    unverifiedTokenOf: (characterId) => unverified.get(characterId),
    clearUnverified: (characterId, token) => {
      if (unverified.get(characterId) === token) unverified.delete(characterId)
    },
    isUnverified: (characterId) => unverified.has(characterId),
    unverifiedIds: () => [...unverified.keys()],
  }
}
