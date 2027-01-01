import { expect, test } from '@playwright/test'
import type { MapExit, MapResultEvent, ServerEvent } from 'shared/protocol'

import { makeRoom, roomEvent } from '../src/test/roomFixtures.testutil'
import {
  expectedExitPlaces,
  expectedRegionMap,
  knownRegionsOf,
  loadWorld,
  visibleExits,
} from './explorationWorld'
import { inspectFrames } from './leakCheck'

// 누출 검사(leakCheck.ts)의 테스트 — 안 가 본 곳을 일부러 넣은 프레임에서 검사가 실패하는지 본다. 브라우저도 서버도
// 쓰지 않는다.

const world = loadWorld()

/** 마을 거리의 북동쪽 끝. 처음부터 보이는 방이고, 북과 흑전사는 안 가 본 다른 지역으로 간다. */
const EDGE = 67
/** EDGE의 북쪽 방. 북은 같은 지역의 안 가 본 방(BOOTH)으로 간다. */
const ROAD = 2701
const BOOTH = 2703
const WALK = [EDGE, ROAD]
const KNOWN = new Set([...world.startingRooms, ROAD])

const roomOf = (id: number) => {
  const room = world.rooms.get(id)
  if (room === undefined) throw new Error(`${id}번 방이 없다`)
  return room
}
const regionOf = (id: number) => {
  const region = world.regionOf.get(id)
  if (region === undefined) throw new Error(`${id}번 방의 지역이 없다`)
  return region
}

/** 서버가 보내야 할 방. known은 그때 아는 방이다. */
function room(id: number, known: ReadonlySet<number>) {
  const it = roomOf(id)
  return makeRoom({
    roomId: id,
    name: it.name,
    longDesc: it.long_desc,
    exits: visibleExits(it).map(({ name }) => name),
    exitPlaces: [...expectedExitPlaces(world, it, known)],
    occupants: [],
    items: [],
    creatures: [],
  })
}
const edge = room(EDGE, world.startingRooms)
const road = room(ROAD, KNOWN)

const map = (id: number): MapResultEvent => ({
  type: 'map:result',
  region: expectedRegionMap(world, regionOf(id), KNOWN),
  knownRegions: knownRegionsOf(world, KNOWN).map(({ id: regionId, name }) => ({
    id: regionId,
    name,
  })),
  currentRoomId: ROAD,
})

/** ROAD가 있는 지역의 지도. 아는 방은 ROAD뿐이다. */
const REGION = map(ROAD).region

/** 그 방이 있는 지역의 지도에서 출구를 바꾼다. */
const mapWith = (id: number, change: (exit: MapExit) => MapExit): MapResultEvent => {
  const clean = map(id)
  const rooms = clean.region.rooms.map((it) => ({ ...it, exits: it.exits.map(change) }))
  return { ...clean, region: { ...clean.region, rooms } }
}

const inspect = (events: readonly ServerEvent[], walk: readonly number[] = WALK) =>
  inspectFrames(
    events.map((event) => JSON.stringify(event)),
    world,
    walk,
  )
/** 새는 것이 없는 프레임. */
const CLEAN = [roomEvent(edge), roomEvent(road), map(ROAD), map(EDGE)]

test('처음부터 보이는 방은 121개이고 배치 파일의 표시와 같다', () => {
  const flagged = world.regions.filter((it) => it.initiallyVisible).flatMap((it) => it.rooms)
  expect(world.startingRooms.size).toBe(121)
  expect(new Set(flagged.map(({ id }) => id))).toEqual(world.startingRooms)
})

test('정답은 비밀 출구를 빼고, 안 가 본 방과 지역을 모름으로 둔다', () => {
  expect([edge.exits, edge.exitPlaces]).toEqual([
    ['동', '서', '남', '북', '흑전사'],
    ['페허가 된 도로', '부서진 상가', '북동쪽 경계선', null, null],
  ])
  // 광장의 휴게실은 비밀 출구다.
  expect(visibleExits(roomOf(1001)).map(({ name }) => name)).toEqual([
    '서',
    '위',
    '밑',
    '동',
    '나가는길',
  ])
  expect(REGION.rooms).toHaveLength(1)
  expect(REGION.rooms[0]?.exits).toMatchObject([
    { kind: 'unknown', name: '북' },
    { kind: 'region', name: '남', to: { name: '마을 거리' } },
  ])
})

test('새는 것이 없으면 통과하고, 본 것의 수를 센다', () => {
  const { violations, counts } = inspect(CLEAN)
  expect(violations).toEqual([])
  expect(counts).toEqual({ roomViews: 2, places: 7, unknownPlaces: 3, maps: 2 })
})

const BOOTH_ROOM = {
  roomId: BOOTH,
  name: roomOf(BOOTH).name,
  longDesc: '',
  x: 0,
  y: 0,
  exits: [],
}
const FAR = { id: regionOf(3330).id, name: regionOf(3330).name }

const LEAKS: readonly (readonly [string, ServerEvent, RegExp])[] = [
  [
    'exitPlaces에 안 가 본 방의 이름',
    roomEvent({ ...road, exitPlaces: [roomOf(BOOTH).name, '북동쪽 경계지역'] }),
    /2701번 방의 exitPlaces.*입장권 판매소/,
  ],
  [
    '방의 출구에 비밀 출구',
    roomEvent({ ...road, exits: [...road.exits, '굴'], exitPlaces: [...road.exitPlaces, null] }),
    /2701번 방의 exits.*굴/,
  ],
  [
    '지도에 안 가 본 방',
    { ...map(ROAD), region: { ...REGION, rooms: [...REGION.rooms, BOOTH_ROOM] } },
    /지도에 모르는 방 2703/,
  ],
  [
    '지도의 출구에 안 가 본 방의 번호',
    mapWith(ROAD, (exit) =>
      exit.kind === 'unknown' ? { kind: 'room', name: exit.name, roomId: BOOTH } : exit,
    ),
    /2701번 방의 출구.*2703/,
  ],
  [
    '지도의 출구 표에 안 가 본 지역의 이름',
    mapWith(EDGE, (exit) =>
      exit.kind === 'region' && exit.name === '흑전사' ? { ...exit, to: FAR } : exit,
    ),
    /67번 방의 출구.*흑전사 회의실/,
  ],
  [
    '아는 지역 목록에 모르는 지역',
    { ...map(ROAD), knownRegions: [...map(ROAD).knownRegions, FAR] },
    /knownRegions.*흑전사 회의실/,
  ],
  [
    '모르는 지역의 지도',
    { ...map(ROAD), region: { ...FAR, rooms: [] } },
    /모르는 지역.*흑전사 회의실/,
  ],
  ['걷지 않은 방의 화면', roomEvent(room(BOOTH, KNOWN)), /걷지 않은 2703번 방/],
  [
    '봐 결과에 걷지 않은 방',
    { type: 'info:result', action: 'look', kind: 'room', view: room(BOOTH, KNOWN) },
    /걷지 않은 2703번 방/,
  ],
  [
    '다른 프레임의 글에 안 가 본 방의 이름',
    { type: 'error', code: 'rule_rejected', message: '북쪽은 입장권 판매소입니다.' },
    /입장권 판매소/,
  ],
  [
    '다른 프레임의 글에 안 가 본 지역의 이름',
    { type: 'error', code: 'rule_rejected', message: '위나라 (2)는 알지 못합니다.' },
    /위나라 \(2\)/,
  ],
]

for (const [name, leak, message] of LEAKS) {
  test(`실패한다: ${name}`, () => {
    const { violations } = inspect([...CLEAN, leak])
    expect(violations.join('\n')).toMatch(message)
  })
}

test('가려진 방은 비어 있어야 하고, 아는 방에 들지 않는다', () => {
  const dark = roomEvent({
    ...room(ROAD, KNOWN),
    ...{ name: '', longDesc: '', exits: [], exitPlaces: [], obscured: 'dark' as const },
  })
  const unlocated: MapResultEvent = {
    type: 'map:result',
    region: expectedRegionMap(world, regionOf(EDGE), world.startingRooms),
    knownRegions: knownRegionsOf(world, world.startingRooms).map(({ id, name }) => ({ id, name })),
  }
  expect(inspect([roomEvent(edge), dark, unlocated]).violations).toEqual([])

  const named = { ...dark, name: roomOf(ROAD).name }
  const located = { ...unlocated, currentRoomId: ROAD }
  expect(inspect([roomEvent(edge), named, located]).violations).toEqual([
    expect.stringMatching(/2701번 방의 이름과 설명/),
    expect.stringMatching(/currentRoomId/),
  ])

  const equipped = { ...dark, services: ['shop' as const], trainingClass: 1 }
  expect(inspect([roomEvent(edge), equipped, unlocated]).violations).toEqual([
    expect.stringMatching(/2701번 방의 services/),
    expect.stringMatching(/2701번 방의 trainingClass/),
  ])
})

test('실패한다: 약속에 없는 칸이나 글이 아닌 프레임', () => {
  const frames = CLEAN.map((event) => JSON.stringify(event))
  const extra = JSON.stringify({ ...roomEvent(road), exitRoomIds: [BOOTH, EDGE] })
  for (const frame of [extra, 'not json']) {
    expect(inspectFrames([...frames, frame], world, WALK).violations).toEqual([
      expect.stringMatching(/프로토콜에 없는 프레임/),
    ])
  }
})

test('실패한다: 볼 프레임이 없거나, 지도가 없거나, 길을 다 걷지 않았다', () => {
  expect(inspectFrames([], world, WALK).violations).toEqual([
    '방 화면을 하나도 보지 못했다',
    '지도를 하나도 보지 못했다',
    '길을 다 걷지 않았다. 남은 방: 67, 2701',
  ])
  expect(inspect(CLEAN.slice(0, 2)).violations).toEqual(['지도를 하나도 보지 못했다'])
  expect(inspect(CLEAN, [...WALK, BOOTH]).violations).toEqual([
    '길을 다 걷지 않았다. 남은 방: 2703',
  ])
})
