import { describe, it, expect, vi } from 'vitest'
import type { ExitEdge, PermMonSlot, RoomNode } from 'shared'
import { hasFlag, openexit, setFlag, XCLOSD, XCLOSS } from './door.js'
import { DEFAULT_EXIT_INTERVAL_SEC } from './worldGraph.js'
import { createWorldRuntime } from './worldRuntime.js'
import { buildSpawnTemplateIndex, type SpawnTemplate } from './spawn.js'
import type { InvasionEvent } from './invasion.js'
import { WorldClock } from './worldClock.js'
import { FakeClock } from '../util/clock.testutil.js'
import { F_ISSET, MPERMT, MSCAVE } from './hexFlags.js'
import { alwaysFireRng } from './autonomic.js'
import type { OnCreatureWandered } from './wanderNoticeBinding.js'
import { flagsHex, makeCreature, makeItem } from './roomFixtures.testutil.js'
import {
  tryMove,
  noopOnRoomEntered,
  noopOnRoomLeft,
  noopApplyFall,
  noopReleaseStealth,
  type TryMoveDeps,
} from './tryMove.js'
import type { MoveActor } from './moveTypes.js'

// ── 픽스처 ────────────────────────────────────────────────────────────────────

function makeRoom(over: Partial<RoomNode> = {}): RoomNode {
  return {
    roomId: 50,
    name: '방',
    shortDesc: '',
    longDesc: '',
    exits: [],
    items: [],
    flags: [0, 0, 0, 0, 0, 0, 0, 0],
    occupants: new Set<string>(),
    creatures: [],
    permMon: [],
    random: [],
    traffic: 0,
    ...over,
  }
}

function template(
  over: Partial<SpawnTemplate & { id: number }> = {},
): SpawnTemplate & { id: number } {
  return {
    id: 123,
    name: '고정몹',
    level: 4,
    hpmax: 20,
    mpmax: 0,
    dexterity: 14,
    gold: 100,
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
    ...over,
  }
}

function permSlot(over: Partial<PermMonSlot> = {}): PermMonSlot {
  return { interval: 100, ltime: 0, misc: 123, ...over }
}

function graphOf(...rooms: RoomNode[]): Map<number, RoomNode> {
  const g = new Map<number, RoomNode>()
  for (const r of rooms) g.set(r.roomId, r)
  return g
}

const templates = () => buildSpawnTemplateIndex([template()])
const noEvents: InvasionEvent[] = []
// 결정적 invasion rng(항상 min). 주입 시 invasion 슬롯이 boot register 대상에 포함된다(게이트 통과).
const minInvasionRng = (min: number): number => min

// ── 슬롯 빌드 (T6.1) ──────────────────────────────────────────────────────────

describe('createWorldRuntime — 슬롯 빌드', () => {
  it('creatureTick·randomSpawn·이벤트당 invasion 슬롯을 빌드한다', () => {
    const events: InvasionEvent[] = [
      {
        id: 'e1',
        periodSec: 4000,
        roomRange: { min: 8000, max: 8300 },
        mobRange: { min: 732, max: 755 },
        count: 3,
        broadcast: '침공1',
      },
      {
        id: 'e2',
        periodSec: 5000,
        roomRange: { min: 3601, max: 3630 },
        mobRange: { min: 265, max: 299 },
        count: 2,
        broadcast: '침공2',
      },
    ]
    const runtime = createWorldRuntime(graphOf(makeRoom()), {
      now: () => 0,
      templates: templates(),
      events,
      invasionRng: minInvasionRng, // 실 rng 주입 시에만 invasion 슬롯이 register 대상에 포함된다
    })
    expect(runtime.slots.map((s) => s.name)).toEqual([
      'creatureTick',
      'randomSpawn',
      'invasion:e1',
      'invasion:e2',
    ])
    expect(runtime.slots.map((s) => s.intervalSec)).toEqual([1, 20, 4000, 5000])
  })

  it('invasionRng 미주입(E4-2 기본)이면 invasion 슬롯을 register 대상에서 제외한다', () => {
    const events: InvasionEvent[] = [
      {
        id: 'e1',
        periodSec: 4000,
        roomRange: { min: 8000, max: 8300 },
        mobRange: { min: 732, max: 755 },
        count: 3,
        broadcast: '침공1',
      },
    ]
    const runtime = createWorldRuntime(graphOf(makeRoom()), {
      now: () => 0,
      templates: templates(),
      events,
      // invasionRng 미주입 — 결정적 stub 고정 방 누적 방지(adversarial 결정): boot inert.
    })
    expect(runtime.slots.map((s) => s.name)).toEqual(['creatureTick', 'randomSpawn'])
    expect(runtime.slots.some((s) => s.name.startsWith('invasion:'))).toBe(false)
  })

  it('templates·events 미주입 시 data/world에서 로드하고, invasionRng 주입 시 invasion 슬롯이 붙는다', () => {
    // 실 creatures.json·events.json을 로드하는 fallback 경로. invasionRng 주입 시 이벤트 수만큼 invasion.
    const runtime = createWorldRuntime(graphOf(makeRoom()), {
      now: () => 0,
      invasionRng: minInvasionRng,
    })
    const names = runtime.slots.map((s) => s.name)
    expect(names[0]).toBe('creatureTick')
    expect(names[1]).toBe('randomSpawn')
    expect(names.filter((n) => n.startsWith('invasion:')).length).toBe(runtime.slots.length - 2)
    expect(runtime.slots.length).toBeGreaterThan(2)
  })

  it('빌드한 슬롯을 WorldClock에 register하고 실행해도 throw하지 않는다', () => {
    const runtime = createWorldRuntime(graphOf(makeRoom({ occupants: new Set(['p1']) })), {
      now: () => 0,
      templates: templates(),
      events: noEvents,
    })
    const fake = new FakeClock()
    const clock = new WorldClock({ clock: fake })
    for (const slot of runtime.slots) clock.register(slot)
    clock.start()
    expect(() => fake.tick(25)).not.toThrow()
  })

  it('invasion 슬롯 실행 시 resolveRoom으로 그래프 방을 찾아 스폰하고 방송한다', () => {
    const room = makeRoom({ roomId: 8000 })
    const broadcast = vi.fn()
    const events: InvasionEvent[] = [
      {
        id: 'e1',
        periodSec: 1,
        roomRange: { min: 8000, max: 8000 },
        mobRange: { min: 123, max: 123 },
        count: 1,
        broadcast: '침공!',
      },
    ]
    const runtime = createWorldRuntime(graphOf(room), {
      now: () => 0,
      templates: templates(),
      events,
      invasionRng: minInvasionRng, // 게이트 통과 — invasion 슬롯이 register 대상에 포함
      broadcast,
    })
    const fake = new FakeClock()
    const clock = new WorldClock({ clock: fake })
    for (const slot of runtime.slots) clock.register(slot)
    clock.start()
    fake.tick(1)
    expect(room.creatures).toHaveLength(1) // resolveRoom(8000)→room, 팩토리 (b) 스폰
    expect(broadcast).toHaveBeenCalledWith('침공!')
  })
})

// ── onRoomEntered 훅 (T6.2) ────────────────────────────────────────────────────

describe('createWorldRuntime — onRoomEntered 훅', () => {
  it('점유 방을 주입 now로 활성화한다(activatedAt == now)', () => {
    const room = makeRoom({ occupants: new Set(['p1']) })
    const runtime = createWorldRuntime(graphOf(room), {
      now: () => 42,
      templates: templates(),
      events: noEvents,
    })
    const actor: MoveActor = { characterId: 'p1', currentRoomId: 50 }
    runtime.onRoomEntered(room, actor)
    expect(runtime.activeSet.isActive(50)).toBe(true)
    expect(runtime.activeSet.activatedAt(50)).toBe(42)
  })

  it('due perm 슬롯을 입장 시점에 리스폰한다(activate + respawnPermCreatures 연결)', () => {
    const room = makeRoom({
      occupants: new Set(['p1']),
      permMon: [permSlot({ ltime: 0, interval: 100 })],
    })
    const runtime = createWorldRuntime(graphOf(room), {
      now: () => 200, // ltime(0)+interval(100) <= 200 → due
      templates: templates(),
      events: noEvents,
    })
    runtime.onRoomEntered(room, { characterId: 'p1', currentRoomId: 50 })
    expect(room.creatures).toHaveLength(1)
    expect(room.creatures[0]?.name).toBe('고정몹')
    expect(F_ISSET(room.creatures[0]?.flags ?? '', MPERMT)).toBe(true)
  })

  it('creatureRng seam이 리스폰 gold 랜덤화로 흘러간다', () => {
    const room = makeRoom({
      occupants: new Set(['p1']),
      permMon: [permSlot({ ltime: 0, interval: 100 })],
    })
    const runtime = createWorldRuntime(graphOf(room), {
      now: () => 200,
      templates: templates(),
      events: noEvents,
      creatureRng: (base) => base * 2, // gold 100 → 200
    })
    runtime.onRoomEntered(room, { characterId: 'p1', currentRoomId: 50 })
    expect(room.creatures[0]?.gold).toBe(200)
  })

  it('빈 방(점유자 없음) 입장 훅은 활성화되지 않는다(activate no-op 계약)', () => {
    const room = makeRoom({ occupants: new Set<string>() })
    const runtime = createWorldRuntime(graphOf(room), {
      now: () => 5,
      templates: templates(),
      events: noEvents,
    })
    runtime.onRoomEntered(room, { characterId: 'p1', currentRoomId: 50 })
    expect(runtime.activeSet.isActive(50)).toBe(false)
  })
})

// ── onRoomEntered 출구 재설정 (check_exits, room.c:20-50·:469) ─────────────────

function closableExit(ltime: number): ExitEdge {
  const flags = [0, 0, 0, 0]
  setFlag(flags, XCLOSS)
  return { name: '문', targetRoomId: 1, flags, key: 0, ltime, interval: DEFAULT_EXIT_INTERVAL_SEC }
}

describe('createWorldRuntime — onRoomEntered 출구 재설정', () => {
  it('입장하면 그 방의 만료된 출구가 다시 닫힌다', () => {
    const exit = closableExit(0)
    openexit(exit, 10) // 10초에 열림 → ltime 10
    const room = makeRoom({ occupants: new Set(['p1']), exits: [exit] })
    const runtime = createWorldRuntime(graphOf(room), {
      now: () => 11,
      templates: templates(),
      events: noEvents,
    })
    runtime.onRoomEntered(room, { characterId: 'p1', currentRoomId: 50 })
    expect(hasFlag(exit.flags, XCLOSD)).toBe(true)
  })

  it('열린 직후 같은 초에 입장하면 문은 열린 채다', () => {
    const exit = closableExit(0)
    openexit(exit, 10)
    const room = makeRoom({ occupants: new Set(['p1']), exits: [exit] })
    const runtime = createWorldRuntime(graphOf(room), {
      now: () => 10, // ltime(10) + interval(0) < 10 거짓 → 미만료(OQ2)
      templates: templates(),
      events: noEvents,
    })
    runtime.onRoomEntered(room, { characterId: 'p1', currentRoomId: 50 })
    expect(hasFlag(exit.flags, XCLOSD)).toBe(false)
  })

  it('다른 방의 출구는 입장으로 바뀌지 않는다', () => {
    const otherExit = closableExit(0)
    openexit(otherExit, 10)
    const entered = makeRoom({ roomId: 50, occupants: new Set(['p1']), exits: [closableExit(0)] })
    const other = makeRoom({ roomId: 60, exits: [otherExit] })
    const runtime = createWorldRuntime(graphOf(entered, other), {
      now: () => 100,
      templates: templates(),
      events: noEvents,
    })
    runtime.onRoomEntered(entered, { characterId: 'p1', currentRoomId: 50 })
    expect(hasFlag(otherExit.flags, XCLOSD)).toBe(false)
    expect(hasFlag(entered.exits[0]?.flags ?? [], XCLOSD)).toBe(true)
  })

  it('빈 방 입장 훅에서도 출구를 평가한다(활성화 no-op과 무관)', () => {
    // 오라클 add_ply_rom은 점유와 무관하게 check_exits를 부른다. 훅은 점유자 추가 뒤에 불리므로
    // 실경로에서 빈 방이 오지는 않지만, 재설정이 활성화 성공에 묶이지 않음을 고정한다.
    const exit = closableExit(0)
    const room = makeRoom({ exits: [exit] })
    const runtime = createWorldRuntime(graphOf(room), {
      now: () => 5,
      templates: templates(),
      events: noEvents,
    })
    runtime.onRoomEntered(room, { characterId: 'p1', currentRoomId: 50 })
    expect(hasFlag(exit.flags, XCLOSD)).toBe(true)
  })
})

// ── onRoomLeft 대칭 seam via tryMove (T6.3) ────────────────────────────────────

describe('createWorldRuntime — onRoomLeft를 tryMove leave 경로로 실행', () => {
  it('방 A→B 이동 시 빈 A는 비활성화, B는 활성화된다', () => {
    const roomA = makeRoom({
      roomId: 100,
      occupants: new Set(['me']),
      exits: [
        { name: '동', targetRoomId: 200, flags: [0, 0, 0, 0], key: 0, ltime: 0, interval: 60 },
      ],
    })
    const roomB = makeRoom({ roomId: 200 })
    const graph = graphOf(roomA, roomB)
    const runtime = createWorldRuntime(graph, {
      now: () => 1,
      templates: templates(),
      events: noEvents,
    })

    // A에 플레이어가 이미 있으므로 A는 활성 상태로 시작한다.
    runtime.onRoomEntered(roomA, { characterId: 'me', currentRoomId: 100 })
    expect(runtime.activeSet.isActive(100)).toBe(true)

    // 실 deactivate 연결로 tryMove를 실행한다(onRoomLeft·onRoomEntered 연결).
    const deps: TryMoveDeps = {
      resolveRoom: (id) => graph.get(id),
      currentHour: () => 12,
      broadcastLeave: () => undefined,
      broadcastJoin: () => undefined,
      onRoomEntered: runtime.onRoomEntered,
      onRoomLeft: runtime.onRoomLeft,
      stealthRng: () => 1,
      releaseStealth: noopReleaseStealth,
      climbRng: () => 100,
      applyFall: noopApplyFall,
    }
    // 게이트가 읽는 level·class·flags·gender·carriedWeight는 중립 값(level 10·FIGHTER·플래그 없음·dex 10·남성·소지 무게 0)이다.
    const mover = {
      characterId: 'me',
      currentRoomId: 100,
      level: 10,
      class: 4,
      flags: '0'.repeat(16),
      dexterity: 10,
      gender: 1,
      carriedWeight: 0,
      familyId: 0,
      houseId: 0,
      isInvitedTo: () => false,
      hpCurrent: 50,
      fallResistance: () => 0,
    }
    const result = tryMove(deps, mover, '동', 'directional')
    expect(result.ok).toBe(true)
    expect(runtime.activeSet.isActive(100)).toBe(false) // 빈 A 비활성화
    expect(runtime.activeSet.isActive(200)).toBe(true) // B 활성화
  })
})

// ── boot 통합: gameTime과 공존 + now 도메인 커플링 (T6.1·회귀) ─────────

describe('createWorldRuntime — boot 통합(기존 슬롯 회귀 + creatureTick 실행)', () => {
  it('runtime 슬롯이 gameTime과 한 클록에 공존하고 creatureTick이 활성 방을 처리한다', async () => {
    const { createGameTime } = await import('./gameTime.js')
    const room = makeRoom({ roomId: 70, occupants: new Set(['p1']) })
    // 도래(nextActionAt 미설정) 몬스터 1마리 — creatureTick이 처리하면 nextActionAt이 세팅된다.
    room.creatures.push({
      instanceId: '70:c0',
      templateId: null,
      name: '몹',
      level: 1,
      hpmax: 10,
      hpcur: 10,
      mpmax: 0,
      mpcur: 0,
      dexterity: 14,
      gold: 0,
      special: 0,
      armor: 0,
      thaco: 0,
      ndice: 0,
      sdice: 0,
      pdice: 0,
      realm: [0, 0, 0, 0],
      spells: '0'.repeat(32),
      class: 0,
      intelligence: 0,
      piety: 0,
      flags: '0000000000000000',
      enemies: [],
      inventory: [],
    })
    const graph = graphOf(room)

    const fake = new FakeClock()
    const clock = new WorldClock({ clock: fake })
    const runtime = createWorldRuntime(graph, {
      now: () => clock.currentTick(),
      templates: templates(),
      events: noEvents,
    })
    const gameTime = createGameTime()

    clock.register(gameTime.slot)
    for (const slot of runtime.slots) clock.register(slot)
    clock.start()

    // 활성화 시각과 creatureTick tickSec가 같은 clock에서 나온다(now 도메인 단일 출처).
    fake.tick(3)
    runtime.onRoomEntered(room, { characterId: 'p1', currentRoomId: 70 })
    expect(runtime.activeSet.activatedAt(70)).toBe(3)

    // 다음 tick에 creatureTick이 활성 방의 도래 몬스터를 처리해 nextActionAt을 세팅한다.
    fake.tick(1) // tickSec=4
    expect(room.creatures[0]?.nextActionAt).toBe(4 + 3) // dex 14<20 → cadence 3
  })

  it('noopOnRoomEntered/noopOnRoomLeft가 기본 no-op으로 남아있다(dormant 경계)', () => {
    const room = makeRoom()
    const actor: MoveActor = { characterId: 'x', currentRoomId: 50 }
    expect(() => noopOnRoomEntered(room, actor)).not.toThrow()
    expect(() => noopOnRoomLeft(room, actor)).not.toThrow()
  })
})

// ── 확률 seam 배선 ──────────────────────────────────────────────────────────

describe('createWorldRuntime — 확률 seam 배선', () => {
  /** autonomic idle 게이트(마지막 판정 후 20초 초과) 너머의 tick. 활성화 시각은 0이다. */
  const PAST_IDLE_GATE = 21
  const actor: MoveActor = { characterId: 'p1', currentRoomId: 50 }

  function slotNamed(runtime: ReturnType<typeof createWorldRuntime>, name: string) {
    const slot = runtime.slots.find((s) => s.name === name)
    if (slot === undefined) throw new Error(`${name} 슬롯이 조립되지 않았다`)
    return slot
  }

  /** 배회 몬스터(MPERMT·MHASSC·MDMFOL 없음, 적 없음) 1마리가 있는 점유 방(traffic 100). */
  function wanderRoom(): { room: RoomNode; instanceId: string } {
    const instanceId = '50:c0'
    const room = makeRoom({
      occupants: new Set(['p1']),
      traffic: 100,
      creatures: [makeCreature(instanceId, '들쥐', { enemies: [] })],
    })
    return { room, instanceId }
  }

  it('autonomicRng 주입 시 idle 게이트를 넘긴 배회 몬스터가 wander-out되고 onCreatureRemoved가 호출된다', () => {
    const { room, instanceId } = wanderRoom()
    const original = room.creatures[0]
    const onCreatureRemoved = vi.fn()
    const runtime = createWorldRuntime(graphOf(room), {
      now: () => 0,
      templates: templates(),
      events: noEvents,
      onCreatureRemoved,
      autonomicRng: alwaysFireRng,
    })
    runtime.onRoomEntered(room, actor)
    slotNamed(runtime, 'creatureTick').run(PAST_IDLE_GATE)

    expect(room.creatures.find((c) => c.instanceId === instanceId)).toBeUndefined()
    expect(onCreatureRemoved).toHaveBeenCalledTimes(1)
    expect(onCreatureRemoved).toHaveBeenCalledWith(original, room)
  })

  it('autonomicRng 미주입이면 같은 시나리오에서 wander-out이 일어나지 않는다(기본 neverFireRng)', () => {
    const { room, instanceId } = wanderRoom()
    const onCreatureRemoved = vi.fn()
    const runtime = createWorldRuntime(graphOf(room), {
      now: () => 0,
      templates: templates(),
      events: noEvents,
      onCreatureRemoved,
    })
    runtime.onRoomEntered(room, actor)
    slotNamed(runtime, 'creatureTick').run(PAST_IDLE_GATE)

    expect(room.creatures.find((c) => c.instanceId === instanceId)).toBeDefined()
    expect(onCreatureRemoved).not.toHaveBeenCalled()
  })

  it('autonomicRng 주입 시 MSCAVE 몬스터가 제외 플래그 없는 첫 바닥 아이템을 줍는다', () => {
    const instanceId = '50:c0'
    const item = makeItem('item-1', '단검') // flags 없음 — OPERMT·OHIDDN·OPERM2·ONOTAK·OSCENE 미세팅
    const room = makeRoom({
      occupants: new Set(['p1']),
      traffic: 0, // wander-out 배제
      items: [item],
      creatures: [makeCreature(instanceId, '까마귀', { flags: flagsHex(MSCAVE) })],
    })
    const runtime = createWorldRuntime(graphOf(room), {
      now: () => 0,
      templates: templates(),
      events: noEvents,
      autonomicRng: alwaysFireRng,
    })
    runtime.onRoomEntered(room, actor)
    slotNamed(runtime, 'creatureTick').run(PAST_IDLE_GATE)

    expect(room.items).not.toContain(item)
    // autonomic이 몬스터 객체를 교체하므로 참조 대신 instanceId로 다시 찾는다.
    const scavenger = room.creatures.find((c) => c.instanceId === instanceId)
    expect(scavenger?.inventory).toContain(item)
  })

  it('spawnRng 통과값이면 점유 방에 random 몬스터(templateId 123)가 들어온다', () => {
    // 회귀 고정 테스트 — spawnRng는 이미 randomSpawn으로 배선돼 있어 RED 없이 통과한다.
    const room = makeRoom({
      occupants: new Set(['p1']),
      random: [123, 0, 0, 0, 0, 0, 0, 0, 0, 0],
      traffic: 50,
    })
    const runtime = createWorldRuntime(graphOf(room), {
      now: () => 0,
      templates: templates(),
      events: noEvents,
      spawnRng: { roll100: () => 1, pickIndex: () => 0, groupSize: (max) => max },
    })
    runtime.onRoomEntered(room, actor)
    slotNamed(runtime, 'randomSpawn').run(20)

    expect(room.creatures.some((c) => c.templateId === 123)).toBe(true)
  })

  it('금화를 바꾸는 creatureRng를 주입해도 invasion 스폰 몬스터 금화는 템플릿 값을 유지한다', () => {
    // 오라클 update_monster/_two(update.c:755·784)는 load_crt 후 바로 add_crt_rom — 금화를 랜덤화하지 않는다.
    const room = makeRoom({ roomId: 8000 })
    const events: InvasionEvent[] = [
      {
        id: 'e1',
        periodSec: 1,
        roomRange: { min: 8000, max: 8000 },
        mobRange: { min: 123, max: 123 },
        count: 1,
        broadcast: '침공!',
      },
    ]
    const runtime = createWorldRuntime(graphOf(room), {
      now: () => 0,
      templates: templates(),
      events,
      invasionRng: minInvasionRng,
      creatureRng: (base) => base * 2,
    })
    slotNamed(runtime, 'invasion:e1').run(1)

    expect(room.creatures).toHaveLength(1)
    expect(room.creatures[0]?.gold).toBe(100) // 템플릿 금화(MNRGLD 없음·양수) 그대로
  })
})

describe('createWorldRuntime — onRoomChanged 배선', () => {
  const PAST_IDLE_GATE = 21
  const actor: MoveActor = { characterId: 'p1', currentRoomId: 50 }

  function slotNamed(runtime: ReturnType<typeof createWorldRuntime>, name: string) {
    const slot = runtime.slots.find((s) => s.name === name)
    if (slot === undefined) throw new Error(`${name} 슬롯이 조립되지 않았다`)
    return slot
  }

  it('creatureTick의 wander-out이 같은 onRoomChanged 참조로 방을 통지한다', () => {
    const room = makeRoom({
      occupants: new Set(['p1']),
      traffic: 100,
      creatures: [makeCreature('50:c0', '들쥐', { enemies: [] })],
    })
    const onRoomChanged = vi.fn()
    const runtime = createWorldRuntime(graphOf(room), {
      now: () => 0,
      templates: templates(),
      events: noEvents,
      autonomicRng: alwaysFireRng,
      onRoomChanged,
    })
    runtime.onRoomEntered(room, actor)
    slotNamed(runtime, 'creatureTick').run(PAST_IDLE_GATE)

    expect(onRoomChanged).toHaveBeenCalledTimes(1)
    expect(onRoomChanged).toHaveBeenCalledWith(room)
  })

  it('randomSpawn의 스폰이 같은 onRoomChanged 참조로 방을 통지한다', () => {
    const room = makeRoom({
      occupants: new Set(['p1']),
      random: [123, 0, 0, 0, 0, 0, 0, 0, 0, 0],
      traffic: 50,
    })
    const onRoomChanged = vi.fn()
    const runtime = createWorldRuntime(graphOf(room), {
      now: () => 0,
      templates: templates(),
      events: noEvents,
      spawnRng: { roll100: () => 1, pickIndex: () => 0, groupSize: (max) => max },
      onRoomChanged,
    })
    runtime.onRoomEntered(room, actor)
    slotNamed(runtime, 'randomSpawn').run(20)

    expect(onRoomChanged).toHaveBeenCalledTimes(1)
    expect(onRoomChanged).toHaveBeenCalledWith(room)
  })
})

describe('createWorldRuntime — onCreatureWandered 배선', () => {
  const PAST_IDLE_GATE = 21
  const actor: MoveActor = { characterId: 'p1', currentRoomId: 50 }

  function slotNamed(runtime: ReturnType<typeof createWorldRuntime>, name: string) {
    const slot = runtime.slots.find((s) => s.name === name)
    if (slot === undefined) throw new Error(`${name} 슬롯이 조립되지 않았다`)
    return slot
  }

  it('creatureTick의 wander-out이 주입한 콜백에 퇴장으로 닿는다', () => {
    const leaver = makeCreature('50:c0', '들쥐', { enemies: [] })
    const room = makeRoom({ occupants: new Set(['p1']), traffic: 100, creatures: [leaver] })
    const onCreatureWandered = vi.fn<OnCreatureWandered>()
    const runtime = createWorldRuntime(graphOf(room), {
      now: () => 0,
      templates: templates(),
      events: noEvents,
      autonomicRng: alwaysFireRng,
      onCreatureWandered,
    })
    runtime.onRoomEntered(room, actor)
    slotNamed(runtime, 'creatureTick').run(PAST_IDLE_GATE)

    expect(onCreatureWandered).toHaveBeenCalledTimes(1)
    expect(onCreatureWandered).toHaveBeenCalledWith(room, leaver, { change: 'left' })
  })

  it('randomSpawn의 스폰이 주입한 콜백에 등장으로 닿는다', () => {
    const room = makeRoom({
      occupants: new Set(['p1']),
      random: [123, 0, 0, 0, 0, 0, 0, 0, 0, 0],
      traffic: 50,
    })
    const onCreatureWandered = vi.fn<OnCreatureWandered>()
    const runtime = createWorldRuntime(graphOf(room), {
      now: () => 0,
      templates: templates(),
      events: noEvents,
      spawnRng: { roll100: () => 1, pickIndex: () => 0, groupSize: (max) => max },
      onCreatureWandered,
    })
    runtime.onRoomEntered(room, actor)
    slotNamed(runtime, 'randomSpawn').run(20)

    expect(onCreatureWandered).toHaveBeenCalledTimes(1)
    expect(onCreatureWandered).toHaveBeenCalledWith(room, room.creatures[0], {
      change: 'arrived',
      count: 1,
    })
  })

  it('침공으로 몬스터가 생겨도 콜백을 부르지 않는다', () => {
    const room = makeRoom({ roomId: 8000 })
    const events: InvasionEvent[] = [
      {
        id: 'e1',
        periodSec: 1,
        roomRange: { min: 8000, max: 8000 },
        mobRange: { min: 123, max: 123 },
        count: 1,
        broadcast: '침공!',
      },
    ]
    const onCreatureWandered = vi.fn<OnCreatureWandered>()
    const runtime = createWorldRuntime(graphOf(room), {
      now: () => 0,
      templates: templates(),
      events,
      invasionRng: minInvasionRng,
      onCreatureWandered,
    })
    slotNamed(runtime, 'invasion:e1').run(1)

    expect(room.creatures).toHaveLength(1)
    expect(onCreatureWandered).not.toHaveBeenCalled()
  })

  it('입장으로 상주 몬스터가 리스폰돼도 콜백을 부르지 않는다', () => {
    const room = makeRoom({
      occupants: new Set(['p1']),
      permMon: [permSlot({ ltime: 0, interval: 100 })],
    })
    const onCreatureWandered = vi.fn<OnCreatureWandered>()
    const runtime = createWorldRuntime(graphOf(room), {
      now: () => 200,
      templates: templates(),
      events: noEvents,
      onCreatureWandered,
    })
    runtime.onRoomEntered(room, actor)

    expect(room.creatures).toHaveLength(1)
    expect(onCreatureWandered).not.toHaveBeenCalled()
  })
})
