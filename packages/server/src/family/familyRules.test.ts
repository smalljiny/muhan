import { describe, expect, it } from 'vitest'
import type { FamilyMembership, FamilyMembershipStatus } from '../repo/familyRepository.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { makeFamily } from './fakeFamilyStore.testutil.js'
import { familyStanding, type FamilyStanding } from './familyReconcile.js'
import {
  familyEntry,
  judgeApply,
  judgeApprove,
  judgeExpel,
  judgeFamilyWho,
  judgeJoinOpen,
  judgeLeave,
  judgeLeaveOpen,
  judgeRoster,
  onlineFamilyPeople,
} from './familyRules.js'

/**
 * 원본 줄 번호 대조 표(family-guild-membership 스펙 §1.1.2~§1.1.6). 거부 행은 앞선 판정을 모두 통과하고,
 * 뒤 판정이 있으면 거기서도 걸릴 입력을 골라 순서까지 고정한다.
 */

const JOINED = new Date(Date.UTC(2026, 0, 1))
const APPLIED = new Date(Date.UTC(2026, 1, 1))

/** 가입보조금 100,000냥, 탈퇴비 200,000냥. */
const FAMILY = makeFamily({ id: 1, name: '낭인', bossName: '가람', subsidyUnits: 10 })
const DISSOLVED = { ...FAMILY, dissolved: true }

const NONE: FamilyStanding = { status: 'none' }
const APPLICANT: FamilyStanding = { status: 'applicant', family: FAMILY }
const MEMBER: FamilyStanding = { status: 'member', family: FAMILY, since: JOINED, isBoss: false }
const BOSS: FamilyStanding = { ...MEMBER, isBoss: true }

const membership = (
  status: FamilyMembershipStatus,
  familyId = FAMILY.id,
  characterId = 'target',
): FamilyMembership => ({
  characterId,
  familyId,
  status,
  since: status === 'member' ? JOINED : APPLIED,
})

const kind = (value: string) => ({ kind: value })

/** 거부 행은 `kind` 말고 다른 값을 싣지 않는 것까지 본다. */
const matches = ({ actual, expected }: { actual: unknown; expected: unknown }): void => {
  expect(actual).toEqual(expected)
}

describe('패거리가입 // command11.c:494-583', () => {
  const apply = { actor: NONE, family: FAMILY, bossOnline: true }

  it.each([
    {
      row: 'J1 // command11.c:505 이미 가입',
      actual: judgeJoinOpen(MEMBER),
      expected: kind('joinAlreadyMember'),
    },
    {
      row: 'J2 // command11.c:511 이미 신청',
      actual: judgeJoinOpen(APPLICANT),
      expected: kind('joinAlreadyApplied'),
    },
    {
      row: 'J3 // command11.c:540 목록의 이름과 두목',
      actual: familyEntry(FAMILY),
      expected: { name: '낭인', boss: '가람' },
    },
    {
      row: 'J4 // command11.c:548 해체',
      actual: judgeApply({ ...apply, family: DISSOLVED, bossOnline: false }),
      expected: kind('joinDissolved'),
    },
    {
      row: 'J5 // command11.c:554 두목 미접속(J9 두목 이탈 포함)',
      actual: judgeApply({ ...apply, bossOnline: false }),
      expected: { kind: 'joinBossOffline', bossName: '가람' },
    },
    {
      row: 'J6 // command11.c:559 이름이 맞고 두목이 있으면 그 패거리로 정한다',
      actual: judgeApply(apply),
      expected: { kind: 'apply', family: FAMILY },
    },
    {
      row: 'J7 // command11.c:564 그런 이름 없음',
      actual: judgeApply({ ...apply, family: null, bossOnline: false }),
      expected: kind('joinNoSuchFamily'),
    },
    {
      // 답은 클라이언트가 받는다. 확인 전에는 서버에 남는 것이 없어 다시 시작할 수 있다.
      row: 'J8 // command11.c:568 취소한 사람은 다시 신청을 시작할 수 있다',
      actual: judgeJoinOpen(NONE),
      expected: kind('open'),
    },
    {
      row: 'J9 // command11.c:575 확정은 J1을 다시 본다',
      actual: judgeApply({ actor: MEMBER, family: null, bossOnline: false }),
      expected: kind('joinAlreadyMember'),
    },
    {
      row: 'J9 // command11.c:577 확정은 J2를 다시 본다',
      actual: judgeApply({ actor: APPLICANT, family: null, bossOnline: false }),
      expected: kind('joinAlreadyApplied'),
    },
  ])('$row', matches)
})

describe('가입허가 // command11.c:585-648', () => {
  const target = { visible: true, membership: membership('applicant'), gold: 5 }
  const approve = { actor: BOSS, hasTarget: true, target, bossGold: 100_000 }

  it.each([
    {
      row: 'A1 // command11.c:602 두목 아님',
      actual: judgeApprove({ actor: MEMBER, hasTarget: false, target: null, bossGold: 0 }),
      expected: kind('approveNotBoss'),
    },
    {
      row: 'A2 // command11.c:606 인자 없음',
      actual: judgeApprove({ ...approve, hasTarget: false, target: null, bossGold: 0 }),
      expected: kind('approveNoTarget'),
    },
    {
      row: 'A3 // command11.c:615 접속하지 않은 대상',
      actual: judgeApprove({ ...approve, target: null, bossGold: 0 }),
      expected: kind('targetNotOnline'),
    },
    {
      row: 'A3 // command11.c:616 보이지 않는 대상',
      actual: judgeApprove({ ...approve, target: { ...target, visible: false }, bossGold: 0 }),
      expected: kind('targetNotOnline'),
    },
    {
      row: 'A4 // command11.c:621 신청하지 않은 대상',
      actual: judgeApprove({ ...approve, target: { ...target, membership: null }, bossGold: 0 }),
      expected: kind('approveNotApplicant'),
    },
    {
      row: 'A4 // command11.c:622 다른 패거리의 신청자',
      actual: judgeApprove({
        ...approve,
        target: { ...target, membership: membership('applicant', 2) },
        bossGold: 0,
      }),
      expected: kind('approveNotApplicant'),
    },
    {
      row: 'A4 // command11.c:622 이미 패거리원',
      actual: judgeApprove({
        ...approve,
        target: { ...target, membership: membership('member') },
        bossGold: 0,
      }),
      expected: kind('approveNotApplicant'),
    },
    {
      row: 'A5 // command11.c:629 보조금보다 1냥 모자람',
      actual: judgeApprove({ ...approve, bossGold: 99_999 }),
      expected: kind('approveShortOfGold'),
    },
    {
      row: 'A6 // command11.c:635 보조금과 같은 소지금이면 허가',
      actual: judgeApprove(approve),
      expected: {
        kind: 'approve',
        family: FAMILY,
        appliedAt: APPLIED,
        bossGoldAfter: 0,
        targetGoldAfter: 100_005,
      },
    },
  ])('$row', matches)
})

describe('패거리탈퇴 // command11.c:650-727', () => {
  it.each([
    {
      row: 'L1 // command11.c:680 두목(시작)',
      actual: judgeLeaveOpen(BOSS),
      expected: kind('leaveBossCannot'),
    },
    {
      row: 'L1 // command11.c:680 두목(확정)',
      actual: judgeLeave({ actor: BOSS, gold: 0 }),
      expected: kind('leaveBossCannot'),
    },
    {
      row: 'L2 // command11.c:685 신청자는 확인 없이 취소(시작)',
      actual: judgeLeaveOpen(APPLICANT),
      expected: { kind: 'cancelApplication', family: FAMILY },
    },
    {
      row: 'L2 // command11.c:685 신청자는 탈퇴비 없이 취소(확정)',
      actual: judgeLeave({ actor: APPLICANT, gold: 0 }),
      expected: { kind: 'cancelApplication', family: FAMILY },
    },
    {
      row: 'L3 // command11.c:692 소속 없음(시작)',
      actual: judgeLeaveOpen(NONE),
      expected: kind('leaveNotMember'),
    },
    {
      row: 'L3 // command11.c:692 소속 없음(확정)',
      actual: judgeLeave({ actor: NONE, gold: 0 }),
      expected: kind('leaveNotMember'),
    },
    {
      // L5(// command11.c:703)의 답은 클라이언트가 받으므로 시작 판정은 묻기만 하고 아무것도 정하지 않는다.
      row: 'L4·L5 // command11.c:699 패거리원에게는 소지금을 보지 않고 묻기만 한다',
      actual: judgeLeaveOpen(MEMBER),
      expected: { kind: 'ask', family: FAMILY, joinedAt: JOINED },
    },
    {
      row: 'L6 // command11.c:709 탈퇴비보다 1냥 모자람',
      actual: judgeLeave({ actor: MEMBER, gold: 199_999 }),
      expected: kind('leaveShortOfGold'),
    },
    {
      row: 'L7 // command11.c:715 탈퇴비와 같은 소지금이면 탈퇴',
      actual: judgeLeave({ actor: MEMBER, gold: 200_000 }),
      expected: { kind: 'leave', family: FAMILY, joinedAt: JOINED, goldAfter: 0 },
    },
  ])('$row', matches)
})

describe('패거리추방 // command12.c:151-232', () => {
  const expel = {
    actor: BOSS,
    hasTarget: true,
    targetIsSelf: false,
    targetExists: true,
    targetMembership: membership('member'),
  }

  it.each([
    {
      row: 'X1 // command12.c:169 두목 아님',
      actual: judgeExpel({ ...expel, actor: MEMBER, hasTarget: false }),
      expected: kind('expelNotBoss'),
    },
    {
      row: 'X2 // command12.c:173 인자 없음',
      actual: judgeExpel({ ...expel, hasTarget: false, targetExists: false }),
      expected: kind('expelNoTarget'),
    },
    {
      row: 'X3 // command12.c:179 자기 자신',
      actual: judgeExpel({ ...expel, targetIsSelf: true, targetExists: false }),
      expected: kind('expelSelf'),
    },
    {
      row: 'X4 // command12.c:184 없는 사용자',
      actual: judgeExpel({ ...expel, targetExists: false, targetMembership: null }),
      expected: kind('expelNoSuchUser'),
    },
    {
      row: 'X5 // command12.c:203 다른 패거리의 패거리원',
      actual: judgeExpel({ ...expel, targetMembership: membership('member', 2) }),
      expected: kind('expelNotMember'),
    },
    {
      row: 'X5 // command12.c:209 소속 없음',
      actual: judgeExpel({ ...expel, targetMembership: null }),
      expected: kind('expelNotMember'),
    },
    {
      row: 'X6 // command12.c:230 내 패거리의 신청자는 추방하지 못한다',
      actual: judgeExpel({ ...expel, targetMembership: membership('applicant') }),
      expected: kind('expelNotMember'),
    },
    {
      row: 'X6 // command12.c:216 내 패거리원',
      actual: judgeExpel(expel),
      expected: { kind: 'expel', family: FAMILY },
    },
  ])('$row', matches)
})

describe('패거리누구 // command11.c:773-845', () => {
  const whoSelf = (standing: FamilyStanding, blind = false) =>
    judgeFamilyWho({ blind, subject: { kind: 'self', standing } })
  const whoTarget = (standing: FamilyStanding, visible = true, blind = false) =>
    judgeFamilyWho({ blind, subject: { kind: 'target', visible, standing } })

  it.each([
    {
      row: 'W1 // command11.c:788 실명(인자 없음)',
      actual: whoSelf(NONE, true),
      expected: kind('whoBlind'),
    },
    {
      row: 'W1 // command11.c:788 실명(인자 있음)',
      actual: whoTarget(NONE, false, true),
      expected: kind('whoBlind'),
    },
    {
      row: 'W2 // command11.c:796 대상이 없거나 보이지 않음',
      actual: whoTarget(NONE, false),
      expected: kind('targetNotOnline'),
    },
    {
      row: 'W2 // command11.c:801 대상의 소속·신청 없음',
      actual: whoTarget(NONE),
      expected: kind('whoisNone'),
    },
    {
      row: 'W2 // command11.c:806 대상이 신청 중',
      actual: whoTarget(APPLICANT),
      expected: { kind: 'whois', family: FAMILY, status: 'applicant' },
    },
    {
      row: 'W2 // command11.c:810 대상이 패거리원',
      actual: whoTarget(MEMBER),
      expected: { kind: 'whois', family: FAMILY, status: 'member' },
    },
    {
      row: 'W3 // command11.c:814 본인 소속·신청 없음',
      actual: whoSelf(NONE),
      expected: kind('whoNone'),
    },
    {
      row: 'W4 // command11.c:819 신청 중 머리',
      actual: whoSelf(APPLICANT),
      expected: { kind: 'online', family: FAMILY, status: 'applicant' },
    },
    {
      row: 'W4 // command11.c:823 패거리원 머리',
      actual: whoSelf(MEMBER),
      expected: { kind: 'online', family: FAMILY, status: 'member' },
    },
    {
      row: 'W5 // command11.c:826 접속자 순서로, 소속 행이 있는 사람만',
      actual: onlineFamilyPeople(
        ['c1', 'c2', 'c3'].map((id) => ({ id, name: `이름${id}` })),
        [membership('member', 1, 'c3'), membership('applicant', 1, 'c1')],
      ),
      expected: [
        { name: '이름c1', applicant: true },
        { name: '이름c3', applicant: false },
      ],
    },
  ])('$row', matches)
})

describe('패거리원·모든패거리', () => {
  it.each([
    {
      row: 'M1 // command12.c:311 소속 없음',
      actual: judgeRoster(NONE),
      expected: kind('rosterNotMember'),
    },
    {
      row: 'M1 // command12.c:311 신청자',
      actual: judgeRoster(APPLICANT),
      expected: kind('rosterNotMember'),
    },
    {
      row: 'M2 // command12.c:315 패거리원',
      actual: judgeRoster(MEMBER),
      expected: { kind: 'roster', family: FAMILY },
    },
    {
      row: 'F1 // command11.c:861 해체한 패거리는 두목 칸을 비운다',
      actual: familyEntry(DISSOLVED),
      expected: { name: '낭인', boss: null },
    },
  ])('$row', matches)
})

describe('familyStanding — 정리 결과를 판정 입력으로', () => {
  const boss = makeCharacter({ name: '가람' })
  const other = makeCharacter({ name: '나래' })

  it.each([
    { row: '두목', character: boss, rowStatus: 'member', family: FAMILY, expected: BOSS },
    { row: '패거리원', character: other, rowStatus: 'member', family: FAMILY, expected: MEMBER },
    {
      row: '신청자',
      character: other,
      rowStatus: 'applicant',
      family: FAMILY,
      expected: APPLICANT,
    },
    { row: '행 없음', character: other, rowStatus: null, family: null, expected: NONE },
    { row: '해체', character: boss, rowStatus: 'member', family: DISSOLVED, expected: NONE },
    { row: '문서 없음', character: other, rowStatus: 'applicant', family: null, expected: NONE },
  ] as const)('$row', ({ character, rowStatus, family, expected }) => {
    const row = rowStatus === null ? null : membership(rowStatus)
    expect(familyStanding(character, row, family)).toEqual(expected)
  })
})
