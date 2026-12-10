import { describe, it, expect, vi } from 'vitest'
import type { RoomNode } from 'shared'
import { makeRoom } from '../magic/offensiveSpell.testutil.js'
import type { PlayerCombatState } from '../combat/playerState.js'
import type { LiveCharacter } from '../world/liveCharacterRegistry.js'
import {
  createPlayerTargetDeps,
  resolveNamedPlayer,
  selfIfAlive,
  type PlayerTargetDeps,
} from './playerTargetGates.js'

const ME = 'char-me'
const OTHER = 'char-other'
const NOT_FOUND = '그런 사람은 없습니다.'
/**
 * 시전자 합성 P-flag hex — 감지(PDINVI) 없음. 플레이어 리졸버의 투명 게이트 관찰자 쪽 인자다. 빈 문자열이 아닌
 * 0 바이트로 둬 호출 단언이 "빈 flags로 대체" 회귀를 잡게 한다.
 */
const CASTER_FLAGS = '000000'

function room(): RoomNode {
  return makeRoom()
}

function makeDeps(over: Partial<PlayerTargetDeps> = {}): PlayerTargetDeps {
  return {
    resolveRoomPlayer: vi.fn(() => OTHER),
    resolveRoomPlayerById: vi.fn((_room, id: string) => id),
    resolveCharacterName: vi.fn((id: string) => (id === OTHER ? '길동' : '나그네')),
    isLive: vi.fn(() => true),
    hasPositiveHp: vi.fn(() => true),
    ...over,
  }
}

const rejected = { kind: 'rejected', message: NOT_FOUND }

describe('resolveNamedPlayer', () => {
  it('이름 지목은 이름 리졸버를, id 지목은 id 리졸버를 쓴다', () => {
    const deps = makeDeps()
    const r = room()
    expect(
      resolveNamedPlayer(deps, r, ME, CASTER_FLAGS, () => NOT_FOUND, true, {
        kind: 'name',
        query: '길동',
        ordinal: 2,
      }),
    ).toEqual({ kind: 'player', characterId: OTHER, name: '길동' })
    expect(deps.resolveRoomPlayer).toHaveBeenCalledWith(
      r,
      '길동',
      { characterId: ME, flags: CASTER_FLAGS },
      2,
    )
    expect(
      resolveNamedPlayer(deps, r, ME, CASTER_FLAGS, () => NOT_FOUND, true, {
        kind: 'player',
        characterId: OTHER,
      }),
    ).toEqual({ kind: 'player', characterId: OTHER, name: '길동' })
    expect(deps.resolveRoomPlayerById).toHaveBeenCalledWith(r, OTHER, {
      characterId: ME,
      flags: CASTER_FLAGS,
    })
  })

  it('리졸버 미해석이면 이후 단계를 보지 않고 notFound다', () => {
    const deps = makeDeps({ resolveRoomPlayer: vi.fn(() => undefined) })
    expect(
      resolveNamedPlayer(deps, room(), ME, CASTER_FLAGS, () => NOT_FOUND, true, {
        kind: 'name',
        query: 'x',
      }),
    ).toEqual(rejected)
    expect(deps.isLive).not.toHaveBeenCalled()
    expect(deps.hasPositiveHp).not.toHaveBeenCalled()
  })

  it('자기 지목은 selfAllowed면 self, 아니면 notFound다 — isLive는 보지 않는다', () => {
    const deps = makeDeps({ resolveRoomPlayer: vi.fn(() => ME) })
    const sel = { kind: 'name', query: '나' } as const
    expect(resolveNamedPlayer(deps, room(), ME, CASTER_FLAGS, () => NOT_FOUND, true, sel)).toEqual({
      kind: 'self',
    })
    expect(resolveNamedPlayer(deps, room(), ME, CASTER_FLAGS, () => NOT_FOUND, false, sel)).toEqual(
      rejected,
    )
    expect(deps.isLive).not.toHaveBeenCalled()
  })

  it('selfAllowed false 자기 지목은 HP를 보지 않고 notFound다', () => {
    const deps = makeDeps({ resolveRoomPlayer: vi.fn(() => ME) })
    expect(
      resolveNamedPlayer(deps, room(), ME, CASTER_FLAGS, () => NOT_FOUND, false, {
        kind: 'name',
        query: '나',
      }),
    ).toEqual(rejected)
    expect(deps.hasPositiveHp).not.toHaveBeenCalled()
  })

  it('이름 미해석이면 notFound thunk를 정확히 1회 부른다', () => {
    const notFound = vi.fn(() => NOT_FOUND)
    const deps = makeDeps({ resolveCharacterName: vi.fn(() => undefined) })
    expect(
      resolveNamedPlayer(deps, room(), ME, CASTER_FLAGS, notFound, true, {
        kind: 'name',
        query: '길동',
      }),
    ).toEqual(rejected)
    expect(notFound).toHaveBeenCalledTimes(1)
  })

  it('자기 지목은 시전자 HP 0이면 notFound다', () => {
    const deps = makeDeps({ resolveRoomPlayer: vi.fn(() => ME), hasPositiveHp: vi.fn(() => false) })
    expect(
      resolveNamedPlayer(deps, room(), ME, CASTER_FLAGS, () => NOT_FOUND, true, {
        kind: 'name',
        query: '나',
      }),
    ).toEqual(rejected)
  })

  it('타인은 isLive → hasPositiveHp → 이름 순서로 거른다', () => {
    const sel = { kind: 'name', query: '길동' } as const
    const notLive = makeDeps({ isLive: vi.fn(() => false) })
    expect(
      resolveNamedPlayer(notLive, room(), ME, CASTER_FLAGS, () => NOT_FOUND, true, sel),
    ).toEqual(rejected)
    expect(notLive.hasPositiveHp).not.toHaveBeenCalled()

    const dead = makeDeps({ hasPositiveHp: vi.fn(() => false) })
    expect(resolveNamedPlayer(dead, room(), ME, CASTER_FLAGS, () => NOT_FOUND, true, sel)).toEqual(
      rejected,
    )
    expect(dead.resolveCharacterName).not.toHaveBeenCalled()

    const noName = makeDeps({ resolveCharacterName: vi.fn(() => undefined) })
    expect(
      resolveNamedPlayer(noName, room(), ME, CASTER_FLAGS, () => NOT_FOUND, true, sel),
    ).toEqual(rejected)
  })

  it('notFound thunk는 거부 분기에서만 호출된다', () => {
    const notFound = vi.fn(() => NOT_FOUND)
    const deps = makeDeps()
    resolveNamedPlayer(deps, room(), ME, CASTER_FLAGS, notFound, true, {
      kind: 'name',
      query: '길동',
    })
    expect(notFound).not.toHaveBeenCalled()
    resolveNamedPlayer(
      makeDeps({ isLive: () => false }),
      room(),
      ME,
      CASTER_FLAGS,
      notFound,
      true,
      {
        kind: 'name',
        query: '길동',
      },
    )
    expect(notFound).toHaveBeenCalledTimes(1)
  })
})

describe('selfIfAlive', () => {
  it('HP 양수면 self, 아니면 notFound이고 성공 경로는 thunk를 부르지 않는다', () => {
    const notFound = vi.fn(() => NOT_FOUND)
    expect(selfIfAlive(makeDeps(), ME, notFound)).toEqual({ kind: 'self' })
    expect(notFound).not.toHaveBeenCalled()
    expect(selfIfAlive(makeDeps({ hasPositiveHp: () => false }), ME, notFound)).toEqual(rejected)
    expect(notFound).toHaveBeenCalledTimes(1)
  })
})

describe('createPlayerTargetDeps', () => {
  const liveWith = (hp: number): LiveCharacter =>
    ({ character: { hpCurrent: hp } }) as unknown as LiveCharacter
  const stateWith = (hp: number): PlayerCombatState =>
    ({ hpCurrent: hp }) as unknown as PlayerCombatState

  function build(live: Map<string, LiveCharacter>, combat: Map<string, PlayerCombatState>) {
    return createPlayerTargetDeps({
      liveRegistry: live,
      combatRegistry: combat,
      resolveRoomPlayer: () => undefined,
      resolveRoomPlayerById: () => undefined,
      resolveCharacterName: () => undefined,
    })
  }

  it('isLive는 라이브 레지스트리 등록 여부다', () => {
    const deps = build(new Map([[ME, liveWith(5)]]), new Map())
    expect(deps.isLive(ME)).toBe(true)
    expect(deps.isLive(OTHER)).toBe(false)
  })

  it('HP는 등록 전투상태를 우선하고, 없으면 문서를 보며, 둘 다 없으면 0이다', () => {
    const deps = build(
      new Map([
        [ME, liveWith(0)],
        [OTHER, liveWith(7)],
      ]),
      new Map([[ME, stateWith(3)]]),
    )
    expect(deps.hasPositiveHp(ME)).toBe(true) // 전투상태 3 > 문서 0
    expect(deps.hasPositiveHp(OTHER)).toBe(true) // 문서 7
    expect(deps.hasPositiveHp('ghost')).toBe(false)
    const zeroState = build(new Map([[ME, liveWith(9)]]), new Map([[ME, stateWith(0)]]))
    expect(zeroState.hasPositiveHp(ME)).toBe(false) // 전투상태 0이 문서 9를 이긴다
  })
})
