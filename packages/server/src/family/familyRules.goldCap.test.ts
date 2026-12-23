import { describe, expect, it } from 'vitest'
import { makeFamily } from './fakeFamilyStore.testutil.js'
import { judgeApprove, settleSubsidy, type ApproveDecision } from './familyRules.js'

/** 가입보조금을 받는 쪽의 소지금 상한(family-membership-hardening 스펙 §3.7) — 원본에 없는 판정이다. */

const MAX = Number.MAX_SAFE_INTEGER
/** 가입보조금 100,000냥. */
const SUBSIDY = 100_000
const FAMILY = makeFamily({ subsidyUnits: 10 })
const FREE = makeFamily({ subsidyUnits: 0 })
const JOINED = new Date(Date.UTC(2026, 0, 1))
const APPLIED = new Date(Date.UTC(2026, 1, 1))

const approve = (bossGold: number, targetGold: number, family = FAMILY): ApproveDecision =>
  judgeApprove({
    actor: { status: 'member', family, since: JOINED, isBoss: true },
    hasTarget: true,
    target: {
      visible: true,
      gold: targetGold,
      membership: { characterId: 'a', familyId: family.id, status: 'applicant', since: APPLIED },
    },
    bossGold,
  })

describe('가입보조금의 소지금 상한', () => {
  it('받은 뒤가 저장할 수 있는 최댓값에 딱 맞으면 허가한다', () => {
    expect(approve(SUBSIDY, MAX - SUBSIDY)).toEqual({
      kind: 'approve',
      family: FAMILY,
      appliedAt: APPLIED,
      bossGoldAfter: 0,
      targetGoldAfter: MAX,
    })
  })

  it('1냥이라도 넘으면 새 문구로 거부한다', () => {
    expect(approve(SUBSIDY, MAX - SUBSIDY + 1)).toEqual({ kind: 'approveTargetGoldFull' })
  })

  it('두목의 돈도 모자라면 두목의 부족을 먼저 본다', () => {
    expect(approve(SUBSIDY - 1, MAX)).toEqual({ kind: 'approveShortOfGold' })
  })

  it('보조금이 0이면 상한에 닿은 사람도 허가한다', () => {
    expect(approve(0, MAX, FREE)).toMatchObject({
      kind: 'approve',
      bossGoldAfter: 0,
      targetGoldAfter: MAX,
    })
  })

  it.each([
    [
      '옮긴 뒤의 두 소지금',
      SUBSIDY + 1,
      5,
      { kind: 'settled', bossGoldAfter: 1, targetGoldAfter: SUBSIDY + 5 },
    ],
    ['두목의 부족', SUBSIDY - 1, 5, { kind: 'approveShortOfGold' }],
    ['받는 쪽의 초과', SUBSIDY, MAX, { kind: 'approveTargetGoldFull' }],
  ])('행을 올린 뒤의 재판정도 구별한다 — %s', (_name, bossGold, targetGold, expected) => {
    expect(settleSubsidy(FAMILY, bossGold, targetGold)).toEqual(expected)
  })
})
