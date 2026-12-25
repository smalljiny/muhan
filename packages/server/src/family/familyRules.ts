import { FAMILY_LEAVE_FEE_MULTIPLIER, FAMILY_SUBSIDY_UNIT } from 'shared'
import { isAddableAmount } from '../economy/moneyService.js'
import type { Family, FamilyMembership } from '../repo/familyRepository.js'
import { toShownBossName, toShownFamilyName } from './familyName.js'
import type { FamilyStanding } from './familyReconcile.js'

/**
 * family/familyRules — 패거리 명령의 순수 판정(family-guild-membership 스펙 §3.5). 원본 family·boss_family·
 * out_family·family_who(command11.c:494-845)와 fm_out·family_member(command12.c:151-336)의 판정 순서만 옮긴다.
 * 저장소 읽기·쓰기, 대상 찾기, 가시성, 송신은 핸들러가 한다. 표시 J·A·L·X·W·M·F 번호는 스펙 §1.1이다.
 *
 * 거부 `kind`는 shared 패거리 문구 표의 키와 같다. 통과 `kind`는 그 표에 없는 이름이다.
 */

/** 목록의 한 줄(J3·F1). 해체한 패거리도 싣고 두목 칸만 비운다. 두 이름은 보내는 이름이다. */
export function familyEntry(family: Family): {
  readonly name: string
  readonly boss: string | null
} {
  return {
    name: toShownFamilyName(family.name),
    boss: family.dissolved ? null : toShownBossName(family.bossName),
  }
}

type JoinRejection = { readonly kind: 'joinAlreadyMember' | 'joinAlreadyApplied' }

export type JoinOpenDecision = JoinRejection | { readonly kind: 'open' }

/** 패거리가입 시작 판정(J1·J2). */
export function judgeJoinOpen(actor: FamilyStanding): JoinOpenDecision {
  // J1 command11.c:505, J2 command11.c:511
  if (actor.status === 'member') return { kind: 'joinAlreadyMember' }
  if (actor.status === 'applicant') return { kind: 'joinAlreadyApplied' }
  return { kind: 'open' }
}

export interface ApplyInput {
  readonly actor: FamilyStanding
  /** 신청한 이름으로 찾은 패거리. 없으면 null. */
  readonly family: Family | null
  /** 그 두목이 접속 중인가. 가시성은 보지 않는다(D9). */
  readonly bossOnline: boolean
}

export type ApplyDecision =
  | JoinRejection
  | { readonly kind: 'joinNoSuchFamily' | 'joinDissolved' }
  | { readonly kind: 'joinBossOffline'; readonly bossName: string }
  | { readonly kind: 'apply'; readonly family: Family }

/**
 * 가입 신청 확정 판정(J1·J2·J7·J4·J5). 원본 J9는 두목을 다시 보지 않아 나간 두목을 역참조한다
 * (command11.c:575-576). 확정에서 J5를 다시 보아 막는다(D12).
 */
export function judgeApply({ actor, family, bossOnline }: ApplyInput): ApplyDecision {
  const opened = judgeJoinOpen(actor)
  if (opened.kind !== 'open') return opened
  // J7 command11.c:564, J4 command11.c:548, J5 command11.c:554
  if (family === null) return { kind: 'joinNoSuchFamily' }
  if (family.dissolved) return { kind: 'joinDissolved' }
  if (!bossOnline) return { kind: 'joinBossOffline', bossName: family.bossName }
  return { kind: 'apply', family }
}

export interface ApproveInput {
  readonly actor: FamilyStanding
  /** 이름 인자가 있었는가. */
  readonly hasTarget: boolean
  /** 접속 중인 대상. 못 찾았으면 null. `visible`은 `isFoundByWhois` 결과다. */
  readonly target: {
    readonly visible: boolean
    readonly membership: FamilyMembership | null
    readonly gold: number
  } | null
  readonly bossGold: number
}

export type ApproveDecision =
  | {
      readonly kind:
        | 'approveNotBoss'
        | 'approveNoTarget'
        | 'targetNotOnline'
        | 'approveNotApplicant'
        | 'approveShortOfGold'
        | 'approveTargetGoldFull'
    }
  | {
      readonly kind: 'approve'
      readonly family: Family
      /** 신청 시각 — 허가를 되돌릴 때 `demoteMember`에 넘긴다. */
      readonly appliedAt: Date
      readonly bossGoldAfter: number
      readonly targetGoldAfter: number
    }

/** 가입보조금 판정. 거부 `kind`는 문구 표의 키다. */
export type SubsidySettlement =
  | { readonly kind: 'approveShortOfGold' | 'approveTargetGoldFull' }
  | {
      readonly kind: 'settled'
      readonly bossGoldAfter: number
      readonly targetGoldAfter: number
    }

/**
 * 가입보조금을 옮긴 뒤의 두 소지금(A5·A6). 두목의 돈이 모자란지 먼저 보고, 받는 쪽이 저장할 수 있는 범위를
 * 넘는지 본다 — 뒤의 거부는 원본에 없다(family-membership-hardening 스펙 §3.7). 핸들러는 행을 올린 뒤 두
 * 사람이 접속 중인지 보고 다시 읽은 소지금으로 이것만 다시 부른다 — 가시성은 다시 보지 않는다.
 */
export function settleSubsidy(
  { subsidyUnits }: Pick<Family, 'subsidyUnits'>,
  bossGold: number,
  targetGold: number,
): SubsidySettlement {
  // A5 command11.c:629, A6 command11.c:638-639
  const subsidy = subsidyUnits * FAMILY_SUBSIDY_UNIT
  if (bossGold < subsidy) return { kind: 'approveShortOfGold' }
  if (!isAddableAmount(targetGold, subsidy)) return { kind: 'approveTargetGoldFull' }
  return {
    kind: 'settled',
    bossGoldAfter: bossGold - subsidy,
    targetGoldAfter: targetGold + subsidy,
  }
}

/** 가입허가 판정(A1~A6). */
export function judgeApprove(input: ApproveInput): ApproveDecision {
  const { actor, hasTarget, target, bossGold } = input
  // A1 command11.c:602, A2 command11.c:606, A3 command11.c:615
  if (actor.status !== 'member' || !actor.isBoss) return { kind: 'approveNotBoss' }
  if (!hasTarget) return { kind: 'approveNoTarget' }
  if (target === null || !target.visible) return { kind: 'targetNotOnline' }
  // A4 command11.c:621
  const { family } = actor
  const { membership } = target
  if (membership?.status !== 'applicant' || membership.familyId !== family.id) {
    return { kind: 'approveNotApplicant' }
  }
  const settled = settleSubsidy(family, bossGold, target.gold)
  if (settled.kind !== 'settled') return settled
  const { bossGoldAfter, targetGoldAfter } = settled
  return { kind: 'approve', family, appliedAt: membership.since, bossGoldAfter, targetGoldAfter }
}

type LeaveRefusal =
  | { readonly kind: 'leaveBossCannot' | 'leaveNotMember' }
  | { readonly kind: 'cancelApplication'; readonly family: Family }

export type LeaveOpenDecision =
  | LeaveRefusal
  | {
      readonly kind: 'ask'
      readonly family: Family
      /** 가입 시각 — 탈퇴를 되돌릴 때 `restoreMember`에 넘긴다. */
      readonly joinedAt: Date
    }

/** 패거리탈퇴 시작 판정(L1~L4). 신청자는 묻지 않고 신청을 취소한다. */
export function judgeLeaveOpen(actor: FamilyStanding): LeaveOpenDecision {
  // L1 command11.c:680, L2 command11.c:685, L3 command11.c:692, L4 command11.c:699
  if (actor.status === 'none') return { kind: 'leaveNotMember' }
  if (actor.status === 'applicant') return { kind: 'cancelApplication', family: actor.family }
  if (actor.isBoss) return { kind: 'leaveBossCannot' }
  return { kind: 'ask', family: actor.family, joinedAt: actor.since }
}

export interface LeaveInput {
  readonly actor: FamilyStanding
  readonly gold: number
}

export type LeaveDecision =
  | LeaveRefusal
  | { readonly kind: 'leaveShortOfGold' }
  | {
      readonly kind: 'leave'
      readonly family: Family
      readonly joinedAt: Date
      readonly goldAfter: number
    }

/** 탈퇴비를 낸 뒤의 소지금. 모자라면 null(L6). 행을 지운 뒤 다시 읽은 소지금으로 재판정할 때도 쓴다. */
export function settleLeaveFee({ subsidyUnits }: Family, gold: number): number | null {
  // L6 command11.c:709, L7 command11.c:718 — 탈퇴비는 아무에게도 가지 않는다.
  const fee = subsidyUnits * FAMILY_SUBSIDY_UNIT * FAMILY_LEAVE_FEE_MULTIPLIER
  return gold < fee ? null : gold - fee
}

/** 패거리탈퇴 확정 판정(L1~L3·L6·L7). */
export function judgeLeave({ actor, gold }: LeaveInput): LeaveDecision {
  const opened = judgeLeaveOpen(actor)
  if (opened.kind !== 'ask') return opened
  const { family, joinedAt } = opened
  const goldAfter = settleLeaveFee(family, gold)
  if (goldAfter === null) return { kind: 'leaveShortOfGold' }
  return { kind: 'leave', family, joinedAt, goldAfter }
}

export interface ExpelInput {
  readonly actor: FamilyStanding
  /** 이름 인자가 있었는가. */
  readonly hasTarget: boolean
  readonly targetIsSelf: boolean
  /** 접속 중이거나(가시성은 보지 않는다) 삭제되지 않은 캐릭터가 있는가. */
  readonly targetExists: boolean
  readonly targetMembership: FamilyMembership | null
}

export type ExpelDecision =
  | {
      readonly kind:
        'expelNotBoss' | 'expelNoTarget' | 'expelSelf' | 'expelNoSuchUser' | 'expelNotMember'
    }
  | { readonly kind: 'expel'; readonly family: Family }

/** 패거리추방 판정(X1~X6). X5(오프라인)와 X6(접속 중)은 판정과 문구가 같아 한 갈래다. */
export function judgeExpel(input: ExpelInput): ExpelDecision {
  const { actor, hasTarget, targetIsSelf, targetExists, targetMembership } = input
  // X1 command12.c:169, X2 command12.c:173, X3 command12.c:179, X4 command12.c:184
  if (actor.status !== 'member' || !actor.isBoss) return { kind: 'expelNotBoss' }
  if (!hasTarget) return { kind: 'expelNoTarget' }
  if (targetIsSelf) return { kind: 'expelSelf' }
  if (!targetExists) return { kind: 'expelNoSuchUser' }
  // X5 command12.c:193-213, X6 command12.c:216-232 — PFAMIL만 보므로 신청자는 추방하지 못한다.
  const { family } = actor
  return targetMembership?.status === 'member' && targetMembership.familyId === family.id
    ? { kind: 'expel', family }
    : { kind: 'expelNotMember' }
}

export interface FamilyWhoInput {
  /** 본인의 PBLIND. */
  readonly blind: boolean
  /**
   * 인자가 하나면 대상, 아니면 본인. `visible`은 접속 중이고 `isFoundByWhois`를 통과했는가다. 보이지 않는
   * 대상은 소속을 읽지 않아도 된다.
   */
  readonly subject:
    | { readonly kind: 'self'; readonly standing: FamilyStanding }
    | { readonly kind: 'target'; readonly visible: false }
    | { readonly kind: 'target'; readonly visible: true; readonly standing: FamilyStanding }
}

export type FamilyWhoDecision =
  | { readonly kind: 'whoBlind' | 'targetNotOnline' | 'whoisNone' | 'whoNone' }
  | {
      /** `whois`는 대상 한 명(W2), `online`은 본인 패거리의 접속자 목록(W4·W5)이다. */
      readonly kind: 'whois' | 'online'
      readonly family: Family
      readonly status: 'member' | 'applicant'
    }

/** 패거리누구 판정(W1~W4). */
export function judgeFamilyWho({ blind, subject }: FamilyWhoInput): FamilyWhoDecision {
  // W1 command11.c:788 — 인자가 있어도 맨 먼저 본다.
  if (blind) return { kind: 'whoBlind' }
  // W2 command11.c:796·:801, W3 command11.c:814
  if (subject.kind === 'target' && !subject.visible) return { kind: 'targetNotOnline' }
  const { standing } = subject
  const isTarget = subject.kind === 'target'
  if (standing.status === 'none') return { kind: isTarget ? 'whoisNone' : 'whoNone' }
  // W2 command11.c:806-810, W4 command11.c:819-824
  const { family, status } = standing
  return { kind: isTarget ? 'whois' : 'online', family, status }
}

/**
 * 접속자 가운데 `rows`에 행이 있는 사람을 접속자 순서로 싣는다(W5, command11.c:826-841). `connected`는
 * 끊긴 사람을 뺀 목록이고 `rows`는 그 패거리의 행만 담는다. 투명한 사람과 본인도 싣는다.
 */
export function onlineFamilyPeople(
  connected: readonly { readonly id: string; readonly name: string }[],
  rows: readonly FamilyMembership[],
): readonly { readonly name: string; readonly applicant: boolean }[] {
  const statusOf = new Map(rows.map((row) => [row.characterId, row.status]))
  return connected.flatMap(({ id, name }) => {
    const status = statusOf.get(id)
    return status === undefined ? [] : [{ name, applicant: status === 'applicant' }]
  })
}

export type RosterDecision =
  { readonly kind: 'rosterNotMember' } | { readonly kind: 'roster'; readonly family: Family }

/** 패거리원 판정(M1). 신청자는 명부를 보지 못한다. */
export function judgeRoster(actor: FamilyStanding): RosterDecision {
  // M1 command12.c:311
  return actor.status === 'member'
    ? { kind: 'roster', family: actor.family }
    : { kind: 'rosterNotMember' }
}
