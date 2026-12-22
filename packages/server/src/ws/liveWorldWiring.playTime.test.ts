import { describe, it, expect, vi } from 'vitest'
import type { PlayTimeHandler } from '../world/playTimeBinding.js'
import { createLiveWorldWiring } from './liveWorldWiring.js'
import type { LiveWorldWiringBundle } from './liveWorldWiringBundle.js'
import { makeBundle, makeCharacter, makeRoom } from './combatWiring.testutil.js'

/**
 * 누적 접속 시간 조립(vote-booth-ballot 스펙 §3.2.4) — 처리기와 세션 종료 정산이 같은 원장을 쓴다. 원장이 갈리면
 * 정산이 찾을 기준점이 없어 남은 초가 빠진다(원본은 `lasttime[LT_HOURS]` 하나를 둘이 쓴다, player.c:325·348-358).
 */

const ID = 'char-1'

function setup(overrides: Partial<LiveWorldWiringBundle> = {}) {
  const character = makeCharacter(ID, 4)
  const h = makeBundle(new Map([[4, makeRoom(4)]]), character, overrides)
  const wiring = createLiveWorldWiring(h.bundle, { sendToCharacter: vi.fn() })
  const place = (): void => {
    wiring.liveWorldBinding.entry.place({ character, inventory: [] })
  }
  const end = (): void =>
    wiring.lifecyclePort.onSessionEnd({ accountId: 'acct-1', characterId: ID, reason: 'quit' })
  const lastSnapshot = (): unknown => h.markDirty.mock.calls.at(-1)?.[2]
  return { ...h, place, end, lastSnapshot }
}

describe('createLiveWorldWiring — 누적 접속 시간 조립', () => {
  it('bindPlayTime이 처리기 함수를 정확히 1회 받는다', () => {
    const bindPlayTime = vi.fn<(handler: PlayTimeHandler) => void>()

    setup({ bindPlayTime })

    expect(bindPlayTime).toHaveBeenCalledTimes(1)
    expect(bindPlayTime.mock.calls[0]?.[0]).toBeTypeOf('function')
  })

  it('처리기와 세션 종료가 같은 원장을 써 남은 초가 한 번만 더해진다', () => {
    const clock = { ms: 1_765_000_000_000 }
    const bindPlayTime = vi.fn<(handler: PlayTimeHandler) => void>()
    const h = setup({ bindPlayTime, wallNowMs: () => clock.ms })
    const handler = bindPlayTime.mock.calls[0]?.[0]
    if (handler === undefined) throw new Error('처리기가 바인딩되지 않았다')
    h.place()

    handler(1)
    clock.ms += 25_000
    handler(2)
    expect(h.liveRegistry.get(ID)?.character.playedSeconds).toBe(25)
    clock.ms += 7_000
    h.end()

    expect(h.lastSnapshot()).toMatchObject({ _id: ID, playedSeconds: 32 })
  })

  it('bindPlayTime이 없으면 throw 없이 조립되고 종료 스냅샷에 키가 없다', () => {
    const h = setup()
    h.place()

    h.end()

    expect(h.lastSnapshot()).toMatchObject({ _id: ID })
    expect(h.lastSnapshot()).not.toHaveProperty('playedSeconds')
  })
})
