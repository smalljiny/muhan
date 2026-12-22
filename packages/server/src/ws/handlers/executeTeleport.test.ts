import { describe, it, expect, vi, beforeEach } from 'vitest'
import { SPELL_NO, type Character, type ClientCommand, type ServerEvent } from 'shared'
import { composeCharacterFlags } from '../../character/flags.js'
import { assemblePlayerCombatState } from '../../combat/assemblePlayerCombatState.js'
import { maxRollRng } from '../../combat/dice.testutil.js'
import { SUPPORT_SPELLS } from '../../magic/supportSpells.js'
import { makeObjectInstance } from '../../items/objectFixtures.testutil.js'
import { projectRoomView } from '../../world/roomView.js'
import { castCommand, expectWireValid } from '../castFixtures.testutil.js'
import { receivedBy } from './attack.testutil.js'
import { createCastHandler } from './cast.js'
import { registerCombat } from './castSupport.testutil.js'
import { executeSupportSpell, type SupportExecutionInput } from './executeSupportSpell.js'
import { actor, eventsOf, liveOf, typesOf } from './itemUse.testutil.js'
import {
  ALLY_ID,
  DESTINATION_ID,
  makeAlly,
  makeDestination,
  makeWatcher,
  RESIDENT_ID,
  RESISTING,
  setupTeleport,
  TELEPORT,
  WATCHER_ID,
  type TeleportScene,
} from './teleport.testutil.js'

/**
 * 축지법 실행 — 시전 핸들러를 거쳐 도력·저항·통지·이동 순서를 본다(magic4.c:262-386, 스펙 §3.4).
 * 표시 문구는 클라이언트 몫이라 이벤트만 고정한다.
 */

vi.mock('../../character/flags.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../character/flags.js')>()
  return { ...actual, composeCharacterFlags: vi.fn(actual.composeCharacterFlags) }
})

beforeEach(() => {
  vi.clearAllMocks()
})

const CASTER_ID = actor.characterId
const SOURCE_ID = 1
const MANA = 20
const ON_SELF = castCommand(TELEPORT, { id: 'req-1' })
const ON_ALLY = castCommand(TELEPORT, { target: '조력자', id: 'req-1' })

function cast(h: TeleportScene, command: ClientCommand): readonly ServerEvent[] {
  return eventsOf(createCastHandler(h.itemDeps)(command, actor))
}

function entryOf(h: TeleportScene, id: string) {
  const live = h.liveRegistry.get(id)
  if (live === undefined) throw new Error(`라이브 엔트리 없음: ${id}`)
  return live
}

/** 저장 표시된 문서를 순서대로 — `[id, currentRoom]`. */
const savedRooms = (h: TeleportScene) =>
  h.markCharacterDirty.mock.calls.map(([id, doc]: [string, Character]) => [id, doc.currentRoom])

const cooldownOf = (h: TeleportScene) => h.combatRegistry.get(CASTER_ID)?.nextCastAt ?? 0

/** 아무도 움직이지 않았다 — 점유·위치·이동 방송. */
function expectNobodyMoved(h: TeleportScene): void {
  expect([...h.room.occupants]).toEqual([CASTER_ID, ALLY_ID, WATCHER_ID])
  expect(liveOf(h).character.currentRoom).toBe(SOURCE_ID)
  expect(h.relocate.broadcastLeave).not.toHaveBeenCalled()
}

describe('축지법 — 다른 사람', () => {
  it('대상 통지 → 관찰 통지 → 이동 → 대상의 도착 방 화면 순이고 시전자는 결과와 능력치만 받는다', () => {
    const h = setupTeleport()
    const events = cast(h, ON_ALLY)

    expect(h.timeline).toEqual([
      `magic:received→${ALLY_ID}`,
      `magic:observed→${WATCHER_ID}`,
      `leave:${SOURCE_ID}`,
      `join:${DESTINATION_ID}`,
      `world:room→${ALLY_ID}`,
    ])
    expect(typesOf(events)).toEqual(['magic:cast', 'character:stats'])
    expect(events[0]).toEqual({
      type: 'magic:cast',
      outcome: 'restored',
      spellName: TELEPORT,
      effect: { kind: 'teleport', resisted: false },
      target: { kind: 'player', name: '조력자' },
    })
    const received = receivedBy(h.sendToCharacter, ALLY_ID)
    expect(received[0]).toMatchObject({ effect: { kind: 'teleport', resisted: false } })
    expect(received[1]).toMatchObject({ roomId: DESTINATION_ID, name: '도착방' })
    expectWireValid([...events, ...received, ...receivedBy(h.sendToCharacter, WATCHER_ID)])
    expect(liveOf(h).character.mpCurrent).toBe(50 - MANA)
    expect(cooldownOf(h)).toBeGreaterThan(h.now)
  })

  it('대상은 위치만 바뀌고 시전자는 제자리다', () => {
    const h = setupTeleport()
    const possession = makeObjectInstance({ _id: 'ally-item' })
    h.liveRegistry.register({ ...entryOf(h, ALLY_ID), inventory: [possession] })
    const before = entryOf(h, ALLY_ID)

    cast(h, ON_ALLY)

    expect(entryOf(h, ALLY_ID)).toEqual({
      character: { ...before.character, currentRoom: DESTINATION_ID },
      inventory: [possession],
    })
    expect(liveOf(h).character.currentRoom).toBe(SOURCE_ID)
    expect([...h.room.occupants]).toEqual([CASTER_ID, WATCHER_ID])
    expect(savedRooms(h)).toEqual([
      [CASTER_ID, SOURCE_ID],
      [ALLY_ID, DESTINATION_ID],
    ])
  })

  it('전투 중이던 대상의 전투상태(HP·MP)는 그대로다', () => {
    const h = setupTeleport()
    registerCombat(h, ALLY_ID, 9)
    const state = h.combatRegistry.get(ALLY_ID)
    const snapshot = { ...state }

    cast(h, ON_ALLY)

    expect(entryOf(h, ALLY_ID).character.currentRoom).toBe(DESTINATION_ID)
    expect(h.combatRegistry.get(ALLY_ID)).toBe(state)
    expect({ ...state }).toEqual(snapshot)
  })

  it('목적지는 대상이 아니라 시전자 레벨로 거른다', () => {
    const rooms = [makeDestination({ roomId: 600, lolevel: 80 }), makeDestination({ hilevel: 60 })]
    const h = setupTeleport({ rooms, others: [makeAlly({ level: 100 })] })

    cast(h, ON_ALLY)

    expect(entryOf(h, ALLY_ID).character.currentRoom).toBe(DESTINATION_ID)
  })
})

describe('축지법 — 저항', () => {
  it('도력만 쓰고 시전자와 대상에게만 알린다. 이동도 대기시간도 없다', () => {
    const h = setupTeleport({ others: [makeAlly(RESISTING), makeWatcher()] })
    const target = entryOf(h, ALLY_ID)
    const events = cast(h, ON_ALLY)

    expect(typesOf(events)).toEqual(['magic:cast', 'character:stats'])
    expect(events[0]).toMatchObject({
      outcome: 'restored',
      effect: { kind: 'teleport', resisted: true },
      target: { kind: 'player', name: '조력자' },
    })
    expect(h.timeline).toEqual([`magic:received→${ALLY_ID}`])
    const received = receivedBy(h.sendToCharacter, ALLY_ID)
    expect(received[0]).toMatchObject({ effect: { kind: 'teleport', resisted: true } })
    expectWireValid([...events, ...received])
    expect(liveOf(h).character.mpCurrent).toBe(50 - MANA)
    expect(events[1]).toMatchObject({ mpCurrent: 50 - MANA })
    expect(savedRooms(h)).toEqual([[CASTER_ID, SOURCE_ID]])
    expect(entryOf(h, ALLY_ID)).toBe(target)
    expect(cooldownOf(h)).toBe(0)
    expectNobodyMoved(h)
  })

  it('저항은 대상의 현재 문서로 본다 — 끝난 보마진은 막지 못한다', () => {
    const expired = makeAlly({ buffs: { [SPELL_NO.SRMAGI]: { until: 1 } } })
    const h = setupTeleport({ others: [expired] })

    expect(cast(h, ON_ALLY)[0]).toMatchObject({ effect: { resisted: false } })
    expect(entryOf(h, ALLY_ID).character.currentRoom).toBe(DESTINATION_ID)
  })

  it('보마진이 걸린 시전자의 자기 시전은 저항하지 않는다', () => {
    const h = setupTeleport({ character: RESISTING })

    expect(cast(h, ON_SELF)[0]).toMatchObject({ effect: { resisted: false } })
    expect(liveOf(h).character.currentRoom).toBe(DESTINATION_ID)
  })
})

describe('축지법 — 자기', () => {
  it('관찰 통지 뒤에 옮기고 응답 끝에 도착 방 화면을 싣는다', () => {
    const h = setupTeleport()
    const events = cast(h, ON_SELF)

    expect(h.timeline).toEqual([
      `magic:observed→${ALLY_ID}`,
      `magic:observed→${WATCHER_ID}`,
      `leave:${SOURCE_ID}`,
      `join:${DESTINATION_ID}`,
    ])
    expect(typesOf(events)).toEqual(['magic:cast', 'character:stats', 'world:room'])
    expect(events[0]).toMatchObject({
      effect: { kind: 'teleport', resisted: false },
      target: { kind: 'self' },
    })
    const arrived = h.itemDeps.resolveRoom(CASTER_ID)
    if (arrived === undefined) throw new Error('도착 방 없음')
    expect(events[2]).toEqual({
      type: 'world:room',
      ...projectRoomView(arrived, h.itemDeps, CASTER_ID),
    })
    expectWireValid(events)
    expect([...arrived.occupants]).toEqual([RESIDENT_ID, CASTER_ID])
    expect(cooldownOf(h)).toBeGreaterThan(h.now)
  })

  it('줄어든 도력과 새 위치가 함께 남고 마지막 저장 표시가 라이브 문서다', () => {
    const h = setupTeleport()
    cast(h, ON_SELF)

    const { character } = liveOf(h)
    expect(character).toMatchObject({ mpCurrent: 50 - MANA, currentRoom: DESTINATION_ID })
    expect(h.markCharacterDirty.mock.calls.at(-1)).toEqual([CASTER_ID, character])
  })

  it('전투 중이면 전투상태의 HP와 줄어든 도력이 이동 뒤에도 남는다', () => {
    const h = setupTeleport()
    registerCombat(h, CASTER_ID, 9)

    cast(h, ON_SELF)

    const vitals = { hpCurrent: 9, mpCurrent: 50 - MANA }
    expect(liveOf(h).character).toMatchObject({ ...vitals, currentRoom: DESTINATION_ID })
    expect(h.combatRegistry.get(CASTER_ID)).toMatchObject(vitals)
  })
})

describe('축지법 — 실패', () => {
  it('spell_fail이면 도력만 줄고 아무도 움직이지 않는다', () => {
    const h = setupTeleport({ rng: maxRollRng, character: { level: 1 } })
    const events = cast(h, ON_ALLY)

    expect(typesOf(events)).toEqual(['magic:cast', 'character:stats'])
    expect(events[0]).toEqual({ type: 'magic:cast', outcome: 'failed', spellName: TELEPORT })
    expect(liveOf(h).character.mpCurrent).toBe(50 - MANA)
    expect(h.timeline).toEqual([])
    expect(cooldownOf(h)).toBe(0)
    expectNobodyMoved(h)
  })

  it.each([
    ['자기', ON_SELF],
    ['다른 사람', ON_ALLY],
  ])('갈 수 있는 방이 없으면 도력을 쓰기 전에 internal로 끝난다 — %s', (_label, command) => {
    const h = setupTeleport({ rooms: [makeDestination({ lolevel: 51 })] })
    const before = liveOf(h)
    const events = cast(h, command)

    expect(events).toEqual([
      expect.objectContaining({ type: 'error', code: 'internal', correlationId: 'req-1' }),
    ])
    expect(liveOf(h)).toBe(before)
    expect(h.combatRegistry.get(CASTER_ID)).toBeUndefined()
    expect(h.rngSpy).not.toHaveBeenCalled()
    expect(h.markCharacterDirty).not.toHaveBeenCalled()
    expectNobodyMoved(h)
  })

  it('대상 라이브 엔트리가 없으면 도력을 쓰기 전에 internal로 끝난다', () => {
    const h = setupTeleport()
    const live = liveOf(h)
    const spell = SUPPORT_SPELLS.get(SPELL_NO.STELEP)
    if (spell === undefined) throw new Error('축지법 행 없음')
    const state = assemblePlayerCombatState(live, composeCharacterFlags(live.character, h.now))
    const input: SupportExecutionInput = {
      casterId: CASTER_ID,
      live,
      room: h.room,
      now: h.now,
      correlationId: 'req-1',
      spell: { spell, spellName: TELEPORT },
      state,
      target: { kind: 'player', characterId: ALLY_ID, name: '조력자' },
      delivery: 'cast',
      dailyNext: undefined,
    }
    h.liveRegistry.remove(ALLY_ID)

    const result = executeSupportSpell(h.itemDeps, input)

    expect(result.succeeded).toBe(false)
    expect(result.events).toEqual([
      expect.objectContaining({ type: 'error', code: 'internal', correlationId: 'req-1' }),
    ])
    expect(liveOf(h)).toBe(live)
    expect(state.mpCurrent).toBe(50)
    expect(h.rngSpy).not.toHaveBeenCalled()
    expect(h.timeline).toEqual([])
    expectNobodyMoved(h)
  })

  it('이동 중에 라이브 엔트리가 사라지면 internal이고 대기시간을 걸지 않는다', () => {
    const h = setupTeleport()
    h.relocate.onRoomEntered.mockImplementation(() => {
      h.liveRegistry.remove(ALLY_ID)
    })
    const events = cast(h, ON_ALLY)

    expect(events).toEqual([expect.objectContaining({ type: 'error', code: 'internal' })])
    expect(typesOf(receivedBy(h.sendToCharacter, ALLY_ID))).toEqual(['magic:received'])
    expect(cooldownOf(h)).toBe(0)
  })
})
