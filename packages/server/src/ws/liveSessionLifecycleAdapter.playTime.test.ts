import { describe, it, expect, vi } from 'vitest'
import type { Character } from 'shared'
import { assemblePlayerCombatState } from '../combat/assemblePlayerCombatState.js'
import { composeCharacterFlags } from '../character/flags.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import type { LiveCharacter } from '../world/liveCharacterRegistry.js'
import { createLiveSessionLifecycleAdapter } from './liveSessionLifecycleAdapter.js'
import type { DisconnectReason } from './sessionRegistry.js'

/**
 * 세션 종료의 누적 접속 시간 정산(vote-booth-ballot 스펙 §3.2.3) — 원본 `uninit_ply`가 종료 때 `update_ply`를
 * 부르는 것(player.c:325)과 같다. 순서는 되쓰기 → 정산 → 등록 → 마킹 → release다.
 */

const ID = 'char-1'

function setup(settlePlayTime?: (characterId: string, character: Character) => Character) {
  const calls: string[] = []
  const character = makeCharacter({ _id: ID, hpCurrent: 42 })
  const state = assemblePlayerCombatState(
    { character, inventory: [] },
    composeCharacterFlags(character, 0),
  )
  state.hpCurrent = 9
  const getCombat = vi.fn(() => {
    calls.push('combat')
    return state
  })
  const register = vi.fn((_live: LiveCharacter) => void calls.push('register'))
  const mark = vi.fn((_id: string, _character: Character) => void calls.push('mark'))
  const release = vi.fn((_id: string) => void calls.push('release'))
  const settle =
    settlePlayTime === undefined
      ? undefined
      : vi.fn((id: string, doc: Character) => {
          calls.push('settle')
          return settlePlayTime(id, doc)
        })
  const adapter = createLiveSessionLifecycleAdapter({
    liveRegistry: { get: () => ({ character, inventory: [] }), register },
    combatRegistry: { get: getCombat },
    markCharacterDirty: mark,
    release,
    ...(settle === undefined ? {} : { settlePlayTime: settle }),
  })
  const end = (reason: DisconnectReason): void =>
    adapter.onSessionEnd({ accountId: 'acct-1', characterId: ID, reason })
  return { calls, register, mark, release, settle, end }
}

describe('createLiveSessionLifecycleAdapter — 누적 접속 시간 정산', () => {
  it.each<DisconnectReason>(['shutdown', 'quit', 'graceExpired', 'restricted'])(
    'reason=%s: 되쓴 문서를 정산하고 그 문서를 등록·마킹한 뒤 release한다(player.c:325)',
    (reason) => {
      const h = setup((_id, doc) => ({ ...doc, playedSeconds: 45 }))

      h.end(reason)

      expect(h.calls).toEqual(['combat', 'settle', 'register', 'mark', 'release'])
      expect(h.settle).toHaveBeenCalledWith(ID, expect.objectContaining({ hpCurrent: 9 }))
      const settled = h.settle?.mock.results[0]?.value as Character
      expect(settled).toMatchObject({ hpCurrent: 9, playedSeconds: 45 })
      expect(h.register.mock.calls[0]?.[0].character).toBe(settled)
      expect(h.mark.mock.calls[0]?.[1]).toBe(settled)
      expect(h.release).toHaveBeenCalledWith(ID)
    },
  )

  it('settlePlayTime이 없으면 되쓴 문서를 그대로 등록·마킹하고 키를 만들지 않는다', () => {
    const h = setup()

    h.end('quit')

    expect(h.calls).toEqual(['combat', 'register', 'mark', 'release'])
    const registered = h.register.mock.calls[0]?.[0].character
    expect(registered).toMatchObject({ hpCurrent: 9 })
    expect(registered).not.toHaveProperty('playedSeconds')
    expect(h.mark.mock.calls[0]?.[1]).toBe(registered)
  })
})
