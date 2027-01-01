import { isDeepStrictEqual } from 'node:util'
import { serverEventSchema, type MapResultEvent, type ServerEvent } from 'shared/protocol'

import {
  expectedExitPlaces,
  expectedRegionMap,
  knownRegionsOf,
  visibleExits,
  type World,
} from './explorationWorld'

// 누출 검사 — 서버가 보낸 프레임을 받은 차례대로 읽어, 안 가 본 곳이 실렸는지 본다.
//
// 방 이름은 겹치는 것이 많아 글만으로는 가릴 수 없다. 방 화면의 exitPlaces와 map:result는 방 번호와 출구의 짝으로
// 월드 데이터에서 셈한 정답(explorationWorld.ts)과 견준다. 덜 보내도 정답과 달라 실패한다. 나머지 프레임에서는
// 모르는 방의 번호와, 아는 방과 겹치지 않는 이름을 찾는다.
// 어둡거나 눈이 멀어 가려진 방 화면은 시설과 수련장의 직업까지 비었는지 본다.
//
// `봐 <출구>`는 원본 규칙대로 옆방의 이름을 보이므로, 걷는 동안 쓰지 않아야 한다.

export interface LeakReport {
  readonly violations: readonly string[]
  /** 검사한 것의 수. unknownPlaces는 places 가운데 모름으로 온 것이다. */
  readonly counts: Readonly<Record<'roomViews' | 'places' | 'unknownPlaces' | 'maps', number>>
}

type RoomView = Omit<Extract<ServerEvent, { type: 'world:room' }>, 'type' | 'refresh'>

/** 문장 안에서도 찾는 이름의 길이. 더 짧은 이름(`서`, `마을`)은 흔한 낱말이라 값 전체가 같을 때만 본다. */
const PHRASE_MIN_LENGTH = 4

const show = (value: unknown): string => JSON.stringify(value) ?? '없음'

function parseFrame(frame: string): ServerEvent | undefined {
  try {
    return serverEventSchema.safeParse(JSON.parse(frame)).data
  } catch {
    // JSON이 아니다
    return undefined
  }
}

/** 두 배열에서 처음으로 다른 자리. 같으면 undefined다. */
function firstDifference(actual: readonly unknown[], expected: readonly unknown[]) {
  const length = Math.max(actual.length, expected.length)
  const at = Array.from({ length }, (_, index) => index).find(
    (index) => !isDeepStrictEqual(actual[index], expected[index]),
  )
  return at === undefined ? undefined : { at, got: show(actual[at]), want: show(expected[at]) }
}

function compareLists(label: string, actual: readonly unknown[], expected: readonly unknown[]) {
  const difference = firstDifference(actual, expected)
  if (difference === undefined) return []
  const { at, got, want } = difference
  return [`${label}의 ${at}번째 값이 ${got}이다. 정답은 ${want}이다`]
}

/** 안 가 본 방과 지역의 이름. 아는 곳과 이름이 같으면 가릴 수 없어 뺀다. */
function unknownNamesOf(world: World, known: ReadonlySet<number>): string[] {
  const knownRegions = new Set(knownRegionsOf(world, known))
  const places = [
    ...[...world.rooms].map(([id, { name }]) => ({ name: name.trim(), isKnown: known.has(id) })),
    ...world.regions.map((it) => ({ name: it.name.trim(), isKnown: knownRegions.has(it) })),
  ]
  const knownNames = new Set(places.filter(({ isKnown }) => isKnown).map(({ name }) => name))
  return places.map(({ name }) => name).filter((name) => name !== '' && !knownNames.has(name))
}

/** 내용이 정해지지 않은 값에서 모르는 방의 번호와, 모르는 방과 지역의 이름을 찾는다. */
function findUnknownPlaces(value: unknown, world: World, known: ReadonlySet<number>): string[] {
  const unknownNames = unknownNamesOf(world, known)
  const found: string[] = []
  const visit = (it: unknown, key: string) => {
    if (typeof it === 'number' && /roomId$/i.test(key) && !known.has(it)) found.push(`${it}번`)
    if (typeof it === 'string') {
      const name = unknownNames.find(
        (unknown) =>
          it.trim() === unknown || (unknown.length >= PHRASE_MIN_LENGTH && it.includes(unknown)),
      )
      if (name !== undefined) found.push(name)
    }
    if (typeof it === 'object' && it !== null) {
      for (const [childKey, child] of Object.entries(it)) visit(child, childKey)
    }
  }
  visit(value, '')
  return found
}

/** 방 화면 하나를 정답과 견준다. 가려진 방은 비어 있어야 한다. */
function checkRoomView(view: RoomView, world: World, known: ReadonlySet<number>): string[] {
  const { roomId, name, longDesc, exits, exitPlaces, occupants, items, creatures, obscured } = view
  const { services, trainingClass } = view
  const room = world.rooms.get(roomId)
  if (room === undefined) return [`없는 ${roomId}번 방의 화면이다`]
  const isShown = obscured === undefined
  const wantExits = isShown ? visibleExits(room).map((exit) => exit.name) : []
  const wantPlaces = isShown ? expectedExitPlaces(world, room, known) : []
  const wantTexts = isShown ? [room.name, room.long_desc] : ['', '']
  const label = `${roomId}번 방`
  return [
    ...compareLists(`${label}의 이름과 설명`, [name, longDesc], wantTexts),
    ...compareLists(`${label}의 exits`, exits, wantExits),
    ...compareLists(`${label}의 exitPlaces`, exitPlaces, wantPlaces),
    // 보이는 방의 시설은 견주지 않는다.
    ...(isShown
      ? []
      : [
          ...compareLists(`${label}의 services`, services, []),
          ...compareLists(`${label}의 trainingClass`, [trainingClass], [null]),
        ]),
    ...findUnknownPlaces({ occupants, items, creatures }, world, known).map(
      (place) => `${label}의 목록에 모르는 곳이 있다: ${place}`,
    ),
  ]
}

/** 지역 지도 하나를 정답과 견준다. here는 지금 있는 방이고, 알 수 없으면 undefined다. */
function checkMap(
  { region, knownRegions, currentRoomId }: MapResultEvent,
  world: World,
  known: ReadonlySet<number>,
  here: number | undefined,
): string[] {
  const wantRegions = knownRegionsOf(world, known)
  const source = wantRegions.find(({ id }) => id === region.id)
  if (source === undefined) return [`모르는 지역의 지도다: ${region.name}`]
  const want = expectedRegionMap(world, source, known)
  const wantRooms = new Map(want.rooms.map((room) => [room.roomId, room]))
  const extra = region.rooms.filter(({ roomId }) => !wantRooms.has(roomId))
  const gotIds = new Set(region.rooms.map(({ roomId }) => roomId))
  const missing = want.rooms.filter(({ roomId }) => !gotIds.has(roomId))
  const wrongRooms = region.rooms.flatMap(({ exits, ...room }) => {
    const { exits: wantExits, ...wantRoom } = wantRooms.get(room.roomId) ?? {}
    if (wantExits === undefined) return []
    const label = `${region.name} 지도의 ${room.roomId}번 방`
    return [
      ...(isDeepStrictEqual(room, wantRoom) ? [] : [`${label}: ${show(room)}`]),
      ...compareLists(`${label}의 출구`, exits, wantExits),
    ]
  })
  return [
    ...extra.map(({ roomId, name }) => `지도에 모르는 방 ${roomId}번이 있다: ${name}`),
    ...missing.map(({ roomId }) => `지도에 아는 방 ${roomId}번이 없다`),
    ...wrongRooms,
    ...compareLists('지도의 지역 이름', [region.name], [want.name]),
    ...compareLists(
      'knownRegions',
      knownRegions,
      wantRegions.map(({ id, name }) => ({ id, name })),
    ),
    ...compareLists('currentRoomId', [currentRoomId], [here]),
  ]
}

/** 볼 것이 없어서 통과하는 일이 없게, 못 본 것을 적는다. */
const unseen = (counts: LeakReport['counts'], remaining: readonly number[]): string[] => [
  ...(counts.roomViews === 0 ? ['방 화면을 하나도 보지 못했다'] : []),
  ...(counts.maps === 0 ? ['지도를 하나도 보지 못했다'] : []),
  ...(remaining.length === 0 ? [] : [`길을 다 걷지 않았다. 남은 방: ${remaining.join(', ')}`]),
]

/**
 * 받은 프레임을 차례로 검사한다. walk는 걸은 방의 번호이고, 다시 접속해 같은 방의 화면을 또 받아도 한 번만 적는다.
 * 아는 방은 처음부터 보이는 방과, walk의 차례대로 화면을 받은 방이다. 볼 것이 없었거나 길을 다 걷지 않았어도 위반이다.
 */
export function inspectFrames(
  frames: readonly string[],
  world: World,
  walk: readonly number[],
): LeakReport {
  const known = new Set(world.startingRooms)
  const violations: string[] = []
  const counts = { roomViews: 0, places: 0, unknownPlaces: 0, maps: 0 }
  let steps = 0
  let here: { readonly roomId: number; readonly isShown: boolean } | undefined

  const inspectView = (view: RoomView, isEntry: boolean): string[] => {
    const { roomId, obscured, exitPlaces } = view
    if (roomId !== here?.roomId) {
      if (!isEntry || roomId !== walk[steps]) return [`걷지 않은 ${roomId}번 방의 화면이다`]
      steps += 1
    }
    here = { roomId, isShown: obscured === undefined }
    if (here.isShown) known.add(roomId)
    counts.roomViews += 1
    counts.places += exitPlaces.length
    counts.unknownPlaces += exitPlaces.filter((place) => place === null).length
    return checkRoomView(view, world, known)
  }

  const inspectEvent = (event: ServerEvent): string[] => {
    if (event.type === 'world:room') return inspectView(event, true)
    if (event.type === 'info:result' && event.action === 'look' && event.kind === 'room') {
      return inspectView(event.view, false)
    }
    if (event.type === 'map:result') {
      counts.maps += 1
      return checkMap(event, world, known, here?.isShown === true ? here.roomId : undefined)
    }
    return findUnknownPlaces(event, world, known).map(
      (place) => `${event.type}에 모르는 곳이 있다: ${place}`,
    )
  }

  for (const [index, frame] of frames.entries()) {
    const event = parseFrame(frame)
    const found = event === undefined ? ['프로토콜에 없는 프레임이다'] : inspectEvent(event)
    violations.push(...found.map((text) => `${index}번째 프레임: ${text}`))
  }
  return { violations: [...violations, ...unseen(counts, walk.slice(steps))], counts }
}
