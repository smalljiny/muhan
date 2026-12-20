import { describe, expect, it } from 'vitest'
import { judgeQuit, QUIT_COMBAT_GRACE_SECONDS } from './quitGate.js'

/**
 * 끝 순수 판정 — 원본 c5:1085-1091(`fighting && t < LT(LT_ATTCK) + 20`이면 대기 문구)을 고정한다(D1).
 * 문구 조립은 핸들러 몫이라 여기서는 남은 초(올림)만 본다.
 */

const NEXT = 1000

describe('QUIT_COMBAT_GRACE_SECONDS', () => {
  it('원본 대기 20초다', () => {
    expect(QUIT_COMBAT_GRACE_SECONDS).toBe(20)
  })
})

describe('judgeQuit', () => {
  it('전투 중이 아니면 nextAttackAt이 미래여도 통과한다', () => {
    expect(judgeQuit({ fighting: false, now: NEXT - 5, nextAttackAt: NEXT })).toEqual({ ok: true })
  })

  it('전투 중 now === nextAttackAt + 20이면 통과한다(같으면 통과)', () => {
    expect(judgeQuit({ fighting: true, now: NEXT + 20, nextAttackAt: NEXT })).toEqual({ ok: true })
  })

  it('전투 중 now === nextAttackAt + 19이면 1초를 기다리게 한다', () => {
    expect(judgeQuit({ fighting: true, now: NEXT + 19, nextAttackAt: NEXT })).toEqual({
      ok: false,
      waitSeconds: 1,
    })
  })

  it('남은 시간은 올림한 정수 초다(9.5초 → 10)', () => {
    expect(judgeQuit({ fighting: true, now: NEXT + 10.5, nextAttackAt: NEXT })).toEqual({
      ok: false,
      waitSeconds: 10,
    })
  })

  it('nextAttackAt이 0(전투상태 없음)이면 now >= 20에서 통과한다', () => {
    expect(judgeQuit({ fighting: true, now: 20, nextAttackAt: 0 })).toEqual({ ok: true })
    expect(judgeQuit({ fighting: true, now: 5000, nextAttackAt: 0 })).toEqual({ ok: true })
  })
})
