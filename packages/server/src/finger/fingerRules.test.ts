import { describe, it, expect } from 'vitest'
import { DM, SUB_DM } from '../combat/constants.js'
import {
  LAST_SEEN_TICK_EPOCH_FLOOR,
  judgeFingerOffline,
  judgeFingerOnline,
  resolveLastSeenAt,
} from './fingerRules.js'

/**
 * 사용자정보 순수 판정(user-finger-lookup 스펙 §3.4) — 원본 `pfinger`(command11.c:394-468)와 대조한다.
 * 조회·편지 줄이 걸린 행(T1·T2·T6·T13~T16)은 `ws/handlers/finger.test.ts`가 맡는다.
 */

const CLASSES = Array.from({ length: 13 }, (_, i) => i)
const INVISIBLE_VALUES = [undefined, false, true] as const

/** command11.c:439-454를 분기 순서까지 그대로 옮긴 오라클. */
function oracleOnline(plyClass: number, playerClass: number, pdminv: boolean): string {
  if (plyClass < 11 && pdminv && playerClass === 11) return 'disguise'
  if (pdminv && (plyClass < 11 || (plyClass === 11 && playerClass === 12))) return 'forbidden'
  return 'show'
}

/** command11.c:419를 그대로 옮긴 오라클. */
function oracleOffline(plyClass: number, playerClass: number): string {
  if (plyClass < 12 && playerClass === 12) return 'forbidden'
  return 'show'
}

describe('judgeFingerOnline — 접속 갈래(command11.c:439-454)', () => {
  it.each([
    {
      row: 'T7 :439-444 투명 SUB_DM은 위장한다',
      viewer: 10,
      target: 11,
      inv: true,
      want: 'disguise',
    },
    { row: 'T8 :445-450 투명 DM은 거부한다', viewer: 10, target: 12, inv: true, want: 'forbidden' },
    {
      row: 'T9 :445-450 SUB_DM도 투명 DM은 못 본다',
      viewer: 11,
      target: 12,
      inv: true,
      want: 'forbidden',
    },
    {
      row: 'T10 :445-450 SUB_DM은 투명 SUB_DM을 본다',
      viewer: 11,
      target: 11,
      inv: true,
      want: 'show',
    },
    {
      row: 'T11 :445 투명 일반 직업은 거부한다',
      viewer: 0,
      target: 5,
      inv: true,
      want: 'forbidden',
    },
    { row: 'T12 :452-454 투명 아닌 DM은 보인다', viewer: 0, target: 12, inv: false, want: 'show' },
  ])('$row', ({ viewer, target, inv, want }) => {
    expect(judgeFingerOnline(viewer, { class: target, dmInvisible: inv })).toBe(want)
  })

  it('관찰자 0~12 × 대상 0~12 × dmInvisible 3값이 원본 조건식과 모두 같다', () => {
    let count = 0
    for (const viewer of CLASSES) {
      for (const target of CLASSES) {
        for (const dmInvisible of INVISIBLE_VALUES) {
          const input =
            dmInvisible === undefined ? { class: target } : { class: target, dmInvisible }
          expect(
            judgeFingerOnline(viewer, input),
            `관찰자 ${viewer}, 대상 ${target}, 투명 ${dmInvisible}`,
          ).toBe(oracleOnline(viewer, target, dmInvisible === true))
          count += 1
        }
      }
    }
    expect(count).toBe(507)
  })
})

describe('judgeFingerOffline — 비접속 갈래(command11.c:419-422)', () => {
  it.each([
    {
      row: 'T3 :419-422 SUB_DM은 비접속 DM을 못 본다',
      viewer: SUB_DM,
      target: DM,
      want: 'forbidden',
    },
    { row: 'T4 :419-422 DM은 비접속 DM을 본다', viewer: DM, target: DM, want: 'show' },
    { row: 'T5 :419 비접속 SUB_DM은 누구에게나 보인다', viewer: 0, target: SUB_DM, want: 'show' },
  ])('$row', ({ viewer, target, want }) => {
    expect(judgeFingerOffline(viewer, target)).toBe(want)
  })

  it('관찰자 0~12 × 대상 0~12가 원본 조건식과 모두 같다', () => {
    let count = 0
    for (const viewer of CLASSES) {
      for (const target of CLASSES) {
        expect(judgeFingerOffline(viewer, target), `관찰자 ${viewer}, 대상 ${target}`).toBe(
          oracleOffline(viewer, target),
        )
        count += 1
      }
    }
    expect(count).toBe(169)
  })
})

describe('resolveLastSeenAt — 마지막 접속 시각(D5)', () => {
  it('하한은 1_765_000_000이다', () => {
    expect(LAST_SEEN_TICK_EPOCH_FLOOR).toBe(1_765_000_000)
  })

  it.each([
    {
      name: 'lastSeenAtMs 0도 값이다',
      input: { lastSeenAtMs: 0, lastSeenTick: 1_765_000_000 },
      want: 0,
    },
    {
      name: 'lastSeenAtMs가 틱보다 먼저다',
      input: { lastSeenAtMs: 1_800_000_000_123, lastSeenTick: 1_765_000_001 },
      want: 1_800_000_000_123,
    },
    { name: '틱이 하한보다 1 작으면 없음', input: { lastSeenTick: 1_764_999_999 }, want: null },
    {
      name: '틱이 하한이면 ms로 바꾼다',
      input: { lastSeenTick: 1_765_000_000 },
      want: 1_765_000_000_000,
    },
    {
      name: '틱이 하한보다 크면 ms로 바꾼다',
      input: { lastSeenTick: 1_765_000_123 },
      want: 1_765_000_123_000,
    },
    { name: '틱 0은 없음', input: { lastSeenTick: 0 }, want: null },
    { name: '둘 다 없으면 없음', input: {}, want: null },
  ])('$name', ({ input, want }) => {
    expect(resolveLastSeenAt(input)).toBe(want)
  })
})
