import { describe, it, expect } from 'vitest'
import fc from 'fast-check'
import type { Character } from 'shared'
import { intInRangeArb } from 'shared/property/arbitraries.testutil'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { clearsPrepareOnArrival, nextTrapPrepare } from '../world/trapPrepare.js'
import { clearPrepareOnArrival } from './trapPrepare.js'

/**
 * 경계 상태 property 테스트 — `nextTrapPrepare`와 `clearPrepareOnArrival`의 불변식을 무작위 입력에서 확인한다.
 *
 * (a) `nextTrapPrepare` 결과는 `readyAt >= now`이고, 실명이면 `active === false`다(D16).
 * (b) `clearPrepareOnArrival`은 `readyAt`을 바꾸지 않고 `active`를 거짓→참으로 바꾸지 않는다.
 *
 * 비-vacuity: (b)의 해제 분기는 완전 무작위 입력에서도 자주 나오지만(trap 0~7이 60 중 8, active 참이 약 1/3),
 * 해제-적격 입력(active 참·trap 0~7)만 뽑는 property를 따로 두어 `active`가 꺼지는 결과를 무조건 단정한다.
 */

const nowArb = intInRangeArb(0, 1_000_000_000)
const classArb = intInRangeArb(0, 12)
const trapArb = intInRangeArb(0, 60)

/** 무작위 경계 상태 — 키 부재·null·객체. 키 부재는 문서에 키를 만들지 않는다. */
const trapPrepareArb: fc.Arbitrary<Character['trapPrepare']> = fc.oneof(
  fc.constant(undefined),
  fc.constant(null),
  fc.record({ active: fc.boolean(), readyAt: nowArb }),
)

function characterWith(trapPrepare: Character['trapPrepare']): Character {
  return trapPrepare === undefined ? makeCharacter() : makeCharacter({ trapPrepare })
}

describe('nextTrapPrepare 불변식 (a)', () => {
  it('readyAt >= now이고, 실명이면 active === false, 아니면 true', () => {
    fc.assert(
      fc.property(nowArb, classArb, fc.boolean(), (now, classId, blind) => {
        const next = nextTrapPrepare({ now, classId, blind })
        expect(next.readyAt).toBeGreaterThanOrEqual(now)
        expect(next.active).toBe(!blind)
      }),
    )
  })
})

describe('clearPrepareOnArrival 불변식 (b)', () => {
  it('readyAt을 바꾸지 않고 active를 거짓→참으로 바꾸지 않는다', () => {
    fc.assert(
      fc.property(trapPrepareArb, trapArb, (trapPrepare, trap) => {
        const character = characterWith(trapPrepare)
        const result = clearPrepareOnArrival(character, { trap })

        expect(result.trapPrepare?.readyAt).toBe(character.trapPrepare?.readyAt)
        if (character.trapPrepare?.active !== true) {
          expect(result.trapPrepare?.active === true).toBe(false)
        }
        // 키 부재·null 형태도 보존한다.
        expect('trapPrepare' in result).toBe('trapPrepare' in character)
      }),
    )
  })

  it('해제-적격 입력(active 참·trap 0~7)에서는 active가 꺼지고 readyAt은 그대로다', () => {
    fc.assert(
      fc.property(nowArb, intInRangeArb(0, 7), (readyAt, trap) => {
        const character = makeCharacter({ trapPrepare: { active: true, readyAt } })
        const result = clearPrepareOnArrival(character, { trap })

        expect(clearsPrepareOnArrival(trap)).toBe(true)
        expect(result.trapPrepare).toEqual({ active: false, readyAt })
      }),
    )
  })
})
