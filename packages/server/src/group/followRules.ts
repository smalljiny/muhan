import { matchTarget, normalizeChatText } from 'shared'
import { CARETAKER } from '../combat/constants.js'
import type { FollowGroup } from './followRegistry.js'

/**
 * group/followRules — 따라·내보내·그룹·그룹말의 순수 판정. 원본 follow·lose·group(command4.c:626-871)과
 * gtalk(command10.c:244-318)의 판정 순서만 옮긴다. 은신 해제·대상 해석·저장소 변경·송신·문구는 핸들러가 한다.
 * 입력을 바꾸지 않고 난수·시계를 쓰지 않는다. 표시 F·L·R·G 번호는 follow-group-commands 스펙 §1.1이다.
 */

export interface FollowInput {
  readonly selfId: string
  /** 해석한 대상. 방에서 찾지 못했으면 undefined, `나`면 selfId다. */
  readonly targetId: string | undefined
  readonly leaderOfSelf: string | undefined
  readonly leaderOfTarget: string | undefined
  /** 대상의 PMALES. 성별 미설정은 false다(원본처럼 `그녀`). */
  readonly targetIsMale: boolean
}

export type FollowDecision =
  | { readonly kind: 'not-here' }
  | { readonly kind: 'self-alone' }
  | { readonly kind: 'already-following-you'; readonly pronoun: '그' | '그녀' }
  | { readonly kind: 'unfollow-only'; readonly previousLeaderId: string }
  | {
      readonly kind: 'follow'
      readonly previousLeaderId: string | undefined
      readonly leaderId: string
    }

/** 따라 판정(F4~F9). 직접 2-순환만 막고 3-순환은 허용한다(D3). */
export function judgeFollow(input: FollowInput): FollowDecision {
  const { selfId, targetId, leaderOfSelf, leaderOfTarget, targetIsMale } = input
  // F4 command4.c:652
  if (targetId === undefined) return { kind: 'not-here' }
  if (targetId === selfId) {
    // F5 command4.c:657, F7+F8 command4.c:668-692(`나 따라`는 해제만)
    return leaderOfSelf === undefined
      ? { kind: 'self-alone' }
      : { kind: 'unfollow-only', previousLeaderId: leaderOfSelf }
  }
  // F6 command4.c:662 — 옛 대장 해제보다 먼저라 거부하면 관계가 그대로다.
  if (leaderOfTarget === selfId) {
    return { kind: 'already-following-you', pronoun: targetIsMale ? '그' : '그녀' }
  }
  // F7? + F9 command4.c:668-707 — 같은 대장이어도 해제 뒤 다시 등록한다.
  return { kind: 'follow', previousLeaderId: leaderOfSelf, leaderId: targetId }
}

export interface LoseInput {
  /** 이름 인자가 있었는가. 없으면 내 대장을 떠난다. */
  readonly hasTarget: boolean
  readonly leaderOfSelf: string | undefined
  /** 나를 따르는 사람 목록에서 찾은 사람(`resolveFollowerByName`). */
  readonly matchedFollowerId: string | undefined
}

export type LoseDecision =
  | { readonly kind: 'not-following' }
  | { readonly kind: 'quit'; readonly leaderId: string }
  | { readonly kind: 'not-follower' }
  | { readonly kind: 'expel'; readonly followerId: string }

/**
 * 내보내 판정(L1~L6). L5(목록과 포인터가 어긋날 때의 방어, command4.c:778)는 저장소 불변식이 막아 L4와
 * 한 갈래다. L8 방 통지는 원본에서도 아무에게도 가지 않아 결과에 두지 않는다(D8).
 */
export function judgeLose(input: LoseInput): LoseDecision {
  const { hasTarget, leaderOfSelf, matchedFollowerId } = input
  if (!hasTarget) {
    // L1 command4.c:740, L2 command4.c:745
    return leaderOfSelf === undefined
      ? { kind: 'not-following' }
      : { kind: 'quit', leaderId: leaderOfSelf }
  }
  // L4 command4.c:773, L6 command4.c:783
  return matchedFollowerId === undefined
    ? { kind: 'not-follower' }
    : { kind: 'expel', followerId: matchedFollowerId }
}

export interface FollowerCandidate {
  readonly id: string
  readonly name: string
  /** 그 사람의 PINVIS. */
  readonly invisible: boolean
}

/**
 * 따르는 사람을 이름(접두·서수)으로 찾는다(L4, command4.c:770의 find_crt). 순서는 받은 목록 그대로 최근 순이다.
 * 관찰자에게 PDINVI가 없으면 투명한 사람을 매칭 전에 빼서 서수를 차지하지 않게 한다(creature.c:44-47).
 * 원본이 함께 빼는 DM 투명(class 10 이상 + PDMINV, creature.c:39-42) 후보는 여기서 빼지 않는다 — 켜는 명령이
 * 없어 방 플레이어 이름 해석(roomTargetResolvers.ts)과 함께 #129가 맡는다.
 */
export function resolveFollowerByName<T extends FollowerCandidate>(
  followers: readonly T[],
  query: string,
  ordinal: number | undefined,
  observerDetectsInvisible: boolean,
): T | undefined {
  const visible = followers.filter((f) => observerDetectsInvisible || !f.invisible)
  return matchTarget(visible, query, ordinal)
}

export interface GroupListMember {
  readonly id: string
  /** 그 사람의 PDMINV. */
  readonly dmInvisible: boolean
}

export type GroupListDecision =
  | { readonly kind: 'none' }
  | { readonly kind: 'list'; readonly leaderId: string; readonly memberIds: readonly string[] }

/** 그룹 목록 판정(R1·R3·R4). `members`는 대장을 뺀 그룹원을 최근 순으로 받는다. */
export function judgeGroupList(
  group: FollowGroup | undefined,
  members: readonly GroupListMember[],
): GroupListDecision {
  // R1 command4.c:840
  if (group === undefined) return { kind: 'none' }
  // R3 command4.c:852, R4 command4.c:861
  const memberIds = members.filter((m) => !m.dmInvisible).map((m) => m.id)
  if (memberIds.length === 0) return { kind: 'none' }
  return { kind: 'list', leaderId: group.leaderId, memberIds }
}

export interface GroupSayPerson {
  readonly id: string
  /** 거부 문구에 쓰는 이름. 원본 `%s`라 가리지 않는다. */
  readonly name: string
  /** 이야기 듣기 거부(PIGNOR). */
  readonly noTells: boolean
  /** 그 사람의 PDMINV. */
  readonly dmInvisible: boolean
}

export interface GroupSayInput {
  readonly group: FollowGroup | undefined
  readonly sender: { readonly id: string; readonly class: number }
  /** 정규화 전 본문. */
  readonly text: string
  /** 화자의 PSILNC. */
  readonly silenced: boolean
  /** 대장을 뺀 그룹원, 최근 순. 화자가 따르는 사람이면 화자도 들어 있다. */
  readonly members: readonly GroupSayPerson[]
  /** 대장. 그룹이 없으면 원본처럼 화자 자신을 넘긴다(command10.c:262). */
  readonly leader: GroupSayPerson
}

export interface GroupSayRefusal {
  readonly name: string
  /** 대장이면 문구에 `님`이 붙는다(G6). */
  readonly leader: boolean
}

export type GroupSayPlan =
  | { readonly kind: 'none' }
  | { readonly kind: 'empty' }
  | { readonly kind: 'silenced' }
  | {
      readonly kind: 'deliver'
      readonly recipients: readonly string[]
      readonly refusals: readonly GroupSayRefusal[]
    }

/**
 * 그룹말 전달 계획(G1~G6). 수신자는 그룹원 목록 순서, 그다음 대장이며 화자는 늘 받는다.
 *
 * 원본과 다른 점(D9): 원본은 중괄호가 빠져(command10.c:288-292·:306-310) 듣기 거부한 사람에게도 전달한다.
 * 포트는 전달하지 않고 `refusals`에만 담는다. PDMINV 그룹원뿐인 그룹(G5, command10.c:297)은 전달 전에 거부한다.
 */
export function planGroupSay(input: GroupSayInput): GroupSayPlan {
  const { group, sender, text, silenced, members, leader } = input
  // G1 command10.c:266 → G2 command10.c:273 → G3 command10.c:277 → G5 command10.c:297
  if (group === undefined) return { kind: 'none' }
  if (normalizeChatText(text) === '') return { kind: 'empty' }
  if (silenced) return { kind: 'silenced' }
  if (members.every((m) => m.dmInvisible)) return { kind: 'none' }

  // G4 command10.c:285-286, G6 command10.c:303-304
  const refuses = (person: GroupSayPerson): boolean =>
    person.id !== sender.id && person.noTells && sender.class < CARETAKER && !person.dmInvisible
  const people = [...members, leader]
  return {
    kind: 'deliver',
    recipients: people.filter((p) => !refuses(p)).map((p) => p.id),
    refusals: people.filter(refuses).map((p) => ({ name: p.name, leader: p.id === leader.id })),
  }
}
