import { describe, expect, it } from 'vitest'
import { createWorldNoticeCooldown } from './worldNoticeCooldown.js'

/** 전체 공지 대기시간 표(world-notice-cooldown 스펙 §3.1) — 캐릭터 id별 마지막 공지 시각을 메모리에 든다. */
describe('createWorldNoticeCooldown', () => {
  it('기록이 없으면 남은 시간은 0이다', () => {
    expect(createWorldNoticeCooldown().remaining('a', 0)).toBe(0)
  })

  it.each([
    ['직후', 0, 60],
    ['59초 뒤', 59, 1],
    ['60초 뒤', 60, 0],
    ['60초를 넘긴 뒤', 1000, 0],
    ['소수 시각은 올려서', 0.5, 60],
    ['60초 바로 앞의 소수 시각도 올려서', 59.5, 1],
  ])('시각 0에 기록한 %s 남은 시간을 돌려준다', (_label, now, expected) => {
    const cooldown = createWorldNoticeCooldown()
    cooldown.record('a', 0)

    expect(cooldown.remaining('a', now)).toBe(expected)
  })

  it('다른 사람의 기록은 보지 않는다', () => {
    const cooldown = createWorldNoticeCooldown()
    cooldown.record('a', 100)

    expect(cooldown.remaining('b', 100)).toBe(0)
  })

  it('다시 기록하면 새 시각부터 센다', () => {
    const cooldown = createWorldNoticeCooldown()
    cooldown.record('a', 100)
    cooldown.record('a', 160)

    expect(cooldown.remaining('a', 170)).toBe(50)
  })

  it('기록할 때 60초가 지난 다른 항목을 지운다', () => {
    const cooldown = createWorldNoticeCooldown()
    cooldown.record('a', 100)
    cooldown.record('b', 160)

    // 지워지지 않았으면 앞선 시각으로 물을 때 10이 남는다.
    expect(cooldown.remaining('a', 150)).toBe(0)
    expect(cooldown.remaining('b', 160)).toBe(60)
  })

  it('60초가 지나지 않은 다른 항목은 남긴다', () => {
    const cooldown = createWorldNoticeCooldown()
    cooldown.record('a', 100)
    cooldown.record('b', 159)

    expect(cooldown.remaining('a', 159)).toBe(1)
  })
})
