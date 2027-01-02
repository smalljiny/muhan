import { describe, expect, it, vi } from 'vitest'
import { createLiveWorldWiring } from './liveWorldWiring.js'
import { makeBundle, makeCharacter, makeRoom } from './liveWorldWiring.testutil.js'

/** 싸움 상태 통지기 조립 — 진입 바인딩의 통지기가 세션 종결에서 기억을 지운다. */

const ME = 'char-1'

/** 진입해 거짓을 기억한 뒤의 조립. */
function entered() {
  const h = makeBundle(new Map([[100, makeRoom(100)]]))
  const sendToCharacter = vi.fn(() => true)
  const wiring = createLiveWorldWiring(h.bundle, { sendToCharacter })
  const { entry, combatState } = wiring.liveWorldBinding
  const live = { character: makeCharacter(ME, 100), inventory: [] }
  entry.place(live)
  combatState.enter(ME)
  const end = () =>
    wiring.lifecyclePort.onSessionEnd({ accountId: 'acct-1', characterId: ME, reason: 'quit' })
  const sent = () => {
    sendToCharacter.mockClear()
    combatState.sync(ME)
    return sendToCharacter.mock.calls
  }
  return { h, entry, live, end, sent }
}

const REMEMBERED_NOTHING = [[ME, { type: 'combat:state', fighting: false, opponentIds: [] }]]

describe('createLiveWorldWiring — 싸움 상태의 기억', () => {
  it('종결하면 기억을 지우고, 종결 뒤의 검사는 보내지 않는다', () => {
    const { entry, live, end, sent } = entered()
    expect(sent()).toEqual([])

    end()
    expect(sent()).toEqual([])
    entry.place(live)
    expect(sent()).toEqual(REMEMBERED_NOTHING)
  })

  it('점유 해제가 던져도 기억은 지워져 있다', () => {
    const { h, end, sent } = entered()
    vi.spyOn(h.liveRegistry, 'remove').mockImplementationOnce(() => {
      throw new Error('해제 실패')
    })
    expect(end).toThrow('해제 실패')
    expect(sent()).toEqual(REMEMBERED_NOTHING)
  })
})
