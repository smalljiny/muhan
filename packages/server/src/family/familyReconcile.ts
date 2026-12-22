import type { Character } from 'shared'
import type { Family, FamilyMembership } from '../repo/familyRepository.js'

/** 소속 정리를 마친 캐릭터의 상태. `member`가 PFAMIL, `applicant`가 PRDFML, `isBoss`가 PFMBOS다. */
export type FamilyStanding =
  | { readonly status: 'none' }
  | { readonly status: 'applicant'; readonly family: Family }
  | {
      readonly status: 'member'
      readonly family: Family
      readonly since: Date
      readonly isBoss: boolean
    }

/**
 * 소속 행과 문서를 판정 입력으로 바꾼다. `family`는 `membership.familyId`로 읽은 문서다. 해체됐거나 문서가
 * 없는 소속은 없는 것으로 본다(`player.c:74-78` — 해체하면 가입자와 신청자를 모두 푼다).
 */
export function familyStanding(
  character: Pick<Character, 'name'>,
  membership: FamilyMembership | null,
  family: Family | null,
): FamilyStanding {
  if (membership === null || family === null || family.dissolved) return { status: 'none' }
  if (membership.status === 'applicant') return { status: 'applicant', family }
  // player.c:79 — strcmp라 대소문자까지 같아야 한다.
  const isBoss = family.bossName === character.name
  return { status: 'member', family, since: membership.since, isBoss }
}

export interface FamilyReconciliation {
  /** 캐릭터 문서의 `family`가 가져야 할 값(PFAMIL). 적용은 호출자가 `setFamily`로 한다. */
  readonly mirror: { readonly id: number } | null
  /** 두목(PFMBOS)인가. 저장하지 않고 매번 계산한다(D4). */
  readonly isBoss: boolean
  /** 소속·신청 행을 지워야 하는가 — 패거리가 해체됐거나 문서가 없다. */
  readonly dropMembership: boolean
}

/**
 * 소속 행과 패거리 문서로 캐릭터 거울과 두목을 다시 계산한다(family-guild-membership 스펙 §3.4,
 * 원본 `player.c:69-82`).
 *
 * 패거리귀환(PFRTUN)은 원본처럼 보지 않는다. 소속 행을 새로 만들 일은 없다 — 두목 행은 운영 CLI가 넣는다.
 */
export function reconcileFamily(
  character: Pick<Character, 'name'>,
  membership: FamilyMembership | null,
  family: Family | null,
): FamilyReconciliation {
  const standing = familyStanding(character, membership, family)
  const member = standing.status === 'member' ? standing : null
  return {
    mirror: member && { id: member.family.id },
    isBoss: member?.isBoss ?? false,
    dropMembership: membership !== null && standing.status === 'none',
  }
}
