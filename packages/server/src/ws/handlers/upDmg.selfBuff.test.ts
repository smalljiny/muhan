import { describe, it, expect, vi } from 'vitest'
import type { Character, ServerEvent } from 'shared'
import { assemblePlayerCombatState } from '../../combat/assemblePlayerCombatState.js'
import { createCombatRegistry } from '../../combat/combatRegistry.js'
import { composeCharacterFlags } from '../../character/flags.js'
import { makeCharacter as makeCharacterFixture } from '../../world/characterFixtures.testutil.js'
import type { LiveCharacter } from '../../world/liveCharacterRegistry.js'
import { makeRoom } from '../../world/roomFixtures.testutil.js'
import { createUpDmgHandler } from './upDmg.js'

/**
 * combat:upDmg — 잠력격발 성공률 `min(85, circle*20 + bonus[dex])`의 민첩이 유효 민첩(`effectiveStatsAt`)이다
 * (class-self-buff-skills D7). 활성 기술이 없을 때의 값은 `upDmg.test.ts`가 그대로 고정한다.
 *
 * 무적 L5 dex 17(bonus 2) → chance 42. 활보법 유효 dex 32(bonus 5) → chance 45. 굴림 45로 경계를 본다.
 */

const NOW = 5000
const ACTOR = 'char-up'
const INVINCIBLE = 9
const HASTE_CHANCE = 45

function makeCharacter(over: Partial<Character> = {}): Character {
  return makeCharacterFixture({
    _id: ACTOR,
    class: INVINCIBLE,
    level: 5,
    stats: [10, 17, 10, 10, 10],
    currentRoom: 5,
    hpCurrent: 3,
    mpCurrent: 2,
    ...over,
  })
}

function runUpDmg(
  character: Character,
  roll: number,
): ServerEvent | readonly ServerEvent[] | undefined {
  const entries = new Map<string, LiveCharacter>()
  const live: LiveCharacter = { character, inventory: [] }
  entries.set(ACTOR, live)
  const combatRegistry = createCombatRegistry()
  combatRegistry.register(assemblePlayerCombatState(live, composeCharacterFlags(character, NOW)))
  const room = makeRoom({ roomId: 5, occupants: new Set([ACTOR]) })
  const handler = createUpDmgHandler({
    liveRegistry: {
      get: (id) => entries.get(id),
      register: (l) => {
        entries.set(l.character._id, l)
      },
    },
    combatRegistry,
    resolveRoom: () => room,
    now: () => NOW,
    markCharacterDirty: vi.fn(),
    upDmgRng: () => roll,
    upDmgExpiry: () => 'none',
    resolveCharacterName: () => '가람',
    resolveActorFlags: () => '',
    sendToRoom: vi.fn(),
    logger: { error: vi.fn() },
  })
  return handler({ type: 'combat:upDmg' }, { accountId: 'a-1', characterId: ACTOR })
}

/** 응답 첫 이벤트의 성공 여부. */
function succeeded(result: ServerEvent | readonly ServerEvent[] | undefined): unknown {
  const first = ([] as ServerEvent[]).concat(result ?? [])[0]
  return first?.type === 'combat:upDmgResult' ? first.succeeded : first
}

describe('createUpDmgHandler — 유효 민첩(활보법, D7)', () => {
  it('활성 기술이 없으면 굴림 45는 base 성공률 42를 넘어 실패한다', () => {
    expect(succeeded(runUpDmg(makeCharacter(), HASTE_CHANCE))).toBe(false)
  })

  it('활보법 활성이면 유효 민첩 보너스로 굴림 45가 성공한다', () => {
    const character = makeCharacter({
      selfBuffs: { haste: { until: NOW + 60, readyAt: NOW + 600 } },
    })

    expect(succeeded(runUpDmg(character, HASTE_CHANCE))).toBe(true)
  })

  it('정리 전 만료값(until < now)이면 base 민첩 결과와 같다', () => {
    const character = makeCharacter({
      selfBuffs: { haste: { until: NOW - 1, readyAt: NOW + 600 } },
    })

    expect(succeeded(runUpDmg(character, HASTE_CHANCE))).toBe(false)
  })
})
