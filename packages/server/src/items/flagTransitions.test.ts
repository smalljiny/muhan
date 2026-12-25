import { describe, it, expect } from 'vitest'
import {
  buyTransition,
  pickupTransition,
  purchaseTransition,
  takeAllTransition,
  takeSingleTransition,
} from './flagTransitions.js'
import { flagsHex } from '../world/roomFixtures.testutil.js'
import { OCONTN, OHIDDN, OINVIS, OPERM2, OPERMT, OTEMPP } from '../world/hexFlags.js'

/**
 * 플래그 전이 정책 — 줍기·단일 꺼내기·`모두` 꺼내기(스펙 §3.3 D7).
 *
 * - 줍기(오라클 `get`): OTEMPP면 OPERM2·OTEMPP 해제 → OPERMT면 OPERM2 설정·OPERMT 해제 → OHIDDN 해제.
 * - 단일 꺼내기(command2.c:872-873): OPERMT면 `get_perm_obj`(OPERM2 설정·OPERMT 해제)만.
 * - `모두` 꺼내기(command2.c:1088-1093): OTEMPP면 OPERM2·OTEMPP 해제 → OPERMT면 `get_perm_obj`.
 *   OHIDDN은 두 꺼내기 모두 건드리지 않는다.
 */

type Row = {
  readonly label: string
  readonly input: readonly number[]
  readonly pickup: readonly number[]
  readonly takeSingle: readonly number[]
  readonly takeAll: readonly number[]
}

const ROWS: readonly Row[] = [
  { label: '플래그 없음', input: [], pickup: [], takeSingle: [], takeAll: [] },
  {
    label: 'OTEMPP+OPERM2',
    input: [OTEMPP, OPERM2],
    pickup: [],
    takeSingle: [OTEMPP, OPERM2],
    takeAll: [],
  },
  {
    label: 'OPERMT',
    input: [OPERMT],
    pickup: [OPERM2],
    takeSingle: [OPERM2],
    takeAll: [OPERM2],
  },
  {
    label: 'OTEMPP+OPERMT',
    input: [OTEMPP, OPERMT],
    pickup: [OPERM2],
    takeSingle: [OTEMPP, OPERM2],
    takeAll: [OPERM2],
  },
  {
    label: 'OHIDDN',
    input: [OHIDDN],
    pickup: [],
    takeSingle: [OHIDDN],
    takeAll: [OHIDDN],
  },
  {
    label: 'OTEMPP+OPERMT+OHIDDN',
    input: [OTEMPP, OPERMT, OHIDDN],
    pickup: [OPERM2],
    takeSingle: [OTEMPP, OPERM2, OHIDDN],
    takeAll: [OPERM2, OHIDDN],
  },
  {
    label: 'OPERM2만(OTEMPP 없음)',
    input: [OPERM2],
    pickup: [OPERM2],
    takeSingle: [OPERM2],
    takeAll: [OPERM2],
  },
  {
    label: '전이 대상 아닌 비트(OINVIS·OCONTN)',
    input: [OINVIS, OCONTN, OHIDDN, OPERMT],
    pickup: [OINVIS, OCONTN, OPERM2],
    takeSingle: [OINVIS, OCONTN, OHIDDN, OPERM2],
    takeAll: [OINVIS, OCONTN, OHIDDN, OPERM2],
  },
]

describe('flagTransitions — 정책 표', () => {
  it.each(ROWS)('줍기: $label', ({ input, pickup }) => {
    expect(pickupTransition(flagsHex(...input))).toBe(flagsHex(...pickup))
  })

  it.each(ROWS)('단일 꺼내기: $label', ({ input, takeSingle }) => {
    expect(takeSingleTransition(flagsHex(...input))).toBe(flagsHex(...takeSingle))
  })

  it.each(ROWS)('모두 꺼내기: $label', ({ input, takeAll }) => {
    expect(takeAllTransition(flagsHex(...input))).toBe(flagsHex(...takeAll))
  })
})

describe('buyTransition — 상점 구매 복제본(command7.c:213-215)', () => {
  it('OPERM2·OPERMT·OTEMPP를 조건 없이 모두 해제한다', () => {
    expect(buyTransition(flagsHex(OPERM2, OPERMT, OTEMPP))).toBe(flagsHex())
  })

  it.each([
    { label: 'OPERM2만', input: [OPERM2] },
    { label: 'OPERMT만', input: [OPERMT] },
    { label: 'OTEMPP만', input: [OTEMPP] },
  ])('$label 이어도 해제한다(승격 없음)', ({ input }) => {
    expect(buyTransition(flagsHex(...input))).toBe(flagsHex())
  })

  it('OHIDDN·OINVIS·OCONTN 등 다른 비트는 그대로 둔다', () => {
    expect(buyTransition(flagsHex(OHIDDN, OINVIS, OCONTN, OPERM2, OPERMT, OTEMPP))).toBe(
      flagsHex(OHIDDN, OINVIS, OCONTN),
    )
  })

  it('플래그가 없으면 그대로 돌려준다', () => {
    expect(buyTransition(flagsHex())).toBe(flagsHex())
  })
})

describe('purchaseTransition — 몬스터 상점 구입(command10.c:583)', () => {
  it('플래그를 그대로 돌려준다(원본 load_obj 결과를 그대로 add_obj_crt)', () => {
    const flags = flagsHex(OPERM2, OPERMT, OTEMPP, OHIDDN, OINVIS, OCONTN)
    expect(purchaseTransition(flags)).toBe(flags)
  })

  it('플래그가 없으면 그대로 돌려준다', () => {
    expect(purchaseTransition(flagsHex())).toBe(flagsHex())
  })
})
