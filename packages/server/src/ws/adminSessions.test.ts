import { describe, expect, it, vi } from 'vitest'
import { createAdminSessions } from './adminSessions.js'
import { createConnectionContext, type ConnectionContext } from './connection.js'
import { createSessionRegistry } from './sessionRegistry.js'

/** 운영자가 보는 접속 목록(essential-admin-commands 스펙 §3.4). */

function setup() {
  const registry = createSessionRegistry({ clearTimeoutFn: vi.fn() })
  let nowMs = 0
  const sessions = createAdminSessions({ registry, now: () => nowMs })
  const connect = (lastCommandAt: number | null): ConnectionContext => ({
    ...createConnectionContext(),
    lastCommandAt,
  })
  return {
    registry,
    sessions,
    connect,
    enter: (characterId: string, lastCommandAt: number | null = 0) =>
      registry.register(characterId, `acc-${characterId}`, connect(lastCommandAt), terminate),
    setNow: (ms: number) => {
      nowMs = ms
    },
  }
}
const terminate = vi.fn()
const noTimer = () => 0 as unknown as NodeJS.Timeout

describe('createAdminSessions — list', () => {
  it('들어온 차례로 준다', () => {
    const h = setup()
    h.enter('b')
    h.enter('a')
    h.enter('c')

    expect(h.sessions.list().map(({ characterId }) => characterId)).toEqual(['b', 'a', 'c'])
  })

  it('끊겨 기다리는 사람은 자리를 지키고 마지막 명령부터 잰다', () => {
    const h = setup()
    const first = h.enter('a', 1_000)
    h.enter('b', 4_000)

    h.registry.markLinkDead(first, noTimer)
    h.setNow(11_000)

    expect(h.sessions.list()).toEqual([
      { characterId: 'a', idleSeconds: 10, disconnected: true },
      { characterId: 'b', idleSeconds: 7, disconnected: false },
    ])
  })

  it('다시 붙으면 새 연결의 시각으로 재고 끊김을 거둔다', () => {
    const h = setup()
    const dead = h.registry.markLinkDead(h.enter('a', 0), noTimer)
    if (dead === null) throw new Error('끊긴 바인딩이 없다')

    h.registry.rebind(dead, h.connect(8_000))
    h.setNow(10_000)

    expect(h.sessions.list()).toEqual([{ characterId: 'a', idleSeconds: 2, disconnected: false }])
  })

  it.each([
    [0, 0],
    [999, 0],
    [1_000, 1],
    [59_999.9, 59],
  ])('지난 %d밀리초는 내림해 %i초다', (elapsed, idleSeconds) => {
    const h = setup()
    h.enter('a', 500)
    h.setNow(500 + elapsed)

    expect(h.sessions.list()).toMatchObject([{ idleSeconds }])
  })

  it('적힌 시각이 없으면 0초다', () => {
    const h = setup()
    h.enter('a', null)
    h.setNow(5_000)

    expect(h.sessions.list()).toMatchObject([{ idleSeconds: 0 }])
  })

  it('아무도 없으면 빈 목록이다', () => {
    expect(setup().sessions.list()).toEqual([])
  })
})
