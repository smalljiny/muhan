import fc from 'fast-check'
import { FAMILY_TEXT } from 'shared'
import { describe, expect, it } from 'vitest'
import type { FamilyMembership } from '../repo/familyRepository.js'
import { makeFamily } from './fakeFamilyStore.testutil.js'
import type { FamilyStanding } from './familyReconcile.js'
import {
  judgeApply,
  judgeApprove,
  judgeExpel,
  judgeFamilyWho,
  judgeJoinOpen,
  judgeLeave,
  judgeLeaveOpen,
  judgeRoster,
} from './familyRules.js'

/** 패거리 판정 성질(family-guild-membership 스펙 §3.11) — 금액 보존과 거부 결과의 모양. */

const SINCE = new Date(0)

const familyArb = fc
  .record({
    id: fc.integer({ min: 1, max: 3 }),
    subsidyUnits: fc.integer({ min: 0, max: 10_000 }),
    dissolved: fc.boolean(),
  })
  .map(makeFamily)
const activeFamilyArb = familyArb.map((family) => ({ ...family, dissolved: false }))
const goldArb = fc.integer({ min: 0, max: 300_000_000 })

const standingArb: fc.Arbitrary<FamilyStanding> = fc.oneof(
  fc.constant({ status: 'none' as const }),
  activeFamilyArb.map((family) => ({ status: 'applicant' as const, family })),
  fc.record({
    status: fc.constant('member' as const),
    family: activeFamilyArb,
    since: fc.constant(SINCE),
    isBoss: fc.boolean(),
  }),
)
const membershipArb: fc.Arbitrary<FamilyMembership | null> = fc.option(
  fc.record({
    characterId: fc.constant('target'),
    familyId: fc.integer({ min: 1, max: 3 }),
    status: fc.constantFrom('member', 'applicant'),
    since: fc.constant(SINCE),
  }),
)

const decisionArb = fc.oneof(
  standingArb.map(judgeJoinOpen),
  standingArb.map(judgeLeaveOpen),
  standingArb.map(judgeRoster),
  fc
    .record({ actor: standingArb, family: fc.option(familyArb), bossOnline: fc.boolean() })
    .map(judgeApply),
  fc
    .record({
      actor: standingArb,
      hasTarget: fc.boolean(),
      target: fc.option(
        fc.record({ visible: fc.boolean(), membership: membershipArb, gold: goldArb }),
      ),
      bossGold: goldArb,
    })
    .map(judgeApprove),
  fc.record({ actor: standingArb, gold: goldArb }).map(judgeLeave),
  fc
    .record({
      actor: standingArb,
      hasTarget: fc.boolean(),
      targetIsSelf: fc.boolean(),
      targetExists: fc.boolean(),
      targetMembership: membershipArb,
    })
    .map(judgeExpel),
  fc
    .record({
      blind: fc.boolean(),
      subject: fc.oneof(
        fc.record({ kind: fc.constant('self' as const), standing: standingArb }),
        fc.record({
          kind: fc.constant('target' as const),
          visible: fc.boolean(),
          standing: standingArb,
        }),
      ),
    })
    .map(judgeFamilyWho),
)

const PASS_KINDS = new Set([
  'open',
  'apply',
  'approve',
  'cancelApplication',
  'ask',
  'leave',
  'expel',
  'whois',
  'online',
  'roster',
])

describe('패거리 판정', () => {
  it('던지지 않고, 통과가 아니면 문구 표의 키이며 두목 이름 말고는 값을 싣지 않는다', () => {
    fc.assert(
      fc.property(decisionArb, (decision) => {
        if (PASS_KINDS.has(decision.kind)) return
        expect(FAMILY_TEXT).toHaveProperty(decision.kind)
        const extra = Object.keys(decision).filter((key) => key !== 'kind')
        expect(extra).toEqual(decision.kind === 'joinBossOffline' ? ['bossName'] : [])
      }),
    )
  })

  it('허가하면 두목이 준 만큼 대상이 받는다. 모자라면 허가하지 않는다', () => {
    fc.assert(
      fc.property(activeFamilyArb, goldArb, goldArb, (family, bossGold, gold) => {
        const subsidy = family.subsidyUnits * 10_000
        const decision = judgeApprove({
          actor: { status: 'member', family, since: SINCE, isBoss: true },
          hasTarget: true,
          target: {
            visible: true,
            gold,
            membership: {
              characterId: 'target',
              familyId: family.id,
              status: 'applicant',
              since: SINCE,
            },
          },
          bossGold,
        })
        expect(decision.kind).toBe(bossGold < subsidy ? 'approveShortOfGold' : 'approve')
        if (decision.kind !== 'approve') return
        expect(bossGold - decision.bossGoldAfter).toBe(subsidy)
        expect(decision.targetGoldAfter - gold).toBe(subsidy)
        expect(decision.bossGoldAfter).toBeGreaterThanOrEqual(0)
      }),
    )
  })

  it('탈퇴하면 탈퇴비만 줄고 음수가 되지 않는다. 모자라면 탈퇴하지 않는다', () => {
    fc.assert(
      fc.property(activeFamilyArb, goldArb, (family, gold) => {
        const fee = family.subsidyUnits * 20_000
        const decision = judgeLeave({
          actor: { status: 'member', family, since: SINCE, isBoss: false },
          gold,
        })
        expect(decision.kind).toBe(gold < fee ? 'leaveShortOfGold' : 'leave')
        if (decision.kind !== 'leave') return
        expect(gold - decision.goldAfter).toBe(fee)
        expect(decision.goldAfter).toBeGreaterThanOrEqual(0)
      }),
    )
  })
})
