import { describe, it, expect, vi } from 'vitest'
import type { Character, ServerEvent } from 'shared'
import { createCombatRegistry } from '../../combat/combatRegistry.js'
import { makeCharacter } from '../../world/characterFixtures.testutil.js'
import { F_SET, PDINVI, PINVIS } from '../../world/hexFlags.js'
import type { LiveCharacter } from '../../world/liveCharacterRegistry.js'
import { makeRoom } from '../../world/roomFixtures.testutil.js'
import type { SendToRoom } from '../roomBroadcast.js'
import { normalizeHandlerEvents } from '../router.js'
import { createSelfBuffHandler } from './selfBuff.js'

/**
 * skill:selfBuff 관찰 통지의 투명 필터(스펙 §3.2) — 행위자가 투명(PINVIS)이면 은둔감지(PDINVI)가 없는 관찰자는
 * `skill:selfBuffObserved`를 받지 않는다(잠력격발 #259 선례, `upDmg.invisibility.test.ts` 형식). 감지 관찰자는
 * 받고, 행위자 본인 응답 `skill:selfBuffResult`는 그대로다. 성공·실패 두 경로를 모두 본다.
 */

const NOW = 5000
const ACTOR = 'char-sb'
const OBSERVER = 'char-obs'
const SEER = 'char-seer'
/** 포졸(7)·L5·dex 17 → 성공률 42. 굴림 1은 성공, 43은 실패. */
const RANGER = 7
const SUCCESS_ROLL = 1
const FAIL_ROLL = 43

const INVISIBLE_FLAGS = F_SET('', PINVIS)
const SEER_FLAGS = F_SET('', PDINVI)

function setup(roll: number) {
  const character: Character = makeCharacter({
    _id: ACTOR,
    class: RANGER,
    level: 5,
    stats: [10, 17, 10, 10, 10],
    currentRoom: 5,
  })
  const entries = new Map<string, LiveCharacter>([[ACTOR, { character, inventory: [] }]])
  const room = makeRoom({ roomId: 5, occupants: new Set([ACTOR, OBSERVER, SEER]) })
  const flags: Readonly<Record<string, string>> = { [ACTOR]: INVISIBLE_FLAGS, [SEER]: SEER_FLAGS }
  const sendToRoom = vi.fn<SendToRoom>()
  const handler = createSelfBuffHandler({
    liveRegistry: {
      get: (id) => entries.get(id),
      register: (live) => {
        entries.set(live.character._id, live)
      },
    },
    combatRegistry: createCombatRegistry(),
    resolveRoom: () => room,
    now: () => NOW,
    markCharacterDirty: vi.fn(),
    selfBuffRng: () => roll,
    upDmgExpiry: () => 'none',
    resolveCharacterName: () => '가람',
    resolveActorFlags: (id) => flags[id] ?? '',
    sendToRoom,
    logger: { error: vi.fn() },
  })
  const events = normalizeHandlerEvents(
    handler({ type: 'skill:selfBuff', skill: 'haste' }, { accountId: 'a-1', characterId: ACTOR }),
  )
  return { sendToRoom, events }
}

/** 송신기 호출들을 `recipientId` 기준으로 풀어 실제로 받을 이벤트 목록을 돌려준다. */
function receivedBy(sendToRoom: ReturnType<typeof setup>['sendToRoom'], recipientId: string) {
  return sendToRoom.mock.calls
    .filter(([, , exclude]) => exclude?.has(recipientId) !== true)
    .map(([, event]) => (typeof event === 'function' ? event(recipientId) : event))
    .filter((event): event is ServerEvent => event !== undefined)
}

const CASES = [
  { label: '성공', roll: SUCCESS_ROLL, succeeded: true },
  { label: '실패', roll: FAIL_ROLL, succeeded: false },
] as const

describe.each(CASES)(
  'createSelfBuffHandler — 투명 행위자의 관찰 통지($label)',
  ({ roll, succeeded }) => {
    it('비감지 관찰자는 skill:selfBuffObserved를 받지 않는다', () => {
      const { sendToRoom } = setup(roll)

      expect(sendToRoom).toHaveBeenCalledTimes(1)
      expect(receivedBy(sendToRoom, OBSERVER)).toEqual([])
    })

    it('감지(PDINVI) 관찰자는 skill:selfBuffObserved를 받는다', () => {
      const { sendToRoom } = setup(roll)

      expect(receivedBy(sendToRoom, SEER)).toEqual([
        {
          type: 'skill:selfBuffObserved',
          skill: 'haste',
          actor: { characterId: ACTOR, name: '가람' },
          succeeded,
        },
      ])
    })

    it('행위자 본인은 관찰 이벤트를 받지 않고 본인 응답 skill:selfBuffResult는 그대로다', () => {
      const { sendToRoom, events } = setup(roll)

      expect(receivedBy(sendToRoom, ACTOR)).toEqual([])
      expect(events[0]).toEqual({ type: 'skill:selfBuffResult', skill: 'haste', succeeded })
    })
  },
)
