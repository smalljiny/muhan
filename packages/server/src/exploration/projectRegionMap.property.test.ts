import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { serverEventSchema, type MapResultEvent, type RoomNode } from 'shared'
import { expectAllSeen } from '../property/expectAllSeen.testutil.js'
import { resolvePropertySeed } from '../property/resolvePropertySeed.testutil.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { createLiveCharacterRegistry } from '../world/liveCharacterRegistry.js'
import { loadWorldGraph } from '../world/worldGraph.js'
import { loadWorldMap, type WorldMapRegion } from '../world/worldMap.js'
import { addExploredRoom, hasExploredRoom } from './exploredRooms.js'
import { createKnownRoomResolver } from './knownPlaces.js'
import { projectRegionMap } from './projectRegionMap.js'

/** 실제 월드의 지역 지도에 모르는 것이 실리지 않는지 본다(region-map-exploration 스펙 §3.3). */

const ME = 'me'
/** 어느 방의 번호도 아닌 값. */
const NO_ROOM = 987_654
const NUM_RUNS = 300

const graph = loadWorldGraph()
const worldMap = loadWorldMap()
const regions = [...worldMap.regions.values()]

type RegionMap = MapResultEvent['region']

/** 구현과 따로 적은 아는 방 판정. */
const isKnown = (explored: string, roomId: number): boolean =>
  graph.has(roomId) &&
  (worldMap.initiallyVisibleRoomIds.has(roomId) || hasExploredRoom(explored, roomId))

const has = (flags: readonly number[], bit: number): boolean =>
  (((flags[bit >> 3] ?? 0) >> (bit & 7)) & 1) === 1
const isSecret = (flags: readonly number[]): boolean => has(flags, 0) || has(flags, 19)
const isInvisible = (flags: readonly number[]): boolean => has(flags, 1)

interface Scene {
  readonly region: WorldMapRegion
  readonly explored: string
  readonly seesInvisible: boolean
}

function sceneAt(roomId: number, explored: Iterable<number>): [Scene] {
  const region = worldMap.regions.get(worldMap.placeByRoomId.get(roomId)?.regionId ?? -1)
  if (region === undefined) throw new Error(`배치에 없는 방: ${roomId}`)
  return [{ region, explored: [...explored].reduce(addExploredRoom, ''), seesInvisible: false }]
}

/** 출구의 네 갈래를 모두 지나는 장면 — 다 아는 `상가 1층`, 처음의 `상가 1층`, 한 방만 아는 수련장. */
const EXAMPLES = [sceneAt(1001, graph.keys()), sceneAt(1001, []), sceneAt(200, [200])]

/** 지역 하나와, 그 지역의 방과 이웃 일부와 아무 방 몇 곳을 가 본 기록. */
const sceneArb: fc.Arbitrary<Scene> = fc.constantFrom(...regions).chain((region) => {
  const inside = region.rooms.map(({ id }) => id)
  const across = region.exitMarkers.map(({ to }) => to)
  return fc.record({
    region: fc.constant(region),
    explored: fc
      .tuple(
        fc.subarray(inside),
        fc.subarray(across),
        fc.array(fc.constantFrom(...graph.keys()), { maxLength: 30 }),
      )
      .map((groups) => groups.flat().reduce(addExploredRoom, '')),
    seesInvisible: fc.boolean(),
  })
})

function project(
  region: WorldMapRegion,
  explored: string,
  seesInvisible: boolean,
  rooms: ReadonlyMap<number, RoomNode> = graph,
): RegionMap {
  const liveRegistry = createLiveCharacterRegistry()
  const character = makeCharacter({ _id: ME, exploredRooms: explored })
  liveRegistry.register({ character, inventory: [] })
  const resolveRoom = (roomId: number): RoomNode | undefined => rooms.get(roomId)
  const resolveKnownRoom = createKnownRoomResolver({ worldMap, liveRegistry, resolveRoom })
  return projectRegionMap(region, {
    worldMap,
    resolveRoom,
    viewer: { seesInvisible, knownRoom: (roomId) => resolveKnownRoom(ME, roomId) },
  })
}

const eventOf = (region: RegionMap): MapResultEvent => ({
  type: 'map:result',
  region,
  knownRegions: [],
})

describe('실제 월드의 지역 지도 (property)', () => {
  it('실린 방과 지역은 모두 아는 곳이고, 출구는 보이는 것뿐이다', () => {
    const seed = resolvePropertySeed()
    const seen = { room: 0, unknown: 0, region: 0, nullRegion: 0 }
    fc.assert(
      fc.property(sceneArb, ({ region, explored, seesInvisible }) => {
        const map = project(region, explored, seesInvisible)
        const expected = region.rooms.filter(({ id }) => isKnown(explored, id))
        const listed = new Set(expected.map(({ id }) => id))
        expect(map.rooms.map(({ roomId: id, x, y }) => ({ id, x, y }))).toEqual(expected)
        for (const { roomId, exits } of map.rooms) {
          const visible = (graph.get(roomId)?.exits ?? []).filter(
            ({ flags }) => !isSecret(flags) && (seesInvisible || !isInvisible(flags)),
          )
          expect(exits.map(({ name }) => name)).toEqual(visible.map(({ name }) => name))
          exits.forEach((exit, index) => {
            const target = visible[index]?.targetRoomId ?? NO_ROOM
            if (exit.kind === 'region') {
              const place = { room: roomId, exit: exit.name, to: target, x: exit.x, y: exit.y }
              expect(region.exitMarkers).toContainEqual(place)
            }
            const targetRegion = worldMap.placeByRoomId.get(target)?.regionId
            if (exit.kind === 'room') {
              expect(exit.roomId).toBe(target)
              expect(listed.has(target)).toBe(true)
              seen.room += 1
            } else if (exit.kind === 'region' && exit.to !== null) {
              expect(isKnown(explored, target)).toBe(true)
              expect(exit.to.id).toBe(targetRegion)
              expect(targetRegion).not.toBe(region.id)
              seen.region += 1
            } else {
              expect(isKnown(explored, target)).toBe(false)
              // 다른 지역으로 가는 표는 모두 자리가 있다.
              const crosses = targetRegion !== undefined && targetRegion !== region.id
              expect(exit.kind).toBe(crosses ? 'region' : 'unknown')
              seen[exit.kind === 'region' ? 'nullRegion' : 'unknown'] += 1
            }
          })
        }
      }),
      { numRuns: NUM_RUNS + EXAMPLES.length, seed, examples: EXAMPLES },
    )
    expectAllSeen(seen, seed)
  })

  it('모르는 방의 이름, 설명, 출구가 달라도 직렬화한 답이 같다', () => {
    fc.assert(
      fc.property(sceneArb, ({ region, explored, seesInvisible }) => {
        const masked = new Map(
          [...graph].map(([roomId, room]) => [
            roomId,
            isKnown(explored, roomId)
              ? room
              : { ...room, name: '가려진 방', longDesc: '가려진 설명', exits: [] },
          ]),
        )
        const event = eventOf(project(region, explored, seesInvisible))
        expect(JSON.stringify(event)).toBe(
          JSON.stringify(eventOf(project(region, explored, seesInvisible, masked))),
        )
        expect(serverEventSchema.parse(event)).toEqual(event)
      }),
      { numRuns: NUM_RUNS, seed: resolvePropertySeed() },
    )
  })
})
