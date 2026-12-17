import { describe, it, expect, vi } from 'vitest'
import {
  serverEventSchema,
  type ClientCommand,
  type ExitEdge,
  type ObjectInstance,
  type ServerEvent,
} from 'shared'

// 굴림 결정성 — `fleeLiveWorld.integration.test.ts`와 같은 문서화된 예외(defaultCombatRng export만 교체).
// 따기 시나리오만 굴림을 적재하고, 그 밖의 시나리오는 굴림이 없다(소비되면 스크립트가 throw한다).
vi.mock('../combat/dice.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../combat/dice.js')>()
  const { combatRngScript } = await import('./scriptedCombatRng.testutil.js')
  return { ...actual, defaultCombatRng: combatRngScript.rng }
})

import { combatRngScript } from './scriptedCombatRng.testutil.js'
import { THIEF } from '../combat/constants.js'
import { makeObjectInstance } from '../items/objectFixtures.testutil.js'
import { hasFlag, KEY, XCLOSD, XCLOSS, XLOCKD, XLOCKS } from '../world/door.js'
import { DEFAULT_EXIT_INTERVAL_SEC } from '../world/worldGraph.js'
import { exitFlags } from '../world/roomFixtures.testutil.js'
import {
  ARENA,
  REVIVE,
  START_TICK,
  player,
  useTrackedHarness,
  type LiveWorldHarness,
} from './creatureTickLiveWorld.testutil.js'
import { buildGameCommandDeps } from './commandRegistryDeps.js'
import type { ChannelPort } from './channelPort.js'
import { createCommandRegistry, dispatch } from './router.js'
import { createPermissivePermissionAdapter } from './permissivePermissionAdapter.js'

/**
 * 문 명령 라이브 월드 통합 테스트(#272 G5·OQ2·D9) — 프로덕션 조립(`createLiveWorldWiring` + 실제 `createWorldRuntime`
 * 입장 훅)의 deps를 plugin과 같은 `buildGameCommandDeps`로 라우터에 연결해 "열어 → 지나감 → 다른 플레이어 입장 →
 * 재닫힘"을 관통한다. 문 명령의 `ltime`(핸들러 `now`)과 입장 훅의 재닫힘 판정(`checkRoomExits`)이 하네스의 단일
 * 시계를 함께 읽는다(boot의 `worldClock.currentTick()` 단일 출처 관례).
 *
 * 합성 그래프: X(ARENA) —'문'→ Y(REVIVE). X의 '문'은 닫을 수 있고 닫혀 있다(XCLOSS|XCLOSD, interval 0). Y에는 X로
 * 돌아가는 반대편 '문'(같은 플래그)과 열린 '길'이 있다 — 반대편 문은 연동하지 않으므로(D9) Y→X 입장은 '길'로 한다.
 */

const A = 'char-a'
const B = 'char-b'
const DOOR = '문'
const ROAD = '길'
/** A가 문을 여는 시각. */
const OPEN_AT = START_TICK + 10

const harness = useTrackedHarness()
const channelPort: ChannelPort = { deliver: () => {} }

function closableDoor(targetRoomId: number): ExitEdge {
  return {
    name: DOOR,
    targetRoomId,
    flags: exitFlags(XCLOSS, XCLOSD),
    key: 0,
    ltime: 0,
    interval: DEFAULT_EXIT_INTERVAL_SEC,
  }
}

interface DoorWorld {
  readonly h: LiveWorldHarness
  /** X의 '문'(라이브 출구 참조). */
  readonly xDoor: ExitEdge
  /** Y의 반대편 '문'(라이브 출구 참조). */
  readonly yDoor: ExitEdge
  run(characterId: string, command: ClientCommand): readonly ServerEvent[]
}

interface WorldOptions {
  /** X의 '문'(기본: 닫을 수 있고 닫힌 문). */
  readonly xDoor?: ExitEdge
  /** A의 진입 소지품. */
  readonly inventory?: readonly ObjectInstance[]
  /** A의 캐릭터 덮어쓰기(예: 도둑 클래스). */
  readonly actor?: Parameters<typeof player>[3]
}

async function buildWorld(options: WorldOptions = {}): Promise<DoorWorld> {
  const h = harness({
    seeds: [player(A, '문지기', ARENA, options.actor), player(B, '나그네', REVIVE)],
    inventories: { [A]: options.inventory ?? [] },
  })
  const xDoor = options.xDoor ?? closableDoor(REVIVE)
  const yDoor = closableDoor(ARENA)
  h.arena.exits.push(xDoor)
  h.revive.exits.push(yDoor, {
    name: ROAD,
    targetRoomId: ARENA,
    flags: exitFlags(),
    key: 0,
    ltime: 0,
    interval: DEFAULT_EXIT_INTERVAL_SEC,
  })
  await h.enter(A)
  await h.enter(B)
  const registry = createCommandRegistry(
    channelPort,
    buildGameCommandDeps(h.wiring, h.wiring.liveWorldBinding),
  )
  h.clearSent()
  return {
    h,
    xDoor,
    yDoor,
    run(characterId, command) {
      const result = dispatch(
        registry,
        command,
        { accountId: `acct-${characterId}`, characterId },
        createPermissivePermissionAdapter(),
      )
      expect(result.outcome).toBe('handled')
      for (const event of result.events) {
        expect(serverEventSchema.safeParse(event).success, JSON.stringify(event)).toBe(true)
      }
      return result.events
    },
  }
}

const openDoor: ClientCommand = { type: 'world:door', action: 'open', exit: DOOR }
const move = (direction: string): ClientCommand => ({ type: 'world:move', direction })

/** A가 OPEN_AT에 X의 문을 열고 지나가 Y에 선다. */
function openAndPass(world: DoorWorld): void {
  world.h.setNow(OPEN_AT)
  expect(world.run(A, openDoor)).toEqual([
    { type: 'world:doorResult', action: 'open', exit: DOOR, succeeded: true },
  ])
  expect(world.xDoor.ltime).toBe(OPEN_AT)
  expect(hasFlag(world.xDoor.flags, XCLOSD)).toBe(false)
  expect(world.run(A, move(DOOR)).map((e) => e.type)).not.toContain('error')
  expect(world.h.live(A).currentRoom).toBe(REVIVE)
}

describe('문 명령 라이브 월드 — 재닫힘(입장 훅)', () => {
  it('연 문으로 지나간 뒤 다른 플레이어가 들어오면 문이 다시 닫힌다', async () => {
    const world = await buildWorld()
    openAndPass(world)

    world.h.setNow(OPEN_AT + 1)
    expect(world.run(B, move(ROAD)).map((e) => e.type)).not.toContain('error')
    expect(world.h.live(B).currentRoom).toBe(ARENA)

    expect(hasFlag(world.xDoor.flags, XCLOSD)).toBe(true)
    expect(world.run(B, move(DOOR))).toEqual([
      expect.objectContaining({
        type: 'error',
        code: 'rule_rejected',
        message: '문이 닫혀 있습니다',
      }),
    ])
    expect(world.h.live(B).currentRoom).toBe(ARENA)
  })

  it('같은 초에 들어오면 문이 열린 채다', async () => {
    const world = await buildWorld()
    openAndPass(world)

    expect(world.run(B, move(ROAD)).map((e) => e.type)).not.toContain('error')
    expect(world.h.live(B).currentRoom).toBe(ARENA)

    expect(hasFlag(world.xDoor.flags, XCLOSD)).toBe(false)
    expect(world.run(B, move(DOOR)).map((e) => e.type)).not.toContain('error')
    expect(world.h.live(B).currentRoom).toBe(REVIVE)
  })

  it('반대편 방 출구는 바뀌지 않는다', async () => {
    const world = await buildWorld()
    const before = { flags: [...world.yDoor.flags], ltime: world.yDoor.ltime }

    openAndPass(world)
    world.h.setNow(OPEN_AT + 1)
    world.run(B, move(ROAD))

    expect(world.yDoor.flags).toEqual(before.flags)
    expect(world.yDoor.ltime).toBe(before.ltime)
    expect(world.run(A, move(DOOR))).toEqual([
      expect.objectContaining({
        type: 'error',
        code: 'rule_rejected',
        message: '문이 닫혀 있습니다',
      }),
    ])
  })

  it('관찰자는 같은 조립 경로로 world:doorObserved를 받는다', async () => {
    const world = await buildWorld()
    world.h.setNow(OPEN_AT)
    world.run(B, move(ROAD))
    world.h.clearSent()

    world.run(A, openDoor)

    expect(world.h.eventsFor(B).filter((e) => e.type === 'world:doorObserved')).toEqual([
      {
        type: 'world:doorObserved',
        action: 'open',
        actor: { characterId: A, name: '문지기' },
        exit: DOOR,
      },
    ])
    expect(world.h.eventsFor(A).filter((e) => e.type === 'world:doorObserved')).toEqual([])
  })
})

const KEY_NO = 7
const KEY_NAME = '용의 열쇠'

/** 잠글 수 있고 잠긴 문(XCLOSS|XLOCKS|XCLOSD|XLOCKD, interval 0). */
function lockedDoor(targetRoomId: number): ExitEdge {
  return {
    ...closableDoor(targetRoomId),
    flags: exitFlags(XCLOSS, XLOCKS, XCLOSD, XLOCKD),
    key: KEY_NO,
  }
}

const dragonKey: ObjectInstance = makeObjectInstance({
  _id: 'obj-key',
  name: KEY_NAME,
  type: KEY,
  ndice: KEY_NO,
  shotsmax: 3,
  shotscur: 3,
})

const unlockDoor: ClientCommand = {
  type: 'world:door',
  action: 'unlock',
  exit: DOOR,
  key: KEY_NAME,
}
const pickDoor: ClientCommand = { type: 'world:door', action: 'pick', exit: DOOR }

describe('문 명령 라이브 월드 — 잠긴 문 재잠금(입장 훅)', () => {
  it('풀고 열어 지나간 뒤 다른 플레이어가 들어오면 잠김과 닫힘이 함께 돌아온다', async () => {
    const world = await buildWorld({ xDoor: lockedDoor(REVIVE), inventory: [dragonKey] })
    world.h.setNow(OPEN_AT)
    expect(world.run(A, unlockDoor)[0]).toEqual({
      type: 'world:doorResult',
      action: 'unlock',
      exit: DOOR,
      succeeded: true,
    })
    expect(world.run(A, openDoor)[0]).toMatchObject({ type: 'world:doorResult', action: 'open' })
    expect(world.run(A, move(DOOR)).map((e) => e.type)).not.toContain('error')
    expect(world.h.live(A).currentRoom).toBe(REVIVE)

    world.h.setNow(OPEN_AT + 1)
    expect(world.run(B, move(ROAD)).map((e) => e.type)).not.toContain('error')

    // XLOCKS 분기가 XLOCKD·XCLOSD를 둘 다 재설정한다(room.c:480-483).
    expect(hasFlag(world.xDoor.flags, XLOCKD)).toBe(true)
    expect(hasFlag(world.xDoor.flags, XCLOSD)).toBe(true)
  })

  it('풀기는 ltime을 갱신하므로 같은 초에 들어와도 잠기지 않는다', async () => {
    const world = await buildWorld({ xDoor: lockedDoor(REVIVE), inventory: [dragonKey] })
    world.h.setNow(OPEN_AT)
    world.run(A, unlockDoor)

    expect(world.run(B, move(ROAD)).map((e) => e.type)).not.toContain('error')

    expect(world.xDoor.ltime).toBe(OPEN_AT)
    expect(hasFlag(world.xDoor.flags, XLOCKD)).toBe(false)
  })

  it('따기는 ltime을 바꾸지 않으므로 같은 초에 들어와도 곧바로 다시 잠긴다', async () => {
    const world = await buildWorld({ xDoor: lockedDoor(REVIVE), actor: { class: THIEF } })
    world.h.setNow(OPEN_AT)
    combatRngScript.load([1])
    expect(world.run(A, pickDoor)).toEqual([
      { type: 'world:doorResult', action: 'pick', exit: DOOR, succeeded: true },
    ])
    expect(combatRngScript.remaining()).toBe(0)
    expect(hasFlag(world.xDoor.flags, XLOCKD)).toBe(false)
    expect(world.xDoor.ltime).toBe(0)

    expect(world.run(B, move(ROAD)).map((e) => e.type)).not.toContain('error')

    expect(hasFlag(world.xDoor.flags, XLOCKD)).toBe(true)
    expect(hasFlag(world.xDoor.flags, XCLOSD)).toBe(true)
  })
})
