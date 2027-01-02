import { describe, expect, it, vi } from 'vitest'
import type { Character, MapViewCommand, ServerEvent } from 'shared'

// 굴림 결정성 — `exploredRoomsLiveWorld.integration.test.ts`와 같은 문서화된 예외(defaultCombatRng export만 교체).
vi.mock('../combat/dice.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../combat/dice.js')>()
  const { combatRngScript } = await import('./scriptedCombatRng.testutil.js')
  return { ...actual, defaultCombatRng: combatRngScript.rng }
})

import { grantBlind } from '../combat/statusEffects.js'
import { addExploredRoom, hasExploredRoom } from '../exploration/exploredRooms.js'
import { HUMAN } from '../items/flags.js'
import { makeObjectInstance } from '../items/objectFixtures.testutil.js'
import { HELD, LIGHTSOURCE } from '../items/taxonomy.js'
import { F_SET, OLIGHT } from '../world/hexFlags.js'
import { NO_FLAGS, roomFlags } from '../world/roomFixtures.testutil.js'
import { RDARKR } from '../world/roomFlags.js'
import { indexRegions, type WorldMapRegion } from '../world/worldMap.js'
import {
  only,
  player,
  useTrackedHarness,
  type HarnessOptions,
  type LiveWorldHarness,
} from './creatureTickLiveWorld.testutil.js'
import {
  createHookControl,
  DEST,
  EXIT,
  harnessOptions,
  MOVER,
  openExit,
  run,
  SOURCE,
  type MoveCase,
} from './roomHookFailure.testutil.js'

/**
 * 지역 지도(region-map-exploration 스펙 §3.4) — 실제 `createLiveWorldWiring` 조립과 라우터로 `map:view`를 보낸다.
 * 어느 지역을 고르는지와 가림의 갈래는 `handlers/mapView.test.ts`와 `projectRegionMap.test.ts`가 맡는다.
 */

const OTHER = 'char-other'
const TORCH_ID = 'torch-1'
/** 실명 만료 — 하네스 시각보다 한참 뒤. */
const FAR_FUTURE = 1_000_000_000

/** 전투장(출발 방)의 지역. 처음에는 모른다. */
const ARENA_REGION: WorldMapRegion = {
  id: 3,
  name: '전투 지역',
  initiallyVisible: false,
  rooms: [{ id: SOURCE, x: 5, y: 5 }],
  exitMarkers: [{ room: SOURCE, exit: EXIT, to: DEST, x: 5, y: 4 }],
}
/** 광장(1001)의 지역. 처음부터 보인다. */
const TOWN_REGION: WorldMapRegion = {
  id: 4,
  name: '상가 1층',
  initiallyVisible: true,
  rooms: [{ id: DEST, x: 0, y: 0 }],
  exitMarkers: [],
}
const NO_REGION = 5

const WORLD_MAP = indexRegions([ARENA_REGION, TOWN_REGION])

const torch = makeObjectInstance({
  _id: TORCH_ID,
  name: '횃불',
  keys: ['횃불'],
  owner: { type: 'character', id: MOVER },
  type: LIGHTSOURCE,
  wearflag: HELD,
  flags: F_SET(NO_FLAGS, OLIGHT),
  shotsmax: 5,
  shotscur: 5,
})

const DARK: Partial<HarnessOptions> = { arenaFlags: roomFlags(RDARKR) }

const harness = useTrackedHarness()

/** 전투장에 이동자와 구경꾼이 서 있는 하네스. */
async function enter(
  options: Partial<HarnessOptions> = {},
  scene: Pick<MoveCase, 'inventory'> = {},
): Promise<LiveWorldHarness> {
  const human = { race: HUMAN }
  const h = harness({
    ...harnessOptions(scene, createHookControl()),
    seeds: [player(MOVER, '나그네', SOURCE, human), player(OTHER, '길손', SOURCE, human)],
    worldMap: WORLD_MAP,
    ...options,
  })
  openExit(h)
  await h.enter(MOVER)
  await h.enter(OTHER)
  h.clearSent()
  return h
}

const viewMap = (
  h: LiveWorldHarness,
  fields: Omit<MapViewCommand, 'type'> = {},
): readonly ServerEvent[] => run(h.wiring, MOVER, { type: 'map:view', ...fields })

/** 지금 있는 곳을 모르는 답 — `상가 1층`이고 전투장의 흔적이 없다. */
function expectLost(events: readonly ServerEvent[]): void {
  const event = only(events, 'map:result')
  expect(event).not.toHaveProperty('currentRoomId')
  expect(event.region).toMatchObject({ id: TOWN_REGION.id, name: '상가 1층' })
  expect(event.knownRegions).toEqual([{ id: TOWN_REGION.id, name: '상가 1층' }])
  expect(JSON.stringify(event)).not.toMatch(/전투/)
}

describe('지역 지도 — 라이브 조립', () => {
  it('지금 지역의 지도가 요청한 사람에게만 가고 같은 방의 다른 사람에게는 아무것도 가지 않는다', async () => {
    const h = await enter()

    const events = viewMap(h)

    expect(events).toEqual([
      {
        type: 'map:result',
        region: {
          id: ARENA_REGION.id,
          name: '전투 지역',
          rooms: [
            {
              roomId: SOURCE,
              name: '전투장',
              longDesc: h.arena.longDesc,
              x: 5,
              y: 5,
              exits: [
                {
                  kind: 'region',
                  name: EXIT,
                  x: 5,
                  y: 4,
                  to: { id: TOWN_REGION.id, name: '상가 1층' },
                },
              ],
            },
          ],
        },
        knownRegions: [
          { id: ARENA_REGION.id, name: '전투 지역' },
          { id: TOWN_REGION.id, name: '상가 1층' },
        ],
        currentRoomId: SOURCE,
      },
    ])
    expect(h.allSent()).toEqual([])
  })

  it('어두운 방에서는 지금 방 번호가 없고 상가 1층이 온다', async () => {
    const h = await enter(DARK)
    expectLost(viewMap(h))
    expect(h.live(MOVER)).not.toHaveProperty('exploredRooms')
  })

  it('눈이 멀면 지금 방 번호가 없고 상가 1층이 온다', async () => {
    const h = await enter({
      seeds: [
        grantBlind(player(MOVER, '나그네', SOURCE), FAR_FUTURE),
        player(OTHER, '길손', SOURCE),
      ],
    })
    expectLost(viewMap(h))
    expect(h.live(MOVER)).not.toHaveProperty('exploredRooms')
  })

  it.each([
    ['어두우면', DARK, (character: Character) => character],
    ['눈이 멀면', {}, (character: Character) => grantBlind(character, FAR_FUTURE)],
  ])(
    '이미 가 본 방이라도 %s 지금 방 번호가 없고 상가 1층이 온다',
    async (_label, options, afflict) => {
      const exploredRooms = addExploredRoom('', SOURCE)
      const mover = afflict(player(MOVER, '나그네', SOURCE, { race: HUMAN, exploredRooms }))
      const h = await enter({
        ...options,
        seeds: [mover, player(OTHER, '길손', SOURCE, { race: HUMAN })],
      })

      const lost = only(viewMap(h), 'map:result')
      const chosen = only(viewMap(h, { regionId: ARENA_REGION.id }), 'map:result')

      expect(lost.region.id).toBe(TOWN_REGION.id)
      expect(lost).not.toHaveProperty('currentRoomId')
      expect(chosen.region.rooms).toMatchObject([{ roomId: SOURCE }])
      expect(chosen).not.toHaveProperty('currentRoomId')
    },
  )

  it('불을 켜고 열면 지금 방이 기록되고 지도에 나온다', async () => {
    const h = await enter(DARK, { inventory: [torch] })
    expectLost(viewMap(h))
    run(h.wiring, MOVER, { type: 'item:hold', objectId: TORCH_ID })

    const event = only(viewMap(h), 'map:result')

    expect(event.currentRoomId).toBe(SOURCE)
    expect(event.region.rooms).toMatchObject([{ roomId: SOURCE, name: '전투장' }])
    expect(hasExploredRoom(h.live(MOVER).exploredRooms ?? '', SOURCE)).toBe(true)
    expect(hasExploredRoom(h.lastSaved(MOVER)?.exploredRooms ?? '', SOURCE)).toBe(true)
  })

  it('모르는 지역과 없는 지역에 대한 답이 요청 번호를 빼고 같다', async () => {
    const h = await enter(DARK)

    const [unknown, ...restOfUnknown] = viewMap(h, { regionId: ARENA_REGION.id, id: 'a' })
    const [missing, ...restOfMissing] = viewMap(h, { regionId: NO_REGION, id: 'b' })

    expect(unknown).toMatchObject({ type: 'error', code: 'rule_rejected', correlationId: 'a' })
    expect(missing).toMatchObject({ correlationId: 'b' })
    expect({ ...unknown, correlationId: '' }).toEqual({ ...missing, correlationId: '' })
    expect([restOfUnknown, restOfMissing]).toEqual([[], []])
    expect(h.allSent()).toEqual([])
    expect(h.logger.warn).not.toHaveBeenCalled()
    expect(h.logger.error).not.toHaveBeenCalled()
  })

  it('배치 없는 조립에서는 unknown_type이다', async () => {
    const h = await enter({ worldMap: undefined })
    expect(viewMap(h)).toMatchObject([{ type: 'error', code: 'unknown_type' }])
  })
})
