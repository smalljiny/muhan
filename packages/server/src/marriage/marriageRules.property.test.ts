import fc from 'fast-check'
import { MARRIAGE_AGE } from 'shared'
import { describe, expect, it } from 'vitest'
import { hasFlag, setFlag } from '../world/door.js'
import { F_SET, PBLIND, PDINVI, PDMINV, PINVIS } from '../world/hexFlags.js'
import { RMARRI } from '../world/roomFlags.js'
import {
  judgeDivorce,
  judgeMarry,
  type DivorceInput,
  type MarriagePerson,
  type MarryInput,
} from './marriageRules.js'

/** 결혼·이혼 판정 성질(marriage-commands 스펙 §3.10). */

const NO_FLAGS = '0000000000000000'
const PLAIN_ROOM = [0, 0, 0, 0, 0, 0, 0, 0]
const WEDDING_HALL = [...PLAIN_ROOM]
setFlag(WEDDING_HALL, RMARRI)

const ids = fc.constantFrom('a', 'b', 'c')
const proposalArb = fc.option(ids, { nil: undefined })

// 0(플래그 없음)의 비중을 높여 뒤쪽 판정까지 자주 닿게 한다.
const flagsArb = fc
  .oneof({ weight: 4, arbitrary: fc.constant([]) }, fc.subarray([PBLIND, PDINVI, PDMINV, PINVIS]))
  .map((bits) => bits.reduce<string>((hex, bit) => F_SET(hex, bit), NO_FLAGS))

const personArb: fc.Arbitrary<MarriagePerson> = fc.record({
  id: ids,
  age: fc.integer({ min: MARRIAGE_AGE - 2, max: MARRIAGE_AGE + 5 }),
  male: fc.boolean(),
  married: fc.boolean(),
  flags: flagsArb,
})

const anyMarryArb: fc.Arbitrary<MarryInput> = fc.record({
  roomFlags: fc.constantFrom(WEDDING_HALL, PLAIN_ROOM),
  actor: personArb,
  actorProposalTo: proposalArb,
  target: fc.oneof(
    {
      weight: 1,
      arbitrary: fc.constantFrom({ kind: 'empty' } as const, { kind: 'missing' } as const),
    },
    {
      weight: 6,
      arbitrary: fc.record({
        kind: fc.constant('found' as const),
        person: personArb,
        proposalTo: proposalArb,
      }),
    },
  ),
})

/** 성혼 조건을 모두 갖춘 입력. */
const weddingArb: fc.Arbitrary<MarryInput> = fc
  .record({
    male: fc.boolean(),
    ages: fc.tuple(
      fc.integer({ min: MARRIAGE_AGE, max: 99 }),
      fc.integer({ min: MARRIAGE_AGE, max: 99 }),
    ),
  })
  .map(({ male, ages }) => ({
    roomFlags: WEDDING_HALL,
    actor: { id: 'a', age: ages[0], male, married: false, flags: NO_FLAGS },
    actorProposalTo: undefined,
    target: {
      kind: 'found',
      person: { id: 'b', age: ages[1], male: !male, married: false, flags: NO_FLAGS },
      proposalTo: 'a',
    },
  }))

// 완전 무작위 입력은 성혼에 거의 닿지 않아, 갖춘 입력에서 최대 두 부분만 무작위로 바꾼 입력을 섞는다.
const nearWeddingArb: fc.Arbitrary<MarryInput> = fc
  .tuple(
    weddingArb,
    anyMarryArb,
    fc.subarray(['roomFlags', 'actor', 'actorProposalTo', 'target'] as const, { maxLength: 2 }),
  )
  .map(([wedding, other, keys]) =>
    keys.reduce<MarryInput>((input, key) => ({ ...input, [key]: other[key] }), wedding),
  )

const marryArb = fc.oneof(anyMarryArb, nearWeddingArb)

const divorceArb: fc.Arbitrary<DivorceInput> = fc.oneof(
  fc.record({ married: fc.constant(false as const), proposing: fc.boolean() }),
  fc.record({
    married: fc.constant(true as const),
    divorceRequested: fc.boolean(),
    spouse: fc.oneof(
      fc.record({
        kind: fc.constant('live' as const),
        mutual: fc.boolean(),
        divorceRequested: fc.boolean(),
      }),
      fc.record({
        kind: fc.constant('absent' as const),
        lookup: fc.constantFrom('unknown' as const, 'exists' as const, 'gone' as const),
      }),
    ),
  }),
)

/** 성혼 조건을 모두 갖췄는지 — 판정 함수와 따로 적은 기준. */
function mayWed({ roomFlags, actor, actorProposalTo, target }: MarryInput): boolean {
  if (target.kind !== 'found') return false
  const { person, proposalTo } = target
  return (
    hasFlag(roomFlags, RMARRI) &&
    actor.male !== person.male &&
    Math.min(actor.age, person.age) >= MARRIAGE_AGE &&
    !actor.married &&
    !person.married &&
    actorProposalTo === undefined &&
    proposalTo === actor.id
  )
}

describe('judgeMarry 성질', () => {
  it('성혼이면 이성·성년·미혼이고 행위자의 청혼 대기가 없으며 대상이 나에게 청혼했다', () => {
    fc.assert(
      fc.property(marryArb, (input) => {
        if (judgeMarry(input).kind === 'accepted') expect(mayWed(input)).toBe(true)
      }),
      { numRuns: 2000 },
    )
  })

  it('조건을 모두 갖추고 서로 보이면 반드시 성혼이다', () => {
    fc.assert(
      fc.property(weddingArb, (input) => {
        expect(judgeMarry(input)).toEqual({ kind: 'accepted' })
      }),
    )
  })

  it('같은 입력은 같은 결과이고 입력을 바꾸지 않는다', () => {
    fc.assert(
      fc.property(marryArb, (input) => {
        const before = structuredClone(input)
        const first = judgeMarry(input)
        expect(first).toBeTypeOf('object')
        expect(first).not.toBeNull()
        expect(judgeMarry(input)).toEqual(first)
        expect(input).toEqual(before)
      }),
    )
  })
})

describe('judgeDivorce 성질', () => {
  it('이혼 성립은 서로 배우자이고 상대만 이혼 신청 상태일 때와 같다', () => {
    fc.assert(
      fc.property(divorceArb, (input) => {
        const agreed =
          input.married &&
          !input.divorceRequested &&
          input.spouse.kind === 'live' &&
          input.spouse.mutual &&
          input.spouse.divorceRequested
        expect(judgeDivorce(input).kind === 'divorced').toBe(agreed)
      }),
    )
  })

  it('같은 입력은 같은 결과이고 입력을 바꾸지 않는다', () => {
    fc.assert(
      fc.property(divorceArb, (input) => {
        const before = structuredClone(input)
        const first = judgeDivorce(input)
        expect(first).toBeTypeOf('object')
        expect(first).not.toBeNull()
        expect(judgeDivorce(input)).toEqual(first)
        expect(input).toEqual(before)
      }),
    )
  })
})
