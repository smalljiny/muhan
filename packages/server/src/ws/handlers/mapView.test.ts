import { describe, expect, it, vi } from 'vitest'
import { serverEventSchema, type RoomNode, type ServerEvent } from 'shared'
import { addExploredRoom } from '../../exploration/exploredRooms.js'
import { createKnownRoomResolver } from '../../exploration/knownPlaces.js'
import { makeCharacter } from '../../world/characterFixtures.testutil.js'
import { XINVIS } from '../../world/door.js'
import { PBLIND, PDINVI } from '../../world/hexFlags.js'
import { createLiveCharacterRegistry } from '../../world/liveCharacterRegistry.js'
import {
  exitFlags,
  flagsHex,
  makeExitTo,
  makeRoomViewSources,
} from '../../world/roomFixtures.testutil.js'
import { loadWorldGraph } from '../../world/worldGraph.js'
import { loadWorldMap } from '../../world/worldMap.js'
import type { MapHandlerDeps } from '../mapDeps.js'
import { createMapViewHandler } from './mapView.js'

/** `map:view`(region-map-exploration 스펙 §3.4) — 실제 월드와 배치로 어느 지역을 보낼지 본다. */

const ME = 'char-1'
const actor = { accountId: 'acct-1', characterId: ME }
/** `상가 1층`의 방. */
const SQUARE = 1001
/** 처음부터 보이는 지역 밖의 방. */
const TRAINING = 200
const MAX_BUFFERED_BYTES = 1024 * 1024

const graph = loadWorldGraph()
const worldMap = loadWorldMap()
const exploredAll = [...graph.keys()].reduce(addExploredRoom, '')

const regionIdOf = (roomId: number): number => {
  const place = worldMap.placeByRoomId.get(roomId)
  if (place === undefined) throw new Error(`배치에 없는 방: ${roomId}`)
  return place.regionId
}

interface Scene {
  readonly at?: number
  readonly explored?: string
  readonly flags?: string
  readonly rooms?: ReadonlyMap<number, RoomNode>
  readonly overrides?: Partial<MapHandlerDeps>
}

/** `at`번 방에 선 캐릭터로 `map:view`를 처리한다. 기록기는 기본으로 아무것도 적지 않는다. */
function setup({ at = SQUARE, explored = '', flags = '', rooms = graph, overrides }: Scene = {}) {
  const liveRegistry = createLiveCharacterRegistry()
  const character = makeCharacter({ _id: ME, exploredRooms: explored })
  liveRegistry.register({ character, inventory: [] })
  const resolveRoomById = (roomId: number): RoomNode | undefined => rooms.get(roomId)
  const deps: MapHandlerDeps = {
    worldMap,
    liveRegistry,
    resolveRoom: () => rooms.get(at),
    resolveRoomById,
    ...makeRoomViewSources({
      resolveActorFlags: () => flags,
      resolveKnownRoom: createKnownRoomResolver({
        worldMap,
        liveRegistry,
        resolveRoom: resolveRoomById,
      }),
    }),
    recordExploredRoom: vi.fn(),
    ...overrides,
  }
  const handler = createMapViewHandler(deps)
  const view = (regionId?: number, id?: string) =>
    handler({ type: 'map:view', regionId, id }, actor) as ServerEvent
  const result = (regionId?: number) => {
    const event = view(regionId)
    if (event.type !== 'map:result') throw new Error(`지도가 아니다: ${JSON.stringify(event)}`)
    return event
  }
  return { character, view, result }
}

describe('map:view 핸들러', () => {
  it('지역을 지정하지 않으면 지금 있는 지역과 지금 방 번호, 아는 지역의 목록을 보낸다', () => {
    const { result } = setup({ at: TRAINING, explored: addExploredRoom('', TRAINING) })

    const event = result()

    expect(event.currentRoomId).toBe(TRAINING)
    expect(event.region.id).toBe(regionIdOf(TRAINING))
    expect(event.region.rooms.map(({ roomId }) => roomId)).toEqual([TRAINING])
    expect(event.knownRegions).toHaveLength(7)
    expect(event.knownRegions).toContainEqual({ id: event.region.id, name: event.region.name })
    expect(serverEventSchema.parse(event)).toEqual(event)
  })

  it('아는 다른 지역을 지정하면 그 지역을 보내고 지금 방 번호는 그대로다', () => {
    const { result } = setup({ at: TRAINING, explored: addExploredRoom('', TRAINING) })
    expect(result(regionIdOf(SQUARE))).toMatchObject({
      region: { id: regionIdOf(SQUARE), name: '상가 1층' },
      currentRoomId: TRAINING,
    })
  })

  it('기록한 뒤에 투영한다 — 방금 기록한 방이 답에 있다', () => {
    const recordExploredRoom = vi.fn((room: RoomNode) => {
      scene.character.exploredRooms = addExploredRoom('', room.roomId)
    })
    const scene = setup({ at: TRAINING, overrides: { recordExploredRoom } })

    const event = scene.result()

    expect(recordExploredRoom).toHaveBeenCalledExactlyOnceWith(graph.get(TRAINING), ME)
    expect(event.currentRoomId).toBe(TRAINING)
    expect(event.region.rooms.map(({ roomId }) => roomId)).toEqual([TRAINING])
  })

  it('기록하지 못한 방은 지금 방으로도 알리지 않고 상가 1층을 보낸다', () => {
    const event = setup({ at: TRAINING }).result()
    expect(event.region.name).toBe('상가 1층')
    expect(event).not.toHaveProperty('currentRoomId')
    expect(event.knownRegions).toHaveLength(6)
  })

  it('배치에 없는 방에 있으면 지금 방 번호를 싣지 않고 상가 1층을 보낸다', () => {
    const placeByRoomId = new Map(worldMap.placeByRoomId)
    placeByRoomId.delete(TRAINING)
    const explored = addExploredRoom('', TRAINING)
    const overrides = { worldMap: { ...worldMap, placeByRoomId } }

    const event = setup({ at: TRAINING, explored, overrides }).result()

    expect(event.region.name).toBe('상가 1층')
    expect(event).not.toHaveProperty('currentRoomId')
  })

  it('눈이 멀면 아는 지역에 있어도 상가 1층을 보내고, 지정하면 그 지역을 지금 방 없이 보낸다', () => {
    const explored = addExploredRoom('', TRAINING)
    const { result } = setup({ at: TRAINING, explored, flags: flagsHex(PBLIND) })

    expect(result().region.name).toBe('상가 1층')
    expect(result()).not.toHaveProperty('currentRoomId')
    expect(result(regionIdOf(TRAINING)).region.id).toBe(regionIdOf(TRAINING))
    expect(result(regionIdOf(TRAINING))).not.toHaveProperty('currentRoomId')
  })

  it('투명 출구는 투명한 것을 보는 동안만 싣는다', () => {
    const square = graph.get(SQUARE)
    if (square === undefined) throw new Error('광장이 없다')
    const exits = [makeExitTo('틈', TRAINING, exitFlags(XINVIS))]
    const rooms = new Map([...graph, [SQUARE, { ...square, exits }]])
    const exitsSeen = (flags: string) =>
      setup({ rooms, flags })
        .result()
        .region.rooms.find(({ roomId }) => roomId === SQUARE)?.exits

    expect(exitsSeen('')).toEqual([])
    expect(exitsSeen(flagsHex(PDINVI))).toMatchObject([{ name: '틈' }])
    // 눈이 멀면 감지 주문이 걸려 있어도 볼 수 없다.
    expect(exitsSeen(flagsHex(PDINVI, PBLIND))).toEqual([])
  })

  it('모르는 지역과 없는 지역의 거부가 같고, 없는 지역은 번호가 커도 같다', () => {
    const { view } = setup()
    const refused = view(regionIdOf(TRAINING), 'm1')

    expect(refused).toMatchObject({ type: 'error', code: 'rule_rejected', correlationId: 'm1' })
    expect(JSON.stringify(refused)).not.toContain(String(regionIdOf(TRAINING)))
    expect(view(worldMap.regions.size, 'm1')).toEqual(refused)
    expect(view(Number.MAX_SAFE_INTEGER, 'm1')).toEqual(refused)
  })

  it('볼 지역이 하나도 없는 배치에서는 같은 문구로 거부한다', () => {
    const empty = {
      regions: new Map(),
      placeByRoomId: new Map(),
      initiallyVisibleRoomIds: new Set<number>(),
    }
    expect(setup({ overrides: { worldMap: empty } }).view()).toEqual(
      setup().view(regionIdOf(TRAINING)),
    )
  })

  it('라이브 상태가 없으면 internal로 끝나고 기록하지 않는다', () => {
    const recordExploredRoom = vi.fn()
    const { view } = setup({ overrides: { resolveRoom: () => undefined, recordExploredRoom } })
    expect(view(undefined, 'm1')).toMatchObject({ code: 'internal', correlationId: 'm1' })
    expect(recordExploredRoom).not.toHaveBeenCalled()
  })

  // 2026-12-28에 잰 값. 지역 306개의 목록까지 든다.
  it('모든 방을 아는 캐릭터의 106방 지역 답(82,850바이트)이 송신 상한 1MB보다 작다', () => {
    const largest = [...worldMap.regions.values()].reduce((a, b) =>
      b.rooms.length > a.rooms.length ? b : a,
    )
    const event = setup({ explored: exploredAll, flags: flagsHex(PDINVI) }).result(largest.id)
    const bytes = Buffer.byteLength(JSON.stringify(event))

    expect(event.region.rooms).toHaveLength(106)
    expect(event.knownRegions).toHaveLength(worldMap.regions.size)
    expect(serverEventSchema.parse(event)).toEqual(event)
    expect(bytes).toBeLessThan(MAX_BUFFERED_BYTES)
  })
})
