import fc from 'fast-check'
import { describe, expect, it, vi } from 'vitest'
import { serverEventSchema, type RoomNode, type ServerEvent } from 'shared'
import { addExploredRoom } from '../exploration/exploredRooms.js'
import { createKnownRoomResolver, isKnownRoom } from '../exploration/knownPlaces.js'
import { expectAllSeen } from '../property/expectAllSeen.testutil.js'
import { resolvePropertySeed } from '../property/resolvePropertySeed.testutil.js'
import { makeCharacter } from './characterFixtures.testutil.js'
import { XINVIS, XNOSEE, XSECRT } from './door.js'
import { PBLIND, PDINVI } from './hexFlags.js'
import { createLiveCharacterRegistry } from './liveCharacterRegistry.js'
import {
  exitFlags,
  flagsHex,
  makeCreature,
  makeExitTo,
  makeItem,
  makeRoom,
  makeRoomViewSources,
  roomFlags,
} from './roomFixtures.testutil.js'
import { RDARKR } from './roomFlags.js'
import { createRoomViewProjector, projectRoomView, type RoomView } from './roomView.js'
import { loadWorldGraph } from './worldGraph.js'
import { loadWorldMap } from './worldMap.js'

/** 방 뷰의 `exitPlaces`(region-map-exploration 스펙 §3.4) — 출구 너머의 이름은 아는 방만 싣는다. */

/** `known`에 든 방만 아는 관찰자들의 입력. 이름은 `방 번호 → 이름` 표에서 읽는다. */
const knowing = (known: Record<string, Record<number, string>>) =>
  makeRoomViewSources({
    resolveKnownRoom: (observerId, roomId) => {
      const name = known[observerId]?.[roomId]
      return name === undefined ? undefined : { roomId, name }
    },
  })

/** 방 뷰를 싣는 두 이벤트. */
const eventsOf = (view: RoomView): ServerEvent[] => [
  { type: 'world:room', ...view },
  { type: 'info:result', action: 'look', kind: 'room', view },
]

describe('방 뷰의 exitPlaces', () => {
  it('보이는 출구만 같은 순서로 짝짓는다 — 가려진 출구가 사이에 있고 이름이 같아도 맞다', () => {
    const room = makeRoom({
      exits: [
        makeExitTo('비밀', 7001, exitFlags(XSECRT)),
        makeExitTo('동', 7002),
        makeExitTo('투명', 7003, exitFlags(XINVIS)),
        makeExitTo('동', 7004),
        makeExitTo('못봄', 7005, exitFlags(XNOSEE)),
        makeExitTo('남', 7006),
      ],
    })
    const names = { 7001: '밀실', 7002: '분수대', 7003: '유령방', 7005: '벽 속', 7006: '골목' }

    const view = projectRoomView(room, knowing({ me: names }), 'me')

    expect(view.exits).toEqual(['동', '동', '남'])
    expect(view.exitPlaces).toEqual(['분수대', null, '골목'])
  })

  it('투명한 것을 보는 관찰자에게는 투명 출구의 이름도 제자리에 있다', () => {
    const room = makeRoom({
      exits: [makeExitTo('투명', 7003, exitFlags(XINVIS)), makeExitTo('동', 7002)],
    })
    const names = { 7002: '분수대', 7003: '유령방' }
    const sources = {
      ...knowing({ seer: names, me: names }),
      resolveActorFlags: (id: string) => (id === 'seer' ? flagsHex(PDINVI) : ''),
    }
    const project = createRoomViewProjector(room, sources)

    expect(project('seer')).toMatchObject({
      exits: ['투명', '동'],
      exitPlaces: ['유령방', '분수대'],
    })
    expect(project('me')).toMatchObject({ exits: ['동'], exitPlaces: ['분수대'] })
  })

  it('이름이 빈 아는 방은 빈 문자열이고 모르는 방은 null이다', () => {
    const room = makeRoom({ exits: [makeExitTo('동', 7002), makeExitTo('서', 7003)] })
    expect(projectRoomView(room, knowing({ me: { 7002: '' } }), 'me').exitPlaces).toEqual([
      '',
      null,
    ])
  })

  it('출구가 없으면 빈 배열이다', () => {
    expect(projectRoomView(makeRoom(), knowing({}), 'me').exitPlaces).toEqual([])
  })

  it.each([
    ['어두운', roomFlags(RDARKR), ''],
    ['눈먼', roomFlags(), flagsHex(PBLIND)],
  ])('%s 관찰자의 가려진 뷰는 빈 배열이고 아는 방을 묻지 않는다', (_label, flags, actorFlags) => {
    const room = makeRoom({ flags, exits: [makeExitTo('동', 7002)] })
    const resolveKnownRoom = vi.fn(() => ({ roomId: 7002, name: '분수대' }))
    const sources = makeRoomViewSources({ resolveKnownRoom, resolveActorFlags: () => actorFlags })

    const view = projectRoomView(room, sources, 'me')

    expect(view.obscured).toBeDefined()
    expect(view.exitPlaces).toEqual([])
    expect(resolveKnownRoom).not.toHaveBeenCalled()
  })

  it('같은 방의 두 사람에게 서로 다른 이름이 가고, 출구·물건·몬스터는 같은 참조다', () => {
    const room = makeRoom({
      exits: [makeExitTo('동', 7002), makeExitTo('서', 7003)],
      items: [makeItem('1:0', '동전')],
      creatures: [makeCreature('1:m0', '들쥐')],
      occupants: new Set(['a', 'b']),
    })
    const project = createRoomViewProjector(
      room,
      knowing({ a: { 7002: '분수대' }, b: { 7003: '골목' } }),
    )

    const [a, b] = [project('a'), project('b')]

    expect(a.exitPlaces).toEqual(['분수대', null])
    expect(b.exitPlaces).toEqual([null, '골목'])
    expect(b.exits).toBe(a.exits)
    expect(b.items).toBe(a.items)
    expect(b.creatures).toBe(a.creatures)
  })

  it('직렬화한 world:room과 봐 결과에 도착 방 번호가 없다 — 아는 방도 이름만 싣는다', () => {
    const room = makeRoom({ exits: [makeExitTo('동', 7002), makeExitTo('서', 7003)] })
    const view = projectRoomView(room, knowing({ me: { 7002: '분수대' } }), 'me')

    for (const event of eventsOf(view)) {
      expect(serverEventSchema.parse(event)).toEqual(event)
      expect(JSON.stringify(event)).toContain('분수대')
      expect(JSON.stringify(event)).not.toMatch(/7002|7003/)
    }
  })
})

describe('실제 월드의 exitPlaces (property)', () => {
  const graph = loadWorldGraph()
  const worldMap = loadWorldMap()
  const rooms = [...graph.values()].filter(({ exits }) => exits.length > 0)
  const ME = 'me'
  /** 어느 방의 번호도 아닌 값. 모르는 출구의 도착 방을 이것으로 바꿔도 결과가 같아야 한다. */
  const NO_ROOM = 987_654

  /** 방 하나와, 그 옆방 일부와 아무 방 몇 곳을 가 본 기록. */
  const sceneArb = fc.constantFrom(...rooms).chain((room) =>
    fc.record({
      room: fc.constant(room),
      explored: fc
        .tuple(
          fc.subarray(room.exits.map(({ targetRoomId }) => targetRoomId)),
          fc.array(fc.constantFrom(...graph.keys()), { maxLength: 20 }),
        )
        .map(([near, far]) => [...near, ...far].reduce(addExploredRoom, '')),
      seesInvisible: fc.boolean(),
    }),
  )

  function project(room: RoomNode, exploredRooms: string, seesInvisible: boolean): RoomView {
    const liveRegistry = createLiveCharacterRegistry()
    liveRegistry.register({ character: makeCharacter({ _id: ME, exploredRooms }), inventory: [] })
    const sources = makeRoomViewSources({
      resolveActorFlags: () => (seesInvisible ? flagsHex(PDINVI) : ''),
      resolveSightTraits: () => ({ race: 0, charClass: 0, hasLight: true }),
      resolveKnownRoom: createKnownRoomResolver({
        worldMap,
        liveRegistry,
        resolveRoom: (roomId) => graph.get(roomId),
      }),
    })
    return projectRoomView(room, sources, ME)
  }

  it('모르는 방은 모두 null이고 아는 방만 이름이 있다', () => {
    const seen = { known: 0, unknown: 0 }
    const seed = resolvePropertySeed()
    // 86번 방(수련장 입구)의 출구 `수련장`은 200번 방으로 간다.
    const entrance = graph.get(86)
    if (entrance === undefined) throw new Error('86번 방이 없다')
    const sceneOf = (explored: string) => ({ room: entrance, explored, seesInvisible: false })
    const examples: Array<[ReturnType<typeof sceneOf>]> = [
      [sceneOf('')],
      [sceneOf(addExploredRoom('', 200))],
    ]
    fc.assert(
      fc.property(sceneArb, ({ room, explored, seesInvisible }) => {
        const view = project(room, explored, seesInvisible)
        const visible = room.exits.filter(({ flags }) => isListed(flags, seesInvisible))
        expect(view.exits).toEqual(visible.map(({ name }) => name))
        expect(view.exitPlaces).toEqual(
          visible.map(({ targetRoomId }) => {
            const target = graph.get(targetRoomId)
            const isKnown = target !== undefined && isKnownRoom(worldMap, explored, target.roomId)
            seen[isKnown ? 'known' : 'unknown'] += 1
            return isKnown ? target.name : null
          }),
        )
      }),
      { numRuns: 500 + examples.length, seed, examples },
    )
    expectAllSeen(seen, seed)
  })

  it('모르는 도착 방의 번호가 달라도 직렬화한 두 이벤트가 같다', () => {
    fc.assert(
      fc.property(sceneArb, ({ room, explored, seesInvisible }) => {
        const masked: RoomNode = {
          ...room,
          exits: room.exits.map((exit) =>
            isKnownRoom(worldMap, explored, exit.targetRoomId)
              ? exit
              : { ...exit, targetRoomId: NO_ROOM },
          ),
        }
        const original = eventsOf(project(room, explored, seesInvisible))
        expect(JSON.stringify(original)).toBe(
          JSON.stringify(eventsOf(project(masked, explored, seesInvisible))),
        )
        for (const event of original) expect(serverEventSchema.parse(event)).toEqual(event)
      }),
      { numRuns: 500, seed: resolvePropertySeed() },
    )
  })
})

/** 원본 방 표시의 출구 규칙(room.c:568-571)을 구현과 따로 적은 기대값이다. */
function isListed(flags: readonly number[], seesInvisible: boolean): boolean {
  const has = (bit: number): boolean => (((flags[bit >> 3] ?? 0) >> (bit & 7)) & 1) === 1
  return !has(XSECRT) && !has(XNOSEE) && (seesInvisible || !has(XINVIS))
}
