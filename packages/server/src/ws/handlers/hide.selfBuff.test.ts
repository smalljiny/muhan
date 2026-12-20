import { describe, it, expect, vi } from 'vitest'
import type { Character, RoomNode } from 'shared'
import { makeRoom } from '../../world/roomFixtures.testutil.js'
import type { LiveCharacter } from '../../world/liveCharacterRegistry.js'
import { createHideCooldowns } from '../hideCooldowns.js'
import { createHideHandler } from './hide.js'

/**
 * world:hide — 은신 성공률이 유효 민첩(`effectiveStatsAt`)을 읽는다(class-self-buff-skills §3.4 now 행).
 * 활보법 활성이면 민첩 +15가 `bonus[dex]`에 들어가 성공률이 오른다. 활성 기술이 없을 때의 값은
 * `hide.test.ts`가 그대로 고정한다.
 */

const NOW = 1000
const ACTOR = 'char-1'
const THIEF = 8
/** dex 17 → bonus 2. THIEF L5 chance = min(90, 5 + 6*2 + 3*2) = 23. */
const BASE_DEX = 17
/** 활보법 유효 dex 32 → bonus 5. chance = 5 + 12 + 15 = 32. */
const HASTE_CHANCE = 32

function makeCharacter(over: Partial<Character> = {}): Character {
  return {
    _id: ACTOR,
    name: '테스토스',
    class: THIEF,
    race: 1,
    stats: [10, BASE_DEX, 10, 10, 10],
    gold: 0,
    currentRoom: 5,
    hpCurrent: 20,
    mpCurrent: 20,
    level: 5,
    experience: 0,
    spells: new Array<number>(16).fill(0),
    realm: [0, 0, 0, 0],
    schemaVersion: 2,
    accountId: 'a-1',
    status: 'active',
    alignment: 1,
    dailyUses: { fullHeal: { cur: 10, lastReset: 0 } },
    ...over,
  }
}

function runHide(character: Character, roll: number) {
  const entries = new Map<string, LiveCharacter>([[ACTOR, { character, inventory: [] }]])
  const room: RoomNode = makeRoom({ roomId: 5, occupants: new Set([ACTOR]) })
  const handler = createHideHandler({
    liveRegistry: {
      get: (id) => entries.get(id),
      register: (l) => {
        entries.set(l.character._id, l)
      },
    },
    resolveRoom: () => room,
    now: () => NOW,
    markCharacterDirty: vi.fn(),
    stealthRng: () => roll,
    cooldowns: createHideCooldowns(),
    resolveCharacterName: () => '테스토스',
    sendToRoom: vi.fn(),
    resolveActorFlags: () => '',
    presence: { broadcastVisibility: vi.fn() },
    logger: { error: vi.fn() },
  })
  return handler({ type: 'world:hide' }, { accountId: 'a-1', characterId: ACTOR })
}

describe('createHideHandler — 유효 민첩(활보법)', () => {
  it('활성 기술이 없으면 굴림 32는 base 성공률 23을 넘어 실패한다', () => {
    expect(runHide(makeCharacter(), HASTE_CHANCE)).toEqual([
      { type: 'world:hid', succeeded: false },
    ])
  })

  it('활보법 활성이면 유효 민첩 보너스로 굴림 32가 성공한다', () => {
    const character = makeCharacter({
      selfBuffs: { haste: { until: NOW + 60, readyAt: NOW + 600 } },
    })

    expect(runHide(character, HASTE_CHANCE)).toEqual([{ type: 'world:hid', succeeded: true }])
  })

  it('정리 전 만료값(until < now)이면 base 민첩 결과와 같다', () => {
    const character = makeCharacter({
      selfBuffs: { haste: { until: NOW - 1, readyAt: NOW + 600 } },
    })

    expect(runHide(character, HASTE_CHANCE)).toEqual([{ type: 'world:hid', succeeded: false }])
  })
})
