import { describe, it, expect, vi } from 'vitest'
import { SPELL_NO, type Character, type RoomNode, type ServerEvent } from 'shared'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { makeRoom } from '../world/roomFixtures.testutil.js'
import type { LiveCharacter } from '../world/liveCharacterRegistry.js'
import type { MarkCharacterDirty } from '../world/markCharacterDirty.js'
import { F_ISSET, PINVIS } from '../world/hexFlags.js'
import { createCombatRegistry } from '../combat/combatRegistry.js'
import { assemblePlayerCombatState } from '../combat/assemblePlayerCombatState.js'
import { composeCharacterFlags } from '../character/flags.js'
import type { BroadcastVisibility } from './presenceBroadcaster.js'
import type { SendToRoom } from './roomBroadcast.js'
import {
  buildUnveiledEvent,
  createInvisibilityRelease,
  noReleaseInvisibility,
  unveiledLead,
  withLead,
} from './invisibilityRelease.js'

/**
 * 투명 해제 공통 헬퍼(#229, 스펙 §3.8, PD9) — `buffs[SINVIS]`를 지우고, 활성 투명이었으면 전투상태를 다시
 * 조립한 뒤 방 점유자(본인 제외)에게 `world:unveiled`를, 투명을 못 보던 관찰자에게 `revealed`를 보낸다.
 * 만료 엔트리는 문구 없이 키만 지우고 `revealed`만 보낸다.
 */

const NOW = 1000
const ACTOR = 'char-1'
const OTHER = 'char-2'
const SINVIS_KEY = String(SPELL_NO.SINVIS)

function invisible(until: number, over: Partial<Character> = {}): Character {
  return makeCharacter({
    _id: ACTOR,
    name: '은둔자',
    currentRoom: 5,
    buffs: { [SINVIS_KEY]: { until } },
    ...over,
  })
}

function makeHarness(
  live: LiveCharacter | undefined,
  roomOrNone: RoomNode | null = makeRoom({ roomId: 5, occupants: new Set([ACTOR, OTHER]) }),
) {
  const room = roomOrNone ?? undefined
  const entries = new Map<string, LiveCharacter>()
  if (live !== undefined) entries.set(live.character._id, live)
  const get = vi.fn((id: string) => entries.get(id))
  const register = vi.fn((l: LiveCharacter) => {
    entries.set(l.character._id, l)
  })
  const combatRegistry = createCombatRegistry()
  if (live !== undefined) {
    combatRegistry.register(
      assemblePlayerCombatState(live, composeCharacterFlags(live.character, NOW), undefined),
    )
  }
  const combatRegister = vi.spyOn(combatRegistry, 'register')
  const markCharacterDirty = vi.fn<MarkCharacterDirty>()
  const sendToRoom = vi.fn<SendToRoom>()
  const broadcastVisibility = vi.fn<BroadcastVisibility>()
  const release = createInvisibilityRelease({
    liveRegistry: { get, register },
    combatRegistry,
    markCharacterDirty,
    now: () => NOW,
    resolveRoom: () => room,
    sendToRoom,
    presence: { broadcastVisibility },
  })
  return {
    release,
    entries,
    register,
    combatRegistry,
    combatRegister,
    markCharacterDirty,
    sendToRoom,
    broadcastVisibility,
    room,
  }
}

describe('createInvisibilityRelease — 키 없음', () => {
  it('buffs[SINVIS]가 없으면 아무것도 쓰지 않고 기존 엔트리와 unveiled false를 돌려준다', () => {
    const live: LiveCharacter = { character: makeCharacter({ _id: ACTOR }), inventory: [] }
    const h = makeHarness(live)

    const result = h.release(ACTOR, 'offensive')

    expect(result).toEqual({ live, unveiled: false })
    expect(result.live).toBe(live)
    expect(h.register).not.toHaveBeenCalled()
    expect(h.markCharacterDirty).not.toHaveBeenCalled()
    expect(h.combatRegister).not.toHaveBeenCalled()
    expect(h.sendToRoom).not.toHaveBeenCalled()
    expect(h.broadcastVisibility).not.toHaveBeenCalled()
  })

  it('다른 버프만 있으면 무동작이다', () => {
    const live: LiveCharacter = {
      character: makeCharacter({
        _id: ACTOR,
        buffs: { [String(SPELL_NO.SPROTE)]: { until: NOW + 10 } },
      }),
      inventory: [],
    }
    const h = makeHarness(live)

    expect(h.release(ACTOR, 'attack')).toEqual({ live, unveiled: false })
    expect(h.register).not.toHaveBeenCalled()
  })
})

describe('createInvisibilityRelease — 만료 엔트리', () => {
  it('키만 지워 등록·마킹 1회, world:unveiled 0건, revealed(invisibleTo) 1회, unveiled false', () => {
    const live: LiveCharacter = { character: invisible(NOW - 1), inventory: [] }
    const h = makeHarness(live)

    const result = h.release(ACTOR, 'befuddle')

    expect(result.unveiled).toBe(false)
    expect(result.live).toBeDefined()
    expect(result.live?.character.buffs?.[SINVIS_KEY as '0']).toBeUndefined()
    expect(SINVIS_KEY in (result.live?.character.buffs ?? {})).toBe(false)
    expect(h.register).toHaveBeenCalledTimes(1)
    expect(h.register).toHaveBeenCalledWith(result.live)
    expect(h.markCharacterDirty).toHaveBeenCalledTimes(1)
    expect(h.markCharacterDirty).toHaveBeenCalledWith(ACTOR, result.live?.character)
    expect(h.sendToRoom).not.toHaveBeenCalled()
    expect(h.broadcastVisibility).toHaveBeenCalledTimes(1)
    expect(h.broadcastVisibility).toHaveBeenCalledWith(
      h.room,
      { characterId: ACTOR },
      'revealed',
      'invisibleTo',
    )
  })
})

describe('createInvisibilityRelease — 전투상태 동기화', () => {
  it('등록 전투상태의 hp·mp가 문서와 다르면 등록·마킹 문서가 전투상태 vitals를 따른다', () => {
    const live: LiveCharacter = { character: invisible(NOW + 5), inventory: [] }
    const h = makeHarness(live)
    const registered = h.combatRegistry.get(ACTOR)
    expect(registered).toBeDefined()
    const hp = live.character.hpCurrent + 7
    const mp = live.character.mpCurrent + 4
    h.combatRegistry.register({
      ...(registered as NonNullable<typeof registered>),
      hpCurrent: hp,
      mpCurrent: mp,
    })
    h.combatRegister.mockClear()

    const result = h.release(ACTOR, 'attack')

    expect(result.live?.character.hpCurrent).toBe(hp)
    expect(result.live?.character.mpCurrent).toBe(mp)
    expect(h.entries.get(ACTOR)?.character.hpCurrent).toBe(hp)
    expect(h.entries.get(ACTOR)?.character.mpCurrent).toBe(mp)
    const marked = h.markCharacterDirty.mock.calls[0]?.[1]
    expect(marked?.hpCurrent).toBe(hp)
    expect(marked?.mpCurrent).toBe(mp)
  })

  it('만료 엔트리 정리 때도 등록 전투상태 flags 스냅샷에서 PINVIS를 지운다(송신은 그대로 생략)', () => {
    const character = invisible(NOW - 1)
    const live: LiveCharacter = { character, inventory: [] }
    const h = makeHarness(live)
    // 아직 활성이던 시점에 조립된 낡은 스냅샷 — PINVIS가 남아 있다.
    h.combatRegistry.register(
      assemblePlayerCombatState(live, composeCharacterFlags(character, NOW - 5), undefined),
    )
    expect(F_ISSET(h.combatRegistry.get(ACTOR)?.flags ?? '', PINVIS)).toBe(true)
    h.combatRegister.mockClear()

    const result = h.release(ACTOR, 'blind')

    expect(result.unveiled).toBe(false)
    expect(h.combatRegister).toHaveBeenCalledTimes(1)
    expect(F_ISSET(h.combatRegistry.get(ACTOR)?.flags ?? '', PINVIS)).toBe(false)
    expect(h.sendToRoom).not.toHaveBeenCalled()
  })
})

describe('createInvisibilityRelease — 활성 투명', () => {
  it('전투상태 재조립 → 키를 뺀 새 문서 등록 → 마킹 → world:unveiled(본인 제외) → revealed 순서다', () => {
    const live: LiveCharacter = {
      character: invisible(NOW + 30, {
        buffs: {
          [SINVIS_KEY]: { until: NOW + 30 },
          [String(SPELL_NO.SPROTE)]: { until: NOW + 30 },
        },
      }),
      inventory: [],
    }
    const h = makeHarness(live)
    expect(F_ISSET(h.combatRegistry.get(ACTOR)?.flags ?? '', PINVIS)).toBe(true)

    const result = h.release(ACTOR, 'offensive')

    expect(result.unveiled).toBe(true)
    const released = result.live
    expect(released).toBeDefined()
    expect(released?.inventory).toBe(live.inventory)
    expect(SINVIS_KEY in (released?.character.buffs ?? {})).toBe(false)
    // 다른 버프는 그대로 남는다.
    expect(released?.character.buffs?.[String(SPELL_NO.SPROTE) as '0']).toEqual({
      until: NOW + 30,
    })

    expect(h.register).toHaveBeenCalledTimes(1)
    expect(h.register).toHaveBeenCalledWith(released)
    expect(h.markCharacterDirty).toHaveBeenCalledTimes(1)
    expect(h.markCharacterDirty).toHaveBeenCalledWith(ACTOR, released?.character)
    expect(h.combatRegister).toHaveBeenCalledTimes(1)
    expect(F_ISSET(h.combatRegistry.get(ACTOR)?.flags ?? '', PINVIS)).toBe(false)

    expect(h.sendToRoom).toHaveBeenCalledTimes(1)
    const [room, event, exclude] = h.sendToRoom.mock.calls[0] ?? []
    expect(room).toBe(h.room)
    expect(event).toEqual({
      type: 'world:unveiled',
      actor: { characterId: ACTOR, name: '은둔자' },
      cause: 'offensive',
    })
    expect(exclude).toEqual(new Set([ACTOR]))
    expect(h.broadcastVisibility).toHaveBeenCalledTimes(1)
    expect(h.broadcastVisibility).toHaveBeenCalledWith(
      h.room,
      { characterId: ACTOR },
      'revealed',
      'invisibleTo',
    )

    const order = [
      h.combatRegister.mock.invocationCallOrder[0],
      h.register.mock.invocationCallOrder[0],
      h.markCharacterDirty.mock.invocationCallOrder[0],
      h.sendToRoom.mock.invocationCallOrder[0],
      h.broadcastVisibility.mock.invocationCallOrder[0],
    ]
    expect(order).toEqual([...order].sort((a = 0, b = 0) => a - b))
  })

  it.each(['offensive', 'befuddle', 'blind', 'fear', 'silence', 'attack'] as const)(
    'cause %s를 world:unveiled에 그대로 싣는다',
    (cause) => {
      const h = makeHarness({ character: invisible(NOW), inventory: [] })

      expect(h.release(ACTOR, cause).unveiled).toBe(true)

      const event = h.sendToRoom.mock.calls[0]?.[1] as ServerEvent
      expect(event).toMatchObject({ type: 'world:unveiled', cause })
    },
  )

  it('until == now는 활성이다(경계)', () => {
    const h = makeHarness({ character: invisible(NOW), inventory: [] })
    expect(h.release(ACTOR, 'attack').unveiled).toBe(true)
  })

  it('전투상태가 등록되지 않았으면 재조립하지 않고 해제·송신은 한다', () => {
    const live: LiveCharacter = { character: invisible(NOW + 5), inventory: [] }
    const h = makeHarness(live)
    h.combatRegistry.remove(ACTOR)
    h.combatRegister.mockClear()

    const result = h.release(ACTOR, 'attack')

    expect(result.unveiled).toBe(true)
    expect(h.combatRegister).not.toHaveBeenCalled()
    expect(h.sendToRoom).toHaveBeenCalledTimes(1)
  })

  it('방이 해석되지 않으면 해제·마킹은 하고 송신만 생략한다', () => {
    const h = makeHarness({ character: invisible(NOW + 5), inventory: [] }, null)

    const result = h.release(ACTOR, 'fear')

    expect(result.unveiled).toBe(true)
    expect(SINVIS_KEY in (h.entries.get(ACTOR)?.character.buffs ?? {})).toBe(false)
    expect(h.markCharacterDirty).toHaveBeenCalledTimes(1)
    expect(h.sendToRoom).not.toHaveBeenCalled()
    expect(h.broadcastVisibility).not.toHaveBeenCalled()
  })

  it('입력 엔트리·문서·buffs를 바꾸지 않는다(불변 갱신)', () => {
    const character = invisible(NOW + 5)
    const live: LiveCharacter = { character, inventory: [] }
    const before = structuredClone(character)
    const h = makeHarness(live)

    const result = h.release(ACTOR, 'silence')

    expect(result.live).not.toBe(live)
    expect(result.live?.character).not.toBe(character)
    expect(character).toEqual(before)
    expect(SINVIS_KEY in (character.buffs ?? {})).toBe(true)
  })

  it('연속 호출의 두 번째는 무동작이다', () => {
    const h = makeHarness({ character: invisible(NOW + 5), inventory: [] })
    h.release(ACTOR, 'attack')
    h.register.mockClear()
    h.sendToRoom.mockClear()

    const second = h.release(ACTOR, 'attack')

    expect(second.unveiled).toBe(false)
    expect(second.live).toBe(h.entries.get(ACTOR))
    expect(h.register).not.toHaveBeenCalled()
    expect(h.sendToRoom).not.toHaveBeenCalled()
  })
})

describe('createInvisibilityRelease — 미등록', () => {
  it('라이브 엔트리가 없으면 {live: undefined, unveiled: false}이고 부작용이 없다', () => {
    const h = makeHarness(undefined)

    expect(h.release(ACTOR, 'attack')).toEqual({ live: undefined, unveiled: false })
    expect(h.register).not.toHaveBeenCalled()
    expect(h.markCharacterDirty).not.toHaveBeenCalled()
    expect(h.sendToRoom).not.toHaveBeenCalled()
    expect(h.broadcastVisibility).not.toHaveBeenCalled()
  })
})

describe('noReleaseInvisibility', () => {
  it('조회 없이 {live: undefined, unveiled: false}를 돌려준다', () => {
    expect(noReleaseInvisibility(ACTOR, 'attack')).toEqual({ live: undefined, unveiled: false })
  })
})

describe('buildUnveiledEvent', () => {
  it('행위자 참조와 cause로 world:unveiled를 짓는다(correlationId 없음)', () => {
    expect(buildUnveiledEvent({ characterId: ACTOR, name: '은둔자' }, 'blind')).toEqual({
      type: 'world:unveiled',
      actor: { characterId: ACTOR, name: '은둔자' },
      cause: 'blind',
    })
  })
})

describe('withLead', () => {
  const ERROR: ServerEvent = {
    type: 'error',
    code: 'rule_rejected',
    message: '거부',
  }
  const UNVEILED: ServerEvent = {
    type: 'world:unveiled',
    actor: { characterId: 'char-1', name: '은둔자' },
    cause: 'befuddle',
  }

  it('선두 이벤트가 없으면 응답을 그대로 돌려준다(단일 이벤트 모양 유지)', () => {
    expect(withLead([], ERROR)).toBe(ERROR)
    const events = [ERROR]
    expect(withLead([], events)).toBe(events)
  })

  it('선두 이벤트가 있으면 단일·배열 응답 모두 앞에 붙인 배열을 돌려준다', () => {
    expect(withLead([UNVEILED], ERROR)).toEqual([UNVEILED, ERROR])
    expect(withLead([UNVEILED], [ERROR, ERROR])).toEqual([UNVEILED, ERROR, ERROR])
  })
})

describe('unveiledLead', () => {
  const ACTOR = { characterId: 'char-1', name: '은둔자' }

  it('활성 해제면 본인 몫 world:unveiled 1건을 싣는다', () => {
    expect(unveiledLead(ACTOR, 'attack', true)).toEqual([buildUnveiledEvent(ACTOR, 'attack')])
  })

  it('해제하지 않았으면 빈 배열이다', () => {
    expect(unveiledLead(ACTOR, 'offensive', false)).toEqual([])
  })
})
