import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import type { MapExit, MapResultEvent } from 'shared/protocol'

// 월드 데이터에서 셈한 지도의 정답(region-map-exploration 스펙 §3.3). 서버의 가림 함수를 쓰지 않고 rooms.json과
// map.json에서 따로 셈한다. 같은 함수를 쓰면 그 함수의 잘못을 함께 놓친다.

interface WorldExit {
  readonly name: string
  readonly room: number
  readonly flags: readonly number[]
}

export interface WorldRoom {
  readonly id: number
  readonly name: string
  readonly long_desc: string
  readonly exits: readonly WorldExit[]
  readonly lolevel: number
  readonly hilevel: number
  readonly random: readonly number[]
  readonly monsters: readonly { readonly name: string; readonly flags: string }[]
}

export interface WorldRegion {
  readonly id: number
  readonly name: string
  readonly initiallyVisible: boolean
  readonly rooms: readonly { readonly id: number; readonly x: number; readonly y: number }[]
  readonly exitMarkers: readonly {
    readonly room: number
    readonly exit: string
    readonly to: number
    readonly x: number
    readonly y: number
  }[]
}

export interface World {
  readonly rooms: ReadonlyMap<number, WorldRoom>
  readonly regions: readonly WorldRegion[]
  /** 방 번호 → 그 방이 놓인 지역. */
  readonly regionOf: ReadonlyMap<number, WorldRegion>
  /** 가 보지 않아도 보이는 방. */
  readonly startingRooms: ReadonlySet<number>
}

/** 처음부터 보이는 지역을 가리키는 방(스펙 §3.1). 지역에 적힌 표시를 읽지 않아, 표시가 잘못 늘어도 드러난다. */
const STARTING_REGION_ROOMS = [1001, 1014, 1033, 1052, 1070, 49]

/** 출구 목록에 나오지 않는 비트 — XSECRT, XINVIS, XNOSEE. 시드 캐릭터는 투명한 것을 볼 수 없다. */
const HIDDEN_EXIT_BITS = [0, 1, 19]

/** 스스로 덤비는 몬스터의 비트 — MAGGRE, MGAGGR, MEAGGR. */
const AGGRESSIVE_BITS = [6, 39, 40]

const hasBit = (bytes: readonly number[], bit: number): boolean =>
  ((bytes[bit >> 3] ?? 0) & (1 << (bit & 7))) !== 0

function readWorldFile(name: string): unknown {
  const path = fileURLToPath(new URL(`../../../data/world/${name}`, import.meta.url))
  return JSON.parse(readFileSync(path, 'utf8'))
}

export function loadWorld(): World {
  const rooms = readWorldFile('rooms.json') as readonly WorldRoom[]
  const { regions } = readWorldFile('map.json') as { readonly regions: readonly WorldRegion[] }
  const regionOf = new Map(regions.flatMap((region) => region.rooms.map(({ id }) => [id, region])))
  const starting = STARTING_REGION_ROOMS.flatMap((id) => regionOf.get(id)?.rooms ?? [])
  return {
    rooms: new Map(rooms.map((room) => [room.id, room])),
    regions,
    regionOf,
    startingRooms: new Set(starting.map(({ id }) => id)),
  }
}

export const visibleExits = ({ exits }: WorldRoom): readonly WorldExit[] =>
  exits.filter(({ flags }) => !HIDDEN_EXIT_BITS.some((bit) => hasBit(flags, bit)))

/** 보이는 출구마다 가는 방의 이름. 모르는 방이면 null이다. */
export const expectedExitPlaces = (
  world: World,
  room: WorldRoom,
  known: ReadonlySet<number>,
): readonly (string | null)[] =>
  visibleExits(room).map((exit) =>
    known.has(exit.room) ? (world.rooms.get(exit.room)?.name ?? null) : null,
  )

function expectedExit(
  world: World,
  { id, exitMarkers }: WorldRegion,
  roomId: number,
  exit: WorldExit,
  known: ReadonlySet<number>,
): MapExit {
  const { name } = exit
  const target = world.regionOf.get(exit.room)
  const isKnown = known.has(exit.room)
  if (target === undefined || (target.id === id && !isKnown)) return { kind: 'unknown', name }
  if (target.id === id) return { kind: 'room', name, roomId: exit.room }
  const marker = exitMarkers.find(
    (it) => it.room === roomId && it.exit === name && it.to === exit.room,
  )
  if (marker === undefined) throw new Error(`${roomId}번 방 '${name}' 출구의 표가 없다`)
  const to = isKnown ? { id: target.id, name: target.name } : null
  return { kind: 'region', name, x: marker.x, y: marker.y, to }
}

/** 아는 방만 담은 지역의 지도. */
export function expectedRegionMap(
  world: World,
  region: WorldRegion,
  known: ReadonlySet<number>,
): MapResultEvent['region'] {
  const rooms = region.rooms.flatMap(({ id, x, y }) => {
    const room = known.has(id) ? world.rooms.get(id) : undefined
    if (room === undefined) return []
    const exits = visibleExits(room).map((exit) => expectedExit(world, region, id, exit, known))
    return [{ roomId: id, name: room.name, longDesc: room.long_desc, x, y, exits }]
  })
  return { id: region.id, name: region.name, rooms }
}

/** 아는 방이 하나라도 있는 지역. */
export const knownRegionsOf = (
  { regions }: World,
  known: ReadonlySet<number>,
): readonly WorldRegion[] => regions.filter(({ rooms }) => rooms.some(({ id }) => known.has(id)))

const isAggressive = ({ flags }: WorldRoom['monsters'][number]): boolean => {
  const bytes = flags.match(/../g)?.map((byte) => parseInt(byte, 16)) ?? []
  return AGGRESSIVE_BITS.some((bit) => hasBit(bytes, bit))
}

/**
 * 출구를 차례로 지나 들어가는 방의 번호. 첫 번호는 출발하는 방이다. 문, 열쇠, 시각, 레벨에 막히거나 싸움이 날 수 있는
 * 길이면 던진다. 월드 데이터가 바뀌어 길이 막히면 브라우저를 열기 전에 까닭이 나온다.
 */
export function walkOf(world: World, start: number, route: readonly string[]): readonly number[] {
  const walk = [start]
  for (const name of route) {
    const here = walk.at(-1) ?? start
    const exit = world.rooms.get(here)?.exits.find((it) => it.name === name)
    const next = exit === undefined ? undefined : world.rooms.get(exit.room)
    if (exit === undefined || next === undefined) {
      throw new Error(`${here}번 방에서 '${name}'로 갈 수 없다`)
    }
    const { lolevel, hilevel, random, monsters } = next
    if (exit.flags.some((byte) => byte !== 0)) {
      throw new Error(`${here}번 방의 '${name}'에 조건이 있다`)
    }
    if (lolevel !== 0 || hilevel !== 0) throw new Error(`${next.id}번 방에 레벨 제한이 있다`)
    if (random.some((id) => id !== 0) || monsters.some(isAggressive)) {
      throw new Error(`${next.id}번 방에서 싸움이 날 수 있다`)
    }
    walk.push(next.id)
  }
  return walk
}
