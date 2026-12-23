import { describe, it, expect, vi } from 'vitest'
import { StatIndex, bonusOf, type ClientCommand, type ExitEdge, type ServerEvent } from 'shared'

// 굴림 결정성 — `fleeLiveWorld.integration.test.ts`와 같은 문서화된 예외(defaultCombatRng export만 교체).
// 은신 굴림 seam(stealthRng)은 wiring이 `createStealthRng(defaultCombatRng)`로 만들므로 같은 큐에서 나간다.
vi.mock('../combat/dice.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../combat/dice.js')>()
  const { combatRngScript } = await import('./scriptedCombatRng.testutil.js')
  return { ...actual, defaultCombatRng: combatRngScript.rng }
})

import { combatRngScript } from './scriptedCombatRng.testutil.js'
import {
  ARENA,
  REVIVE,
  START_TICK,
  player,
  useTrackedHarness,
  type LiveWorldHarness,
} from './creatureTickLiveWorld.testutil.js'
import { THIEF } from '../combat/constants.js'
import { F_ISSET, PHIDDN } from '../world/hexFlags.js'
import { hideSucceeds, moveStealthOutcome, hideWaitInterval } from '../world/stealth.js'
import { buildSpawnTemplateIndex, type SpawnTemplate } from '../world/spawn.js'
import type { SpawnRng } from '../world/randomSpawn.js'
import { createConnectionContext, type ConnectionContext } from './connection.js'
import { createSessionRegistry } from './sessionRegistry.js'
import { createCommandRegistry, dispatch } from './router.js'
import { buildGameCommandDeps } from './commandRegistryDeps.js'
import { assembleRoomChannelPort } from './liveWorldWiring.js'
import { createPermissivePermissionAdapter } from './permissivePermissionAdapter.js'

/**
 * 은신 라이브 월드 통합 테스트(#247 Story 12) — 프로덕션 조립(`createLiveWorldWiring`)의 deps를 plugin과 같은
 * `buildGameCommandDeps`로 라우터 레지스트리에 연결하고, 채팅은 plugin과 같은 `assembleRoomChannelPort`로
 * 방 채널을 조립해 "숨어 → 관찰자 목록 제외 → 말하기 해제 → 이동 은신 유지"의 전송 순서와 대상을 관통한다.
 * 핸들러 deps를 손으로 조립하지 않는다.
 *
 * 전송 관측: presence·hideObserved·world:room 갱신은 wiring transport(`h.send`)로, chat:said는 방 채널 포트의
 * safeSend로 나간다. 두 경로를 같은 spy(`h.send`)로 모아 수신자별 전송 순서를 그대로 본다.
 *
 * 굴림 예산: 숨어 `mrand(1,100)` 1회, 은신 상태 이동(자격 클래스) `mrand(1,100)` 1회, 그 밖 0회.
 * 숨는 사람 A는 THIEF(은신 이동 자격)다. 성공 굴림 1·유지 실패 굴림 100의 전제는 첫 `it`이 프로덕션 식으로 단언한다.
 */

const A = 'char-a'
const B = 'char-b'
const C = 'char-c'
const A_NAME = '숨는이'
const B_NAME = '구경꾼'
const C_NAME = '마중꾼'
const EXIT_NAME = '북'
/** 숨어·이동 유지 성공 굴림 — `mrand(1,100)` 최솟값. */
const STEALTH_PASS = 1
/** 이동 유지 실패 굴림 — `mrand(1,100)` 최댓값(이동 유지 상한 85 초과). */
const STEALTH_FAIL = 100
/** random 배회 후보 몬스터 번호 — 방 표시 갱신(roomChanged) 유도용. */
const WANDERER_NO = 13

const harness = useTrackedHarness()

/** ARENA → REVIVE 출구 '북'(flags 전부 0 — 닫힘·숨김·경비 없음). */
const NORTH_TO_REVIVE: ExitEdge = {
  name: EXIT_NAME,
  targetRoomId: REVIVE,
  flags: [0, 0, 0, 0],
  key: 0,
  ltime: 0,
  interval: 60,
}

/** traffic 게이트 통과·첫 후보 슬롯·그룹 크기 1 — 방 몬스터 목록을 바꿔 roomChanged 갱신을 유도한다. */
const passingSpawnRng: SpawnRng = { roll100: () => 1, pickIndex: () => 0, groupSize: () => 1 }

function wandererTemplate(): SpawnTemplate & { id: number } {
  return {
    id: WANDERER_NO,
    name: '떠돌이 늑대',
    level: 2,
    hpmax: 10,
    mpmax: 0,
    dexterity: 14,
    gold: 0,
    special: 0,
    armor: 0,
    thaco: 0,
    ndice: 0,
    sdice: 0,
    pdice: 0,
    spells: '0'.repeat(32),
    class: 0,
    intelligence: 0,
    piety: 0,
    flags: '0000000000000000',
    numwander: 1,
  }
}

/** THIEF 숨는 사람 — 공유 픽스처(level 7, dex 18)에 클래스만 바꾼다. */
function thief(): ReturnType<typeof player> {
  return player(A, A_NAME, ARENA, { class: THIEF })
}

interface StealthWorld {
  readonly h: LiveWorldHarness
  run(characterId: string, command: ClientCommand): readonly ServerEvent[]
}

/**
 * plugin과 같은 조립으로 레지스트리를 만든다 — 명령 deps는 `buildGameCommandDeps(wiring, liveWorldBinding)`,
 * 채널 포트는 `assembleRoomChannelPort`(세션 색인 + 가짜 소켓). 가짜 소켓은 characterId 문자열이고 safeSend는
 * 하네스 전송 spy로 넘겨 chat:said가 presence와 같은 순서 기록에 남게 한다.
 */
async function buildWorld(
  options: Parameters<typeof harness>[0],
  ids: readonly string[],
): Promise<StealthWorld> {
  const h = harness(options)
  const sessionRegistry = createSessionRegistry()
  const socketByCtx = new Map<ConnectionContext, string>()
  for (const id of ids) {
    await h.enter(id)
    const ctx = createConnectionContext()
    sessionRegistry.register(id, `acct-${id}`, ctx, () => {})
    socketByCtx.set(ctx, id)
  }
  const channelPort = assembleRoomChannelPort<string>({
    resolveRoom: h.wiring.resolveRoom,
    resolveRoomById: h.wiring.resolveRoomById,
    registry: sessionRegistry,
    resolveSocket: (connection) => socketByCtx.get(connection),
    safeSend: (socket, event) => {
      h.send(socket, event)
      return true
    },
    resolveActorFlags: h.wiring.getDeps.resolveActorFlags,
    logger: { error: vi.fn() },
  })
  const registry = createCommandRegistry(
    channelPort,
    buildGameCommandDeps(h.wiring, h.wiring.liveWorldBinding),
  )
  h.clearSent()
  return {
    h,
    run(characterId, command) {
      const result = dispatch(
        registry,
        command,
        { accountId: `acct-${characterId}`, characterId },
        createPermissivePermissionAdapter(),
      )
      expect(result.outcome).toBe('handled')
      return result.events
    },
  }
}

/** 숨어 1회를 성공 굴림으로 실행하고 반환·굴림 소비를 단언한다. */
function hideSuccessfully(world: StealthWorld): void {
  combatRngScript.load([STEALTH_PASS])
  expect(world.run(A, { type: 'world:hide' })).toEqual([{ type: 'world:hid', succeeded: true }])
  expect(combatRngScript.remaining()).toBe(0)
}

type PresenceEvent = Extract<ServerEvent, { type: 'world:presence' }>
type RoomEvent = Extract<ServerEvent, { type: 'world:room' }>

function presenceFor(h: LiveWorldHarness, characterId: string): PresenceEvent[] {
  return h.eventsFor(characterId).filter((e): e is PresenceEvent => e.type === 'world:presence')
}

function roomEventsFor(h: LiveWorldHarness, characterId: string): RoomEvent[] {
  return h.eventsFor(characterId).filter((e): e is RoomEvent => e.type === 'world:room')
}

function occupantIds(view: RoomEvent): string[] {
  return view.occupants.map((o) => o.characterId)
}

describe('은신 라이브 월드 — 프로덕션 조립 경로', () => {
  it('결정성 전제: 시드 THIEF의 숨어는 굴림 1에 성공하고, 이동 유지는 굴림 1에 지키고 100에 잃는다', () => {
    const seed = thief()
    const input = {
      class: seed.class,
      level: seed.level,
      dexBonus: bonusOf(seed.stats[StatIndex.dexterity]),
      blind: false,
    }
    expect(hideSucceeds(input, STEALTH_PASS)).toBe(true)
    expect(moveStealthOutcome({ ...input, hidden: true }, STEALTH_PASS)).toBe('kept')
    expect(moveStealthOutcome({ ...input, hidden: true }, STEALTH_FAIL)).toBe('lost-roll')
  })

  it('A: 숨으면 본인은 world:hid, 관찰자는 hideObserved → concealed 순으로 받고, 이후 방 갱신에서 관찰자 목록에만 A가 빠진다', async () => {
    const world = await buildWorld(
      {
        arenaTraffic: 50,
        arenaRandom: [WANDERER_NO, 0, 0, 0, 0, 0, 0, 0, 0, 0],
        spawnRng: passingSpawnRng,
        templates: buildSpawnTemplateIndex([wandererTemplate()]),
        seeds: [thief(), player(B, B_NAME, ARENA)],
      },
      [A, B],
    )
    const { h } = world

    hideSuccessfully(world)

    // 관찰자 B — 숨기 통지(D3) 뒤 목록 제거 전이.
    expect(h.eventsFor(B)).toEqual([
      {
        type: 'world:hideObserved',
        actor: { characterId: A, name: A_NAME },
        succeeded: true,
      },
      {
        type: 'world:presence',
        roomId: ARENA,
        subject: { kind: 'player', characterId: A, name: A_NAME },
        change: { change: 'concealed', announce: false },
      },
    ])
    // 본인 A는 자기 은신 전이를 방송으로 받지 않는다(반환 world:hid만).
    expect(h.eventsFor(A)).toEqual([])
    expect(h.live(A).hidden).toEqual({ until: START_TICK + 300 })

    // roomChanged 갱신 유도 — random 배회 스폰이 ARENA 몬스터 목록을 바꾼다.
    h.clearSent()
    h.runRandomSpawn()

    expect(roomEventsFor(h, B)).toHaveLength(1)
    expect(roomEventsFor(h, A)).toHaveLength(1)
    const [viewB] = roomEventsFor(h, B)
    const [viewA] = roomEventsFor(h, A)
    if (viewB === undefined || viewA === undefined) throw new Error('방 갱신 world:room 없음')
    expect(viewB.refresh).toBe(true)
    expect(occupantIds(viewB)).toEqual([B])
    expect(occupantIds(viewA)).toEqual(expect.arrayContaining([A, B]))
    expect(h.logger.error).not.toHaveBeenCalled()
  })

  it('B: 숨은 A가 말하면 관찰자는 revealed 뒤 chat:said를 받고 A의 라이브 문서 은신이 풀린다', async () => {
    const world = await buildWorld({ seeds: [thief(), player(B, B_NAME, ARENA)] }, [A, B])
    const { h } = world
    hideSuccessfully(world)
    h.clearSent()

    combatRngScript.load([])
    world.run(A, { type: 'chat:message', channel: 'say', text: '안녕' })
    expect(combatRngScript.consumed()).toEqual([])

    expect(h.eventsFor(B)).toEqual([
      {
        type: 'world:presence',
        roomId: ARENA,
        subject: { kind: 'player', characterId: A, name: A_NAME },
        change: { change: 'revealed', announce: false },
      },
      {
        type: 'chat:said',
        channel: 'say',
        speakerCharacterId: A,
        speakerName: A_NAME,
        text: '안녕',
      },
    ])
    expect(h.live(A).hidden).toBeNull()
    expect(h.lastSaved(A)?.hidden).toBeNull()
  })

  it('C-1: 숨은 THIEF가 유지 굴림에 성공하면 도착 방 관찰자는 moved-in을 받지 않는다', async () => {
    const world = await buildWorld(
      { seeds: [thief(), player(B, B_NAME, ARENA), player(C, C_NAME, REVIVE)] },
      [A, B, C],
    )
    const { h } = world
    h.arena.exits.push(NORTH_TO_REVIVE)
    hideSuccessfully(world)
    h.clearSent()

    combatRngScript.load([STEALTH_PASS])
    const events = world.run(A, { type: 'world:move', direction: EXIT_NAME })
    expect(combatRngScript.consumed()).toEqual([[1, 100, STEALTH_PASS]])
    expect(combatRngScript.remaining()).toBe(0)

    expect(events.map((e) => e.type)).toEqual(['world:room'])
    expect(h.revive.occupants.has(A)).toBe(true)
    expect(presenceFor(h, C)).toEqual([])
    expect(h.live(A).hidden).toEqual({ until: START_TICK + 300 })
  })

  it('C-2: 유지 굴림에 실패하면 본인 반환에서 stealthFailed가 world:room보다 앞이고 도착 방 관찰자는 moved-in을 받는다', async () => {
    const world = await buildWorld(
      { seeds: [thief(), player(B, B_NAME, ARENA), player(C, C_NAME, REVIVE)] },
      [A, B, C],
    )
    const { h } = world
    h.arena.exits.push(NORTH_TO_REVIVE)
    hideSuccessfully(world)
    h.clearSent()

    combatRngScript.load([STEALTH_FAIL])
    const events = world.run(A, { type: 'world:move', direction: EXIT_NAME })
    expect(combatRngScript.consumed()).toEqual([[1, 100, STEALTH_FAIL]])
    expect(combatRngScript.remaining()).toBe(0)

    expect(events.map((e) => e.type)).toEqual(['world:stealthFailed', 'world:room'])
    expect(events[1]).toMatchObject({ type: 'world:room', roomId: REVIVE })
    expect(h.live(A).hidden).toBeNull()

    // 도착 방 C — moved-in 1건.
    const arrivals = presenceFor(h, C)
    expect(arrivals).toHaveLength(1)
    expect(arrivals[0]).toMatchObject({
      roomId: REVIVE,
      subject: { kind: 'player', characterId: A, name: A_NAME },
      change: { change: 'moved-in' },
    })
    // 출발 방 B — 해제(revealed)가 퇴장(moved-out)보다 앞(출발 방 점유 중 해제).
    expect(presenceFor(h, B).map((e) => e.change.change)).toEqual(['revealed', 'moved-out'])
  })

  it('D: 대기 중 재시도는 굴림 없이 rule_rejected "N초동안 기다리세요."로 거부된다', async () => {
    const world = await buildWorld({ seeds: [thief(), player(B, B_NAME, ARENA)] }, [A, B])
    const { h } = world
    hideSuccessfully(world)
    const elapsed = 2
    h.setNow(START_TICK + elapsed)
    h.clearSent()

    combatRngScript.load([])
    const events = world.run(A, { type: 'world:hide', id: 'retry-1' })

    const wait = hideWaitInterval(THIEF) - elapsed
    expect(wait).toBe(3)
    expect(events).toEqual([
      {
        type: 'error',
        code: 'rule_rejected',
        message: '3초동안 기다리세요.',
        correlationId: 'retry-1',
      },
    ])
    expect(combatRngScript.consumed()).toEqual([])
    expect(h.eventsFor(B)).toEqual([])
    expect(h.live(A).hidden).toEqual({ until: START_TICK + 300 })
  })
  it('E: 숨은 채(영속 hidden 활성) 재접속하면 같은 방 관찰자는 entered를 받지 않는다', async () => {
    const hiddenSeed = { ...thief(), hidden: { until: START_TICK + 300 } }
    const world = await buildWorld({ seeds: [hiddenSeed, player(B, B_NAME, ARENA)] }, [B])
    const { h } = world

    await h.enter(A)

    expect(h.arena.occupants.has(A)).toBe(true)
    expect(presenceFor(h, B)).toEqual([])
    expect(F_ISSET(h.wiring.liveWorldBinding.resolveActorFlags(A), PHIDDN)).toBe(true)
    const viewB = F_ISSET(h.wiring.liveWorldBinding.resolveActorFlags(B), PHIDDN)
    expect(viewB).toBe(false)
    expect(h.logger.error).not.toHaveBeenCalled()
  })

  it('F: 숨은 A의 세션이 끝나면 관찰자는 exited를 받지 않는다(원본 uninit_ply 무통지)', async () => {
    const world = await buildWorld({ seeds: [thief(), player(B, B_NAME, ARENA)] }, [A, B])
    const { h } = world
    hideSuccessfully(world)
    h.clearSent()

    h.wiring.lifecyclePort.onSessionEnd({
      accountId: `acct-${A}`,
      characterId: A,
      reason: 'graceExpired',
    })

    expect(h.arena.occupants.has(A)).toBe(false)
    expect(presenceFor(h, B)).toEqual([])
    expect(h.logger.error).not.toHaveBeenCalled()
  })

  it('F 대조: 숨지 않은 A의 세션이 끝나면 관찰자는 exited를 받는다', async () => {
    const world = await buildWorld({ seeds: [thief(), player(B, B_NAME, ARENA)] }, [A, B])
    const { h } = world

    h.wiring.lifecyclePort.onSessionEnd({
      accountId: `acct-${A}`,
      characterId: A,
      reason: 'graceExpired',
    })

    expect(presenceFor(h, B).map((e) => e.change)).toEqual([{ change: 'exited', announce: false }])
  })

  it('G: 은신이 만료된 뒤 해제 지점 명령(말하기)을 하면 관찰자는 revealed로 A를 목록에 되돌린 뒤 chat:said를 받는다', async () => {
    const world = await buildWorld({ seeds: [thief(), player(B, B_NAME, ARENA)] }, [A, B])
    const { h } = world
    hideSuccessfully(world)
    h.setNow(START_TICK + 301)
    h.clearSent()

    combatRngScript.load([])
    world.run(A, { type: 'chat:message', channel: 'say', text: '안녕' })

    expect(h.eventsFor(B).map((e) => e.type)).toEqual(['world:presence', 'chat:said'])
    expect(presenceFor(h, B)[0]).toMatchObject({
      subject: { characterId: A, name: A_NAME },
      change: { change: 'revealed', announce: false },
    })
    expect(h.live(A).hidden).toBeNull()
    expect(h.lastSaved(A)?.hidden).toBeNull()
  })
})
