import { describe, it, expect, vi } from 'vitest'
import { SPELL_NO, type Character } from 'shared'
import { makeCharacter } from '../../world/characterFixtures.testutil.js'
import type { LiveCharacter } from '../../world/liveCharacterRegistry.js'
import { F_ISSET, PINVIS } from '../../world/hexFlags.js'
import { composeCharacterFlags } from '../../character/flags.js'
import { assemblePlayerCombatState } from '../../combat/assemblePlayerCombatState.js'
import type { ReleaseInvisibility } from '../invisibilityRelease.js'
import { castUnveil } from './castUnveil.js'

/**
 * 시전 경로 공용 투명 해제 단계(#229, PD9) — 게이트 ⑧ 통과 뒤 해제하고, 엔트리가 바뀌었으면 같은 `now`로
 * flags를 다시 합성해 같은 carry로 전투상태를 재조립한다. 활성 해제면 응답 선두 이벤트에 `world:unveiled`를 싣는다.
 */

const NOW = 200
const CASTER = 'char-1'
const SINVIS_KEY = String(SPELL_NO.SINVIS)

function entry(character: Character): LiveCharacter {
  return { character, inventory: [] }
}

function inputFor(live: LiveCharacter) {
  const flags = composeCharacterFlags(live.character, NOW)
  const registered = assemblePlayerCombatState(live, flags, undefined)
  registered.mpCurrent = 3
  registered.nextCastAt = NOW + 9
  const state = assemblePlayerCombatState(live, flags, {
    hpCurrent: registered.hpCurrent,
    mpCurrent: registered.mpCurrent,
    nextAttackAt: registered.nextAttackAt,
    nextCastAt: registered.nextCastAt,
    charmList: [],
    charmedPlayers: [],
    charmedUntil: 0,
  })
  return { casterId: CASTER, live, flags, state, registered, now: NOW }
}

const invisibleCaster = (until: number): LiveCharacter =>
  entry(makeCharacter({ _id: CASTER, name: '은둔자', buffs: { [SINVIS_KEY]: { until } } }))

const released = (live: LiveCharacter): LiveCharacter => ({
  ...live,
  character: { ...live.character, buffs: {} },
})

describe('castUnveil', () => {
  it('활성 해제면 해제 엔트리·재합성 flags·재조립 state(carry 유지)와 world:unveiled 선두 이벤트를 돌려준다', () => {
    const live = invisibleCaster(NOW + 10)
    const input = inputFor(live)
    expect(F_ISSET(input.flags, PINVIS)).toBe(true)
    const next = released(live)
    const releaseInvisibility = vi.fn<ReleaseInvisibility>(() => ({ live: next, unveiled: true }))

    const result = castUnveil({ releaseInvisibility }, { ...input, cause: 'offensive' })

    expect(releaseInvisibility).toHaveBeenCalledWith(CASTER, 'offensive')
    expect(result.live).toBe(next)
    expect(F_ISSET(result.flags, PINVIS)).toBe(false)
    expect(result.flags).toBe(composeCharacterFlags(next.character, NOW))
    expect(result.state).not.toBe(input.state)
    expect(F_ISSET(result.state.flags, PINVIS)).toBe(false)
    expect(result.state.mpCurrent).toBe(3)
    expect(result.state.nextCastAt).toBe(NOW + 9)
    expect(result.lead).toEqual([
      {
        type: 'world:unveiled',
        actor: { characterId: CASTER, name: '은둔자' },
        cause: 'offensive',
      },
    ])
  })

  it('만료 엔트리 정리(엔트리 변경·unveiled false)면 재조립하되 선두 이벤트는 없다', () => {
    const live = invisibleCaster(NOW - 1)
    const input = inputFor(live)
    const next = released(live)

    const result = castUnveil(
      { releaseInvisibility: () => ({ live: next, unveiled: false }) },
      { ...input, cause: 'fear' },
    )

    expect(result.live).toBe(next)
    expect(result.state).not.toBe(input.state)
    expect(result.lead).toEqual([])
  })

  it('엔트리가 바뀌지 않았으면 입력 flags·state를 그대로 돌려준다', () => {
    const live = entry(makeCharacter({ _id: CASTER }))
    const input = inputFor(live)

    const result = castUnveil(
      { releaseInvisibility: () => ({ live, unveiled: false }) },
      { ...input, cause: 'blind' },
    )

    expect(result).toEqual({ live, flags: input.flags, state: input.state, lead: [] })
    expect(result.state).toBe(input.state)
  })

  it('헬퍼가 undefined(미연결·미등록)를 돌려주면 입력 엔트리로 폴백한다', () => {
    const live = invisibleCaster(NOW + 10)
    const input = inputFor(live)

    const result = castUnveil(
      { releaseInvisibility: () => ({ live: undefined, unveiled: false }) },
      { ...input, cause: 'silence' },
    )

    expect(result.live).toBe(live)
    expect(result.state).toBe(input.state)
    expect(result.lead).toEqual([])
  })
})
