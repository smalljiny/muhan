import { describe, it, expect } from 'vitest'
import { createPickCooldowns, PICK_COOLDOWN_SECONDS } from './pickCooldowns.js'

/**
 * 자물쇠 따기 대기(LT_PICKL) 저장소 — characterId별 다음 시도 가능 틱을 비영속으로 들고 있다(#272 D5).
 * 원본 picklock은 `t < i`(i = ltime + interval)일 때만 대기하므로(command6.c:681-687) `now === nextAt`이면 통과한다.
 */
describe('createPickCooldowns', () => {
  it('대기 간격은 오라클 interval 10초다(command6.c:690)', () => {
    expect(PICK_COOLDOWN_SECONDS).toBe(10)
  })

  it('기록이 없으면 남은 대기는 0이다', () => {
    const cooldowns = createPickCooldowns()

    expect(cooldowns.remaining('char-1', 100)).toBe(0)
  })

  it('consume 뒤에는 nextAt - now를 남은 대기로 돌려준다', () => {
    const cooldowns = createPickCooldowns()
    cooldowns.consume('char-1', 100, PICK_COOLDOWN_SECONDS)

    expect(cooldowns.remaining('char-1', 100)).toBe(10)
    expect(cooldowns.remaining('char-1', 109)).toBe(1)
  })

  it('now === nextAt이면 대기가 끝나 0이다(원본 t < i만 대기)', () => {
    const cooldowns = createPickCooldowns()
    cooldowns.consume('char-1', 100, PICK_COOLDOWN_SECONDS)

    expect(cooldowns.remaining('char-1', 110)).toBe(0)
  })

  it('캐릭터별로 따로 센다', () => {
    const cooldowns = createPickCooldowns()
    cooldowns.consume('char-1', 100, PICK_COOLDOWN_SECONDS)

    expect(cooldowns.remaining('char-2', 100)).toBe(0)
  })

  it('clear 뒤에는 남은 대기가 0이고, 기록 없는 캐릭터의 clear는 무해하다', () => {
    const cooldowns = createPickCooldowns()
    cooldowns.consume('char-1', 100, PICK_COOLDOWN_SECONDS)
    cooldowns.clear('char-1')

    expect(cooldowns.remaining('char-1', 100)).toBe(0)
    expect(() => cooldowns.clear('nobody')).not.toThrow()
  })
})
