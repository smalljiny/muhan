import type { Character } from 'shared'
import { MOVE_GATE_CLASS } from './moveGates.js'

/**
 * world/trapPrepare — 경계(오라클 `prepare()`, `command9.c:439-472`)와 도착 해제(`check_traps`,
 * `room.c:772-`)의 순수 규칙.
 *
 * - 판정 순서 `:448-459` — 이미 경계 중(PPREPA)이면 거부, 대기(`LT_PREPA`)가 남았으면 남은 초. 대기 문구
 *   (`pleaseWaitMessage`)는 ws 계층이라 world가 import하지 않고 핸들러가 만든다.
 * - 대기 간격 `:461-462` — `interval = (class == DM) ? 0 : 15`.
 * - 실명 `:467-469` — 대기는 쓰지만 PPREPA는 켜지 않는다(D16).
 * - 도착 해제(D8) — 함정 0(`:781-783`)과 1~7(`:793-809`)이면 끄고, 그 밖 번호는 `default: return`이라 끄지 않는다.
 */

/** 캐릭터 문서의 경계 상태 — 키 부재·null은 꺼짐·대기 없음. */
export type TrapPrepareState = Character['trapPrepare']

/** 경계 성공 뒤 대입할 상태 값. */
export type TrapPrepareValue = NonNullable<TrapPrepareState>

/** 경계 원문 — 오라클 `command9.c:449`. */
export const PREPARE_MESSAGES = {
  already: '당신은 이미 함정들을 주의하고 있습니다.',
} as const

/** 경계 판정 결과. `wait.seconds`는 남은 초(1 이상). */
export type PrepareJudgement =
  | { readonly kind: 'ok' }
  | { readonly kind: 'already' }
  | { readonly kind: 'wait'; readonly seconds: number }

/** DM이 아닌 직업의 경계 대기 초 — 오라클 `command9.c:462`. */
const PREPARE_INTERVAL_SEC = 15

/** 원본 순서대로 판정한다 — 이미 경계 중 → 대기. `now == readyAt`은 통과다(원본 `t < LT`). */
export function judgePrepare(trapPrepare: TrapPrepareState, now: number): PrepareJudgement {
  if (trapPrepare?.active) return { kind: 'already' }
  if (trapPrepare != null && now < trapPrepare.readyAt) {
    return { kind: 'wait', seconds: trapPrepare.readyAt - now }
  }
  return { kind: 'ok' }
}

/** 경계 대기 간격(초) — DM은 0, 그 밖은 15. */
export function prepareInterval(classId: number): number {
  return classId === MOVE_GATE_CLASS.DM ? 0 : PREPARE_INTERVAL_SEC
}

/** 경계 성공 뒤 상태 — 실명이면 대기만 쓰고 `active`는 거짓이다(D16). */
export function nextTrapPrepare(input: {
  readonly now: number
  readonly classId: number
  readonly blind: boolean
}): TrapPrepareValue {
  return { active: !input.blind, readyAt: input.now + prepareInterval(input.classId) }
}

/** 도착 방 함정 번호가 경계를 끄는지 — 0 또는 1~7이면 참(D8). */
export function clearsPrepareOnArrival(trap: number): boolean {
  return trap === 0 || (trap >= 1 && trap <= 7)
}
