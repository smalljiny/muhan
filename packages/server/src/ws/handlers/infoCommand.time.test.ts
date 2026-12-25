import { describe, it, expect, vi } from 'vitest'
import { setupInfo } from './infoCommand.testutil.js'

/**
 * info:query 시간(time) — 원본 `prt_time`(command8.c:309). 게이트는 라이브·방 해석뿐이다. 게임 시각은
 * `deps.currentHour()`, 실제 시간은 벽시계 seam `deps.wallClockMs()`를 그대로 싣는다(스펙 §3.3, 계획 P8).
 * 오전·오후와 12시 표기는 클라이언트가 만든다.
 */

vi.mock('../../character/flags.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../character/flags.js')>()
  return { ...actual, composeCharacterFlags: vi.fn(actual.composeCharacterFlags) }
})

describe('시간 time', () => {
  it('게임 시각과 벽시계 epoch ms를 그대로 싣는다', () => {
    const h = setupInfo({ currentHour: 13, wallClockMs: 1766188800000 })

    expect(h.run({ action: 'time' })).toEqual([
      { type: 'info:result', action: 'time', gameHour: 13, realTimeMs: 1766188800000 },
    ])
  })

  it('게임 시각 0시도 변환 없이 싣는다', () => {
    const h = setupInfo({ currentHour: 0, wallClockMs: 5 })

    expect(h.run({ action: 'time' })).toEqual([
      { type: 'info:result', action: 'time', gameHour: 0, realTimeMs: 5 },
    ])
  })

  it('라이브 해석(방)이 실패하면 error{internal}로 끝내고 id를 반향한다', () => {
    const h = setupInfo({ roomless: true })

    const events = h.run({ action: 'time' })

    expect(events).toHaveLength(1)
    expect(events[0]).toMatchObject({ type: 'error', code: 'internal', correlationId: 'q1' })
  })
})
