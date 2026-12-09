import { describe, it, expect, vi } from 'vitest'
import type { Character, RoomNode } from 'shared'
import { makeRoom } from '../world/roomFixtures.testutil.js'
import type { LiveCharacter } from '../world/liveCharacterRegistry.js'
import type { MarkCharacterDirty } from '../world/markCharacterDirty.js'
import type { BroadcastVisibility } from './presenceBroadcaster.js'
import { createStealthRelease, noReleaseStealth } from './stealthRelease.js'

/**
 * 은신 해제 공통 헬퍼 — "hidden이 남아 있으면(만료 포함) 풀고 라이브 교체·dirty·revealed 방송"을 한 번에
 * 한다(#247, 스펙 §3.2). hidden이 null이거나 키가 없으면 쓰지 않는다.
 */

const NOW = 1000
const ACTOR = 'char-1'

function makeCharacter(over: Partial<Character> = {}): Character {
  return {
    _id: ACTOR,
    name: '테스토스',
    class: 8,
    race: 1,
    stats: [10, 10, 10, 10, 10],
    gold: 0,
    currentRoom: 5,
    hpCurrent: 20,
    mpCurrent: 20,
    level: 10,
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

function makeHarness(
  live: LiveCharacter | undefined,
  room: RoomNode | undefined = makeRoom({ roomId: 5, occupants: new Set([ACTOR, 'char-2']) }),
) {
  const entries = new Map<string, LiveCharacter>()
  if (live !== undefined) entries.set(live.character._id, live)
  const get = vi.fn((id: string) => entries.get(id))
  const register = vi.fn((l: LiveCharacter) => {
    entries.set(l.character._id, l)
  })
  const markCharacterDirty = vi.fn<MarkCharacterDirty>()
  const broadcastVisibility = vi.fn<BroadcastVisibility>()
  const resolveRoom = vi.fn((_id: string): RoomNode | undefined => room)
  const release = createStealthRelease({
    liveRegistry: { get, register },
    markCharacterDirty,
    resolveRoom,
    presence: { broadcastVisibility },
  })
  return { release, get, register, markCharacterDirty, broadcastVisibility, resolveRoom, room }
}

describe('createStealthRelease — 활성 은신 해제', () => {
  it('활성 은신이면 hidden null 새 엔트리를 등록·마킹하고 revealed를 1회 방송한다', () => {
    const live: LiveCharacter = {
      character: makeCharacter({ hidden: { until: NOW } }),
      inventory: [],
    }
    const h = makeHarness(live)

    const result = h.release(ACTOR)

    expect(result).toBeDefined()
    expect(result?.character.hidden).toBeNull()
    expect(result?.inventory).toBe(live.inventory)
    expect(h.register).toHaveBeenCalledTimes(1)
    expect(h.register).toHaveBeenCalledWith(result)
    expect(h.markCharacterDirty).toHaveBeenCalledTimes(1)
    expect(h.markCharacterDirty).toHaveBeenCalledWith(ACTOR, result?.character)
    expect(h.broadcastVisibility).toHaveBeenCalledTimes(1)
    expect(h.broadcastVisibility).toHaveBeenCalledWith(h.room, { characterId: ACTOR }, 'revealed')
  })

  it('방송은 라이브 교체 뒤에 한다(방송기가 다시 합성하는 flags가 해제를 읽어야 한다)', () => {
    const live: LiveCharacter = {
      character: makeCharacter({ hidden: { until: NOW + 300 } }),
      inventory: [],
    }
    const h = makeHarness(live)
    let hiddenAtBroadcast: unknown = 'unset'
    h.broadcastVisibility.mockImplementation(() => {
      hiddenAtBroadcast = h.get(ACTOR)?.character.hidden
    })

    h.release(ACTOR)

    expect(hiddenAtBroadcast).toBeNull()
  })

  it('만료된 hidden(until < now)이 남아 있어도 null로 정리하고 revealed를 방송한다(관찰자 목록 복귀)', () => {
    const live: LiveCharacter = {
      character: makeCharacter({ hidden: { until: NOW - 1 } }),
      inventory: [],
    }
    const h = makeHarness(live)

    const result = h.release(ACTOR)

    expect(result?.character.hidden).toBeNull()
    expect(h.register).toHaveBeenCalledTimes(1)
    expect(h.markCharacterDirty).toHaveBeenCalledWith(ACTOR, result?.character)
    expect(h.broadcastVisibility).toHaveBeenCalledTimes(1)
    expect(h.broadcastVisibility).toHaveBeenCalledWith(h.room, { characterId: ACTOR }, 'revealed')
  })

  it('연속 두 번 호출하면 두 번째는 무동작이고 첫 반환 엔트리를 그대로 돌려준다', () => {
    const live: LiveCharacter = {
      character: makeCharacter({ hidden: { until: NOW + 5 } }),
      inventory: [],
    }
    const h = makeHarness(live)

    const first = h.release(ACTOR)
    const second = h.release(ACTOR)

    expect(second).toBe(first)
    expect(h.register).toHaveBeenCalledTimes(1)
    expect(h.markCharacterDirty).toHaveBeenCalledTimes(1)
    expect(h.broadcastVisibility).toHaveBeenCalledTimes(1)
  })

  it('입력 라이브 엔트리는 불변이다(이전 참조의 hidden 유지)', () => {
    const character = makeCharacter({ hidden: { until: NOW + 10 } })
    const live: LiveCharacter = { character, inventory: [] }
    const h = makeHarness(live)

    const result = h.release(ACTOR)

    expect(result).not.toBe(live)
    expect(result?.character).not.toBe(character)
    expect(live.character.hidden).toEqual({ until: NOW + 10 })
  })
})

describe('createStealthRelease — 쓰지 않는 경우', () => {
  it.each<[string, Partial<Character>]>([
    ['hidden: null', { hidden: null }],
    ['hidden 키 부재', {}],
  ])('%s → register·mark·broadcast 0회, 기존 엔트리를 그대로 반환한다', (_name, over) => {
    const live: LiveCharacter = { character: makeCharacter(over), inventory: [] }
    const h = makeHarness(live)

    const result = h.release(ACTOR)

    expect(result).toBe(live)
    expect(h.register).not.toHaveBeenCalled()
    expect(h.markCharacterDirty).not.toHaveBeenCalled()
    expect(h.broadcastVisibility).not.toHaveBeenCalled()
  })

  it('미등록이면 undefined를 반환하고 부작용이 없다', () => {
    const h = makeHarness(undefined)

    expect(h.release('unknown')).toBeUndefined()
    expect(h.register).not.toHaveBeenCalled()
    expect(h.markCharacterDirty).not.toHaveBeenCalled()
    expect(h.broadcastVisibility).not.toHaveBeenCalled()
    expect(h.resolveRoom).not.toHaveBeenCalled()
  })

  it('방 미해석이면 해제·마킹은 하고 방송만 생략한다', () => {
    const live: LiveCharacter = {
      character: makeCharacter({ hidden: { until: NOW } }),
      inventory: [],
    }
    const h = makeHarness(live)
    h.resolveRoom.mockReturnValue(undefined)

    const result = h.release(ACTOR)

    expect(result?.character.hidden).toBeNull()
    expect(h.register).toHaveBeenCalledTimes(1)
    expect(h.markCharacterDirty).toHaveBeenCalledTimes(1)
    expect(h.broadcastVisibility).not.toHaveBeenCalled()
  })
})

describe('noReleaseStealth — 미연결 조립용', () => {
  it('항상 undefined를 반환한다', () => {
    expect(noReleaseStealth(ACTOR)).toBeUndefined()
  })
})
