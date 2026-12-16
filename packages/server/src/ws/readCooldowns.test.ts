import { describe, it, expect } from 'vitest'
import { createReadCooldowns } from './readCooldowns.js'

/**
 * 두루마리 읽기 대기(LT_READS) 저장소 — characterId별 다음 읽기 가능 틱을 비영속으로 들고 있다(#205 D8).
 * 원본 readscroll은 `i > t`(i = ltime + interval)일 때만 대기하므로(magic1.c:443-449) `now === nextAt`이면 통과한다.
 */
describe('createReadCooldowns', () => {
  it('기록이 없으면 남은 대기는 0이다', () => {
    const cooldowns = createReadCooldowns()

    expect(cooldowns.remaining('char-1', 100)).toBe(0)
  })

  it('consume 뒤에는 nextAt - now를 남은 대기로 돌려준다', () => {
    const cooldowns = createReadCooldowns()
    cooldowns.consume('char-1', 100, 3)

    expect(cooldowns.remaining('char-1', 100)).toBe(3)
    expect(cooldowns.remaining('char-1', 102)).toBe(1)
  })

  it('now === nextAt이면 대기가 끝나 0이다(원본 i > t만 대기)', () => {
    const cooldowns = createReadCooldowns()
    cooldowns.consume('char-1', 100, 3)

    expect(cooldowns.remaining('char-1', 103)).toBe(0)
  })

  it('캐릭터별로 따로 센다', () => {
    const cooldowns = createReadCooldowns()
    cooldowns.consume('char-1', 100, 3)

    expect(cooldowns.remaining('char-2', 100)).toBe(0)
  })

  it('clear 뒤에는 남은 대기가 0이고, 기록 없는 캐릭터의 clear는 무해하다', () => {
    const cooldowns = createReadCooldowns()
    cooldowns.consume('char-1', 100, 3)
    cooldowns.clear('char-1')

    expect(cooldowns.remaining('char-1', 100)).toBe(0)
    expect(() => cooldowns.clear('nobody')).not.toThrow()
  })
})
