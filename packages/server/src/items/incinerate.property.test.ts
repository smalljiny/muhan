import { describe, it, expect } from 'vitest'
import fc from 'fast-check'
import { SUB_DM } from '../combat/constants.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { F_CLR, F_ISSET, F_SET } from '../world/hexFlags.js'
import { ONOBUN } from './flags.js'
import { ownedDocArb } from './itemArbitraries.testutil.js'
import { applyIncinerateReward, judgeIncinerate, rollJackpot } from './incinerate.js'

/**
 * 태워 순수 판정 property(스펙 §3.8 소멸 property 중 순수 판정 몫).
 *
 * - ONOBUN 물건은 class와 무관하게 항상 거부된다.
 * - class ≥ SUB_DM이고 ONOBUN이 없으면 항상 통과한다.
 * - 판정은 입력을 변형하지 않는다.
 * - 보상 차이는 포화 전이면 `{4,1}` 또는 `{100004,11}`이고, 결과는 상한을 넘지 않는다.
 */

const MAX = Number.MAX_SAFE_INTEGER

const classArb = fc.integer({ min: 0, max: 13 })

/** 경계 근처를 자주 뽑도록 작은 값·큰 값·임의 값을 섞은 0 이상 정수. */
const amountArb = fc.oneof(
  fc.integer({ min: 0, max: 1000 }),
  fc.integer({ min: MAX - 200_000, max: MAX }),
  fc.maxSafeNat(),
)

describe('judgeIncinerate — 임의 물건·class', () => {
  it('ONOBUN이면 항상 no-burn이다', () => {
    fc.assert(
      fc.property(ownedDocArb, classArb, (doc, actorClass) => {
        const object = { ...doc, flags: F_SET(doc.flags, ONOBUN) }
        expect(judgeIncinerate({ object, actorClass })).toEqual({ kind: 'no-burn' })
      }),
    )
  })

  it('class ≥ SUB_DM이고 ONOBUN이 없으면 항상 통과한다', () => {
    fc.assert(
      fc.property(ownedDocArb, fc.integer({ min: SUB_DM, max: 13 }), (doc, actorClass) => {
        const object = { ...doc, flags: F_CLR(doc.flags, ONOBUN) }
        expect(judgeIncinerate({ object, actorClass })).toEqual({ kind: 'incinerate' })
      }),
    )
  })

  it('shotscur ≤ 0이고 ONOBUN이 없으면 class와 무관하게 통과한다', () => {
    fc.assert(
      fc.property(
        ownedDocArb,
        classArb,
        fc.integer({ min: -5, max: 0 }),
        (doc, actorClass, shotscur) => {
          const object = { ...doc, shotscur, flags: F_CLR(doc.flags, ONOBUN) }
          expect(judgeIncinerate({ object, actorClass })).toEqual({ kind: 'incinerate' })
        },
      ),
    )
  })

  it('입력을 변형하지 않는다', () => {
    fc.assert(
      fc.property(ownedDocArb, classArb, (object, actorClass) => {
        const before = structuredClone(object)
        const outcome = judgeIncinerate({ object, actorClass })
        expect(object).toEqual(before)
        if (F_ISSET(object.flags, ONOBUN)) expect(outcome.kind).toBe('no-burn')
      }),
    )
  })
})

describe('rollJackpot — 임의 시각·굴림', () => {
  it('(t + roll) % 250 === 9와 같고 rng를 정확히 한 번 부른다', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 4_000_000_000 }),
        fc.integer({ min: 1, max: 100 }),
        (t, roll) => {
          let calls = 0
          const result = rollJackpot(t, (lo, hi) => {
            calls += 1
            expect([lo, hi]).toEqual([1, 100])
            return roll
          })
          expect(result).toBe((t + roll) % 250 === 9)
          expect(calls).toBe(1)
        },
      ),
    )
  })
})

describe('applyIncinerateReward — 임의 금화·경험치', () => {
  it('포화 전 차이는 {4,1} 또는 {100004,11}이고 결과는 상한 이하다', () => {
    fc.assert(
      fc.property(amountArb, amountArb, fc.boolean(), (gold, experience, jackpot) => {
        const character = makeCharacter({ gold, experience })
        const before = structuredClone(character)
        const next = applyIncinerateReward(character, jackpot)
        const [dGold, dExp] = jackpot ? [100004, 11] : [4, 1]
        expect(next.gold).toBe(Math.min(gold + dGold, MAX))
        expect(next.experience).toBe(Math.min(experience + dExp, MAX))
        if (gold + dGold <= MAX) expect(next.gold - gold).toBe(dGold)
        if (experience + dExp <= MAX) expect(next.experience - experience).toBe(dExp)
        expect(Number.isSafeInteger(next.gold)).toBe(true)
        expect(Number.isSafeInteger(next.experience)).toBe(true)
        expect(character).toEqual(before)
      }),
    )
  })
})
