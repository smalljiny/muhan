import { describe, it, expect } from 'vitest'
import { createHideCooldowns } from './hideCooldowns.js'

/**
 * 숨어 대기(LT_HIDES) 저장소 — characterId별 다음 시도 가능 틱을 비영속으로 들고 있다(#247 D4).
 * 오라클 `t < ltime + interval`일 때만 대기하므로 `now === nextAt`이면 남은 대기는 0이다.
 */
describe('createHideCooldowns', () => {
  it('기록이 없으면 남은 대기는 0이다', () => {
    const cooldowns = createHideCooldowns()

    expect(cooldowns.remaining('char-1', 100)).toBe(0)
  })

  it('consume 뒤에는 nextAt - now를 남은 대기로 돌려준다', () => {
    const cooldowns = createHideCooldowns()
    cooldowns.consume('char-1', 100, 15)

    expect(cooldowns.remaining('char-1', 100)).toBe(15)
    expect(cooldowns.remaining('char-1', 114)).toBe(1)
  })

  it('now === nextAt이면 대기가 끝나 0이다(오라클 t < ltime+interval만 대기)', () => {
    const cooldowns = createHideCooldowns()
    cooldowns.consume('char-1', 100, 5)

    expect(cooldowns.remaining('char-1', 105)).toBe(0)
    expect(cooldowns.remaining('char-1', 200)).toBe(0)
  })

  it('캐릭터별로 따로 센다', () => {
    const cooldowns = createHideCooldowns()
    cooldowns.consume('char-1', 100, 15)

    expect(cooldowns.remaining('char-2', 100)).toBe(0)
  })

  it('다시 consume하면 새 시각 기준으로 덮어쓴다', () => {
    const cooldowns = createHideCooldowns()
    cooldowns.consume('char-1', 100, 15)
    cooldowns.consume('char-1', 120, 5)

    expect(cooldowns.remaining('char-1', 120)).toBe(5)
  })

  it('clear 뒤에는 남은 대기가 0이다', () => {
    const cooldowns = createHideCooldowns()
    cooldowns.consume('char-1', 100, 15)
    cooldowns.clear('char-1')

    expect(cooldowns.remaining('char-1', 100)).toBe(0)
  })

  it('기록 없는 캐릭터의 clear는 무해하다', () => {
    const cooldowns = createHideCooldowns()

    expect(() => cooldowns.clear('nobody')).not.toThrow()
  })
})
