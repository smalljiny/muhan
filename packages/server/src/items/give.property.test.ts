import { describe, it, expect } from 'vitest'
import fc from 'fast-check'
import { giveMoney } from '../economy/moneyService.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { flagsHex, NO_FLAGS } from '../world/roomFixtures.testutil.js'
import { PDINVI } from '../world/hexFlags.js'
import type { LiveCharacter } from '../world/liveCharacterRegistry.js'
import { ownedDocArb } from './itemArbitraries.testutil.js'
import { judgeGiveGold, judgeGiveObject, type GiveGoldInput } from './give.js'

/**
 * 줘 순수 판정 property(스펙 §3.8 보존 property 중 순수 판정 몫).
 *
 * - 두 판정은 입력(물건·받는 사람 라이브 엔트리·금액)을 변형하지 않는다.
 * - 물건 판정 통과 결과의 `object`는 입력 참조 그대로다.
 * - `judgeGiveGold`가 받는 쪽 금화를 보고 승인하면 `giveMoney`가 던지지 않고 금화 합(주는 사람 + 받는 쪽)을
 *   보존하며, 두 결과가 0 이상의 안전한 정수다.
 */

const MAX = Number.MAX_SAFE_INTEGER

/** 경계 근처를 자주 뽑도록 작은 값·큰 값·임의 값을 섞은 0 이상 금화. */
const goldArb = fc.oneof(
  fc.integer({ min: 0, max: 1000 }),
  fc.integer({ min: MAX - 1000, max: MAX }),
  fc.maxSafeNat(),
)

/** 금액 — 0·음수 경계도 포함한다. */
const amountArb = fc.oneof(fc.integer({ min: -5, max: 1000 }), fc.integer({ min: 1, max: MAX }))

const recipientArb = fc.array(ownedDocArb, { maxLength: 5 }).map((inventory): LiveCharacter => ({
  character: makeCharacter({ _id: 'char-2', name: '철수' }),
  inventory,
}))

const flagsArb = fc.constantFrom(NO_FLAGS, flagsHex(PDINVI))

describe('judgeGiveObject — 순수성', () => {
  it('입력을 변형하지 않고 통과 시 입력 참조를 그대로 돌려준다', () => {
    fc.assert(
      fc.property(
        ownedDocArb,
        recipientArb,
        fc.integer({ min: 0, max: 13 }),
        flagsArb,
        (object, live, giverClass, flags) => {
          const objectBefore = structuredClone(object)
          const liveBefore = structuredClone(live)
          const outcome = judgeGiveObject({ object, giverClass, recipientCarrier: { live, flags } })
          expect(object).toEqual(objectBefore)
          expect(live).toEqual(liveBefore)
          if (outcome.kind === 'give') expect(outcome.object).toBe(object)
        },
      ),
    )
  })

  it('같은 입력이면 같은 결과다(결정적)', () => {
    fc.assert(
      fc.property(
        ownedDocArb,
        recipientArb,
        fc.integer({ min: 0, max: 13 }),
        (object, live, giverClass) => {
          const input = { object, giverClass, recipientCarrier: { live, flags: NO_FLAGS } }
          expect(judgeGiveObject(input)).toEqual(judgeGiveObject(input))
        },
      ),
    )
  })
})

describe('judgeGiveGold — 순수성·금화 합 보존', () => {
  it('입력을 변형하지 않는다', () => {
    fc.assert(
      fc.property(
        goldArb,
        amountArb,
        fc.option(goldArb, { nil: undefined }),
        (gold, amount, recipientGold) => {
          const input: GiveGoldInput =
            recipientGold === undefined ? { gold, amount } : { gold, amount, recipientGold }
          const before = structuredClone(input)
          judgeGiveGold(input)
          expect(input).toEqual(before)
        },
      ),
    )
  })

  it('승인이면 giveMoney가 금화 합을 보존하고 두 결과가 0 이상의 안전한 정수다', () => {
    fc.assert(
      fc.property(goldArb, amountArb, goldArb, (gold, amount, recipientGold) => {
        const outcome = judgeGiveGold({ gold, amount, recipientGold })
        if (outcome.kind !== 'give') return
        expect(outcome.amount).toBe(amount)
        const { fromGoldAfter, toGoldAfter } = giveMoney(gold, recipientGold, outcome.amount)
        // 두 값이 모두 안전한 정수 범위라 합 비교가 정밀도 손실 없이 성립한다(BigInt로 대조).
        expect(BigInt(fromGoldAfter) + BigInt(toGoldAfter)).toBe(
          BigInt(gold) + BigInt(recipientGold),
        )
        expect(Number.isSafeInteger(fromGoldAfter) && fromGoldAfter >= 0).toBe(true)
        expect(Number.isSafeInteger(toGoldAfter) && toGoldAfter >= 0).toBe(true)
      }),
    )
  })

  it('거부 사유는 순서대로 하나다 — 금액 < 1, 소지금 초과, 가산 범위 밖', () => {
    fc.assert(
      fc.property(goldArb, amountArb, goldArb, (gold, amount, recipientGold) => {
        const { kind } = judgeGiveGold({ gold, amount, recipientGold })
        const expected =
          amount < 1
            ? 'negative'
            : amount > gold
              ? 'insufficient'
              : recipientGold + amount > MAX
                ? 'overflow'
                : 'give'
        expect(kind).toBe(expected)
      }),
    )
  })
})
