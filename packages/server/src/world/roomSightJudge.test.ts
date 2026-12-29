import { describe, expect, it, vi } from 'vitest'
import { PBLIND, PHIDDN, PINVIS } from './hexFlags.js'
import { flagsHex, makeRoom, makeRoomViewSources, roomFlags } from './roomFixtures.testutil.js'
import { RDARKN, RDARKR } from './roomFlags.js'
import type { Sight, SightTraits } from './roomSight.js'
import { createRoomSightJudge, type RoomSightSources } from './roomSightJudge.js'

/** 방 시야 판정 — 방 노드와 입력 묶음으로 관찰자 한 명의 결과를 정한다. */

const NO_LIGHT: SightTraits = { race: 0, charClass: 0, hasLight: false }
const LIT: SightTraits = { ...NO_LIGHT, hasLight: true }

interface Setup {
  readonly room?: readonly number[]
  readonly hour?: number
  readonly occupants?: readonly string[]
  readonly flags?: Readonly<Record<string, string>>
  readonly lit?: readonly string[]
}

function sightOf(
  { room = [], hour = 12, occupants = ['me'], flags = {}, lit = [] }: Setup,
  observerId = 'me',
): Sight {
  const sources: RoomSightSources = makeRoomViewSources({
    resolveActorFlags: (id) => flags[id] ?? '',
    resolveSightTraits: (id) => (lit.includes(id) ? LIT : NO_LIGHT),
    currentHour: () => hour,
  })
  const node = makeRoom({ flags: roomFlags(...room), occupants: new Set(occupants) })
  return createRoomSightJudge(node, sources).judge(observerId)
}

describe('방 시야 판정 — 실명', () => {
  const blind = { me: flagsHex(PBLIND) }

  it('밝은 방에서도 blind다', () => {
    expect(sightOf({ flags: blind })).toBe('blind')
  })

  it('어두운 방에서 빛이 있어도 blind다', () => {
    expect(sightOf({ room: [RDARKR], flags: blind, lit: ['me'] })).toBe('blind')
  })

  it('다른 점유자의 실명은 관찰자에게 영향이 없다', () => {
    expect(sightOf({ occupants: ['me', 'a'], flags: { a: flagsHex(PBLIND) } })).toBe('clear')
  })
})

describe('방 시야 판정 — 어둠과 빛', () => {
  it('빛 없는 어두운 방은 dark다', () => {
    expect(sightOf({ room: [RDARKR], occupants: ['me', 'a'] })).toBe('dark')
  })

  it('자기 빛이 있으면 보인다', () => {
    expect(sightOf({ room: [RDARKR], lit: ['me'] })).toBe('clear')
  })

  it('같은 방 사람의 빛으로 보인다', () => {
    expect(sightOf({ room: [RDARKR], occupants: ['me', 'a'], lit: ['a'] })).toBe('clear')
  })

  it('은신·투명한 사람의 빛도 센다', () => {
    const flags = { a: flagsHex(PHIDDN, PINVIS) }

    expect(sightOf({ room: [RDARKR], occupants: ['me', 'a'], flags, lit: ['a'] })).toBe('clear')
  })

  it('방에 없는 사람의 빛은 세지 않는다', () => {
    expect(sightOf({ room: [RDARKR], lit: ['a'] })).toBe('dark')
  })
})

describe('방 시야 판정 — 밤낮', () => {
  it.each([
    [0, 'dark'],
    [5, 'dark'],
    [6, 'clear'],
    [12, 'clear'],
    [20, 'clear'],
    [21, 'dark'],
    [23, 'dark'],
  ] as const)('밤에 어두운 방은 %i시에 %s다', (hour, expected) => {
    expect(sightOf({ room: [RDARKN], hour })).toBe(expected)
  })

  it('늘 어두운 방은 낮에도 dark다', () => {
    expect(sightOf({ room: [RDARKR], hour: 12 })).toBe('dark')
  })

  it('밤의 어두운 방에서도 같은 방 사람의 빛으로 보인다', () => {
    expect(sightOf({ room: [RDARKN], hour: 0, occupants: ['me', 'a'], lit: ['a'] })).toBe('clear')
  })
})

describe('방 시야 판정기 — 관찰자 사이의 재사용', () => {
  it('생성할 때는 아무것도 읽지 않고, 캐릭터와 시각마다 한 번만 읽는다', () => {
    const resolveActorFlags = vi.fn((_id: string) => '')
    const resolveSightTraits = vi.fn((_id: string, _flags: string) => NO_LIGHT)
    const currentHour = vi.fn(() => 0)
    const room = makeRoom({ flags: roomFlags(RDARKN), occupants: new Set(['a', 'b']) })
    const judge = createRoomSightJudge(room, {
      resolveActorFlags,
      resolveSightTraits,
      currentHour,
    })
    expect(resolveActorFlags).not.toHaveBeenCalled()
    expect(currentHour).not.toHaveBeenCalled()

    expect([judge.judge('a'), judge.judge('b'), judge.judge('a')]).toEqual(['dark', 'dark', 'dark'])
    judge.flagsOf('b')

    expect(resolveActorFlags.mock.calls.map(([id]) => id)).toEqual(['a', 'b'])
    expect(resolveSightTraits.mock.calls.map(([id]) => id)).toEqual(['a', 'b'])
    expect(currentHour).toHaveBeenCalledTimes(1)
  })
})

describe('방 시야 판정기 — 해석이 던질 때', () => {
  it('빛을 찾다 던지면 판정도 던지고, 실패를 기억하지 않아 다음 호출은 성공한다', () => {
    let failing = true
    const sources: RoomSightSources = makeRoomViewSources({
      resolveActorFlags: (id) => {
        if (id === 'x' && failing) throw new Error('합성 실패')
        return ''
      },
      resolveSightTraits: (id) => (id === 'x' ? LIT : NO_LIGHT),
    })
    const room = makeRoom({ flags: roomFlags(RDARKR), occupants: new Set(['me', 'x']) })
    const { judge } = createRoomSightJudge(room, sources)

    expect(() => judge('me')).toThrow('합성 실패')
    failing = false
    expect(judge('me')).toBe('clear')
  })

  it.each([
    ['실명이면', RDARKR, flagsHex(PBLIND), 'blind'],
    ['밝은 방이면', undefined, '', 'clear'],
  ] as const)('%s 시야 특성을 읽지 않는다', (_name, roomFlag, flags, expected) => {
    const sources: RoomSightSources = makeRoomViewSources({
      resolveActorFlags: () => flags,
      resolveSightTraits: () => {
        throw new Error('읽지 않아야 한다')
      },
    })
    const room = makeRoom({
      flags: roomFlags(...(roomFlag === undefined ? [] : [roomFlag])),
      occupants: new Set(['me']),
    })

    expect(createRoomSightJudge(room, sources).judge('me')).toBe(expected)
  })
})
