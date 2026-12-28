import { describe, expect, it } from 'vitest'
import type { ExitEdge, RoomNode } from 'shared'
import { XINVIS, XNOSEE, XSECRT } from '../world/door.js'
import { exitFlags, makeExitTo, makeRoom } from '../world/roomFixtures.testutil.js'
import { indexRegions, type WorldMapRegion } from '../world/worldMap.js'
import { projectRegionMap } from './projectRegionMap.js'

/** 지역 지도의 가림(region-map-exploration 스펙 §3.3). 표의 줄마다 테스트가 있다. */

const SQUARE = 1
const FOUNTAIN = 2
const ALLEY = 3
const FOREST = 11
const CAVE = 12
/** 배치에도 그래프에도 없는 방. */
const NOWHERE = 99

/** 출구 표는 (번호, 자리)로 구분된다. 광장에서 숲 지역의 두 방으로 간다. */
const TOWN: WorldMapRegion = {
  id: 7,
  name: '마을',
  initiallyVisible: false,
  rooms: [
    { id: SQUARE, x: 0, y: 0 },
    { id: FOUNTAIN, x: 0, y: -1 },
    { id: ALLEY, x: 1, y: 0 },
  ],
  exitMarkers: [
    // 이름과 도착 방이 광장의 것과 같다. 출구가 있는 방까지 견줘야 가려진다
    { room: ALLEY, exit: '문', to: FOREST, x: 2, y: 0 },
    { room: SQUARE, exit: '문', to: FOREST, x: -1, y: 0 },
    { room: SQUARE, exit: '문', to: CAVE, x: -1, y: 1 },
  ],
}
const WOODS: WorldMapRegion = {
  id: 8,
  name: '숲 지역',
  initiallyVisible: false,
  rooms: [
    { id: FOREST, x: 40, y: 41 },
    { id: CAVE, x: 42, y: 43 },
  ],
  exitMarkers: [],
}

const WORLD_MAP = indexRegions([TOWN, WOODS])

const NAMES: Record<number, string> = {
  [SQUARE]: '광장',
  [FOUNTAIN]: '분수대',
  [ALLEY]: '뒷골목',
  [FOREST]: '어두운 숲',
  [CAVE]: '동굴',
}

/** 광장의 출구를 `exits`로 두고 `known`만 아는 사람의 마을 지도를 만든다. */
function project(
  exits: ExitEdge[],
  known: readonly number[],
  { seesInvisible = false, squareName = '광장' } = {},
) {
  const graph = new Map<number, RoomNode>(
    Object.entries(NAMES).map(([id, name]) => {
      const roomId = Number(id)
      const node = makeRoom({ roomId, name, longDesc: `${name}의 설명`, exits: [] })
      return [roomId, roomId === SQUARE ? { ...node, name: squareName, exits } : node]
    }),
  )
  return projectRegionMap(TOWN, {
    worldMap: WORLD_MAP,
    resolveRoom: (roomId) => graph.get(roomId),
    viewer: {
      seesInvisible,
      knownRoom: (roomId) => {
        const room = known.includes(roomId) ? graph.get(roomId) : undefined
        return room && { roomId, name: room.name }
      },
    },
  })
}

const exitsOfSquare = (...args: Parameters<typeof project>) =>
  project(...args).rooms.find(({ roomId }) => roomId === SQUARE)?.exits

describe('projectRegionMap', () => {
  it('아는 방은 번호, 이름, 설명, 자리, 출구를 배치의 차례로 싣는다', () => {
    expect(project([makeExitTo('북', FOUNTAIN)], [FOUNTAIN, SQUARE])).toEqual({
      id: 7,
      name: '마을',
      rooms: [
        {
          roomId: SQUARE,
          name: '광장',
          longDesc: '광장의 설명',
          x: 0,
          y: 0,
          exits: [{ kind: 'room', name: '북', roomId: FOUNTAIN }],
        },
        { roomId: FOUNTAIN, name: '분수대', longDesc: '분수대의 설명', x: 0, y: -1, exits: [] },
      ],
    })
  })

  it('이름이 빈 아는 방은 빈 이름으로 싣는다', () => {
    expect(project([], [SQUARE], { squareName: '' }).rooms).toMatchObject([{ name: '' }])
  })

  it('안 가 본 방은 출구 이름과 모름만 남고 번호, 이름, 설명, 자리가 없다', () => {
    const region = project([makeExitTo('동', ALLEY)], [SQUARE])

    expect(region.rooms.map(({ roomId }) => roomId)).toEqual([SQUARE])
    expect(region.rooms[0]?.exits).toEqual([{ kind: 'unknown', name: '동' }])
    expect(JSON.stringify(region)).not.toContain('뒷골목')
  })

  it.each([
    ['XSECRT', XSECRT],
    ['XNOSEE', XNOSEE],
  ])('%s 비밀 출구는 아는 방으로 가고 투명한 것을 봐도 싣지 않는다', (_name, bit) => {
    const exits = [
      makeExitTo('북', FOUNTAIN, exitFlags(bit)),
      makeExitTo('문', FOREST, exitFlags(bit)),
    ]
    expect(exitsOfSquare(exits, [SQUARE, FOUNTAIN, FOREST], { seesInvisible: true })).toEqual([])
  })

  it('투명 출구는 투명한 것을 볼 때만 싣는다 — 다른 지역으로 가는 표도 같다', () => {
    const exits = [
      makeExitTo('북', FOUNTAIN, exitFlags(XINVIS)),
      makeExitTo('문', FOREST, exitFlags(XINVIS)),
    ]
    const known = [SQUARE, FOUNTAIN]

    expect(exitsOfSquare(exits, known)).toEqual([])
    expect(exitsOfSquare(exits, known, { seesInvisible: true })).toEqual([
      { kind: 'room', name: '북', roomId: FOUNTAIN },
      { kind: 'region', name: '문', x: -1, y: 0, to: null },
    ])
  })

  it('다른 지역으로 가는 출구는 도착 방을 알면 표의 자리와 지역을 싣고, 방 번호와 이름은 싣지 않는다', () => {
    const exits = exitsOfSquare([makeExitTo('문', FOREST)], [SQUARE, FOREST])
    expect(exits).toEqual([
      { kind: 'region', name: '문', x: -1, y: 0, to: { id: 8, name: '숲 지역' } },
    ])
  })

  it('아는 지역이라도 도착 방에 안 가 봤으면 표는 모름이다', () => {
    const region = project([makeExitTo('문', CAVE)], [SQUARE, FOREST])

    expect(region.rooms[0]?.exits).toEqual([{ kind: 'region', name: '문', x: -1, y: 1, to: null }])
    expect(JSON.stringify(region)).not.toContain('숲 지역')
  })

  it('이름이 같은 출구 둘은 도착 방으로 표를 가른다', () => {
    const exits = [makeExitTo('문', CAVE), makeExitTo('문', FOREST)]
    expect(exitsOfSquare(exits, [SQUARE, CAVE])).toEqual([
      { kind: 'region', name: '문', x: -1, y: 1, to: { id: 8, name: '숲 지역' } },
      { kind: 'region', name: '문', x: -1, y: 0, to: null },
    ])
  })

  it('이어진 방이 없는 출구는 안 가 본 방과 똑같은 모름이다', () => {
    const [missing] = exitsOfSquare([makeExitTo('동', NOWHERE)], [SQUARE]) ?? []
    const [unvisited] = exitsOfSquare([makeExitTo('동', ALLEY)], [SQUARE]) ?? []
    expect(missing).toEqual({ kind: 'unknown', name: '동' })
    expect(missing).toEqual(unvisited)
  })

  it.each([
    ['아는', [SQUARE, FOREST]],
    ['모르는', [SQUARE]],
  ])('표가 없는 다른 지역 출구는 %s 방으로 가도 모름이다 — 덜 알리는 쪽이다', (_label, known) => {
    expect(exitsOfSquare([makeExitTo('굴', FOREST)], known)).toEqual([
      { kind: 'unknown', name: '굴' },
    ])
  })

  it('아는 방이 없으면 방 목록이 비고, 남은 방의 수를 알리지 않는다', () => {
    expect(project([makeExitTo('북', FOUNTAIN)], [])).toEqual({ id: 7, name: '마을', rooms: [] })
  })

  it('아는 방이라도 그래프에 없으면 싣지 않는다', () => {
    const region = projectRegionMap(TOWN, {
      worldMap: WORLD_MAP,
      resolveRoom: () => undefined,
      viewer: { seesInvisible: false, knownRoom: (roomId) => ({ roomId, name: '광장' }) },
    })
    expect(region.rooms).toEqual([])
  })
})
