import { describe, it, expect, vi } from 'vitest'
import type { Character, ServerEvent } from 'shared'
import { createCombatRegistry } from '../../combat/combatRegistry.js'
import { makeCharacter } from '../../world/characterFixtures.testutil.js'
import { F_SET, PDINVI, PINVIS } from '../../world/hexFlags.js'
import type { LiveCharacter } from '../../world/liveCharacterRegistry.js'
import { makeRoom } from '../../world/roomFixtures.testutil.js'
import type { SendToRoom } from '../roomBroadcast.js'
import { normalizeHandlerEvents } from '../router.js'
import { createUpDmgHandler } from './upDmg.js'

/**
 * combat:upDmg 관찰 통지의 투명 필터(스펙 G1, §3.3, D1). 행위자가 관찰자에게 `isInvisibleTo`면 그 관찰자는
 * `combat:upDmgObserved`를 받지 않는다(#229 D13 방식). 감지(PDINVI) 관찰자는 받고, 행위자 본인 응답
 * `combat:upDmgResult`는 그대로다. 성공·실패 두 경로를 모두 본다(선례: `attack.invisibility.test.ts`).
 */

const NOW = 5000
const ACTOR = 'char-up'
const OBSERVER = 'char-obs'
const SEER = 'char-seer'
/** 무적 클래스·L5·dex 17 → 성공률 42. 굴림 1은 성공, 43은 실패. */
const INVINCIBLE = 9
const SUCCESS_ROLL = 1
const FAIL_ROLL = 43

const INVISIBLE_FLAGS = F_SET('', PINVIS)
const SEER_FLAGS = F_SET('', PDINVI)

function setup(roll: number) {
  const character: Character = makeCharacter({
    _id: ACTOR,
    class: INVINCIBLE,
    level: 5,
    stats: [10, 17, 10, 10, 10],
    currentRoom: 5,
  })
  const entries = new Map<string, LiveCharacter>([[ACTOR, { character, inventory: [] }]])
  const room = makeRoom({ roomId: 5, occupants: new Set([ACTOR, OBSERVER, SEER]) })
  const flags: Readonly<Record<string, string>> = { [ACTOR]: INVISIBLE_FLAGS, [SEER]: SEER_FLAGS }
  const sendToRoom = vi.fn<SendToRoom>()
  const handler = createUpDmgHandler({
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
    upDmgRng: () => roll,
    upDmgExpiry: () => 'none',
    resolveCharacterName: () => '가람',
    resolveActorFlags: (id) => flags[id] ?? '',
    sendToRoom,
    logger: { error: vi.fn() },
  })
  const events = normalizeHandlerEvents(
    handler({ type: 'combat:upDmg' }, { accountId: 'a-1', characterId: ACTOR }),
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

describe.each(CASES)('createUpDmgHandler — 투명 행위자의 관찰 통지($label)', ({ roll, succeeded }) => {
  it('비감지 관찰자는 combat:upDmgObserved를 받지 않는다', () => {
    const { sendToRoom } = setup(roll)

    expect(sendToRoom).toHaveBeenCalledTimes(1)
    expect(receivedBy(sendToRoom, OBSERVER)).toEqual([])
  })

  it('감지(PDINVI) 관찰자는 combat:upDmgObserved를 받는다', () => {
    const { sendToRoom } = setup(roll)

    expect(receivedBy(sendToRoom, SEER)).toEqual([
      { type: 'combat:upDmgObserved', actor: { characterId: ACTOR, name: '가람' }, succeeded },
    ])
  })

  it('행위자 본인 응답 combat:upDmgResult는 그대로다', () => {
    const { events } = setup(roll)

    expect(events[0]).toEqual({ type: 'combat:upDmgResult', succeeded })
  })
})
