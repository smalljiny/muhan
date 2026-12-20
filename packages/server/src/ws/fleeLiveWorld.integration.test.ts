import { describe, it, expect, vi } from 'vitest'
import { StatIndex, bonusOf, type ClientCommand, type ExitEdge, type ServerEvent } from 'shared'

// 굴림 결정성 — `castSupportLiveWorld.integration.test.ts`와 같은 문서화된 예외(defaultCombatRng export만 교체).
vi.mock('../combat/dice.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../combat/dice.js')>()
  const { combatRngScript } = await import('./scriptedCombatRng.testutil.js')
  return { ...actual, defaultCombatRng: combatRngScript.rng }
})

import { combatRngScript } from './scriptedCombatRng.testutil.js'
import {
  ARENA,
  REVIVE,
  monster,
  only,
  player,
  useTrackedHarness,
  type LiveWorldHarness,
} from './creatureTickLiveWorld.testutil.js'
import { createMoveDeps } from './moveWiring.js'
import { createCommandRegistry, dispatch } from './router.js'
import { createNoopChannelAdapter } from './noopChannelAdapter.js'
import { createPermissivePermissionAdapter } from './permissivePermissionAdapter.js'

/**
 * 전투 중 이동 거부와 도망 라이브 통합 테스트(스펙 G5a·Story 7) — 프로덕션 조립(`wiring.moveDeps`·
 * `wiring.fleeDeps`)을 라우터 레지스트리로 꺼내 "전투 중 이동 거부 → 도망 성공 → 도착 방 스냅샷" 흐름을
 * boot 순서 하네스로 관통한다. 핸들러 deps를 손으로 조립하지 않는다.
 *
 * 굴림 예산: 이동 거부 0(전투 게이트는 굴리지 않는다) + 도망 출구 굴림 `rng(1,100)` 1(후보 출구 '북' 1개).
 * 도망자 A는 FIGHTER level 7이라 팔라딘 손실(`paladinFleePenalty`)이 없고 굴림도 없다.
 * 성공 조건은 `roll < 65 + bonusOf(dex)*5`(command7.c flee) — 굴림 1은 임계가 1보다 크면 성공한다(전제 `it`).
 */

const A = 'char-a'
const B = 'char-b'
const VICTIM = `${ARENA}:c0`
const A_NAME = '도망자'
const B_NAME = '구경꾼'
const EXIT_NAME = '북'
/** 도망 출구 굴림 성공값 — `rng(1,100)` 최솟값. */
const FLEE_PASS = 1

const harness = useTrackedHarness()

/** ARENA → REVIVE 출구 '북'(flags 전부 0 — 닫힘·숨김·경비 없음). ARENA에는 기본 출구가 없다. */
const NORTH_TO_REVIVE: ExitEdge = {
  name: EXIT_NAME,
  targetRoomId: REVIVE,
  flags: [0, 0, 0, 0],
  key: 0,
  ltime: 0,
  interval: 60,
}

/** wiring의 `moveDeps`·`fleeDeps`로 등록한 레지스트리에 명령을 디스패치한다(조건부 등록·dispatch 경로까지 관통). */
function run(
  h: LiveWorldHarness,
  characterId: string,
  command: ClientCommand,
): readonly ServerEvent[] {
  const registry = createCommandRegistry(createNoopChannelAdapter({ info: vi.fn() }), {
    move: createMoveDeps(h.wiring.moveDeps, h.wiring.attackDeps),
    flee: h.wiring.fleeDeps,
  })
  const result = dispatch(
    registry,
    command,
    { accountId: `acct-${characterId}`, characterId },
    createPermissivePermissionAdapter(),
  )
  expect(result.outcome).toBe('handled')
  return result.events
}

function presenceFor(h: LiveWorldHarness, characterId: string): ServerEvent[] {
  return h.eventsFor(characterId).filter((e) => e.type === 'world:presence')
}

describe('전투 중 이동 거부와 도망 — 프로덕션 조립 경로', () => {
  it('결정성 전제: 시드 A의 dex 보너스로 계산한 도망 성공 임계가 1보다 크다', async () => {
    const h = harness({ seeds: [player(A, A_NAME, ARENA)] })
    await h.enter(A)
    const dex = h.live(A).stats[StatIndex.dexterity]
    expect(65 + bonusOf(dex) * 5).toBeGreaterThan(FLEE_PASS)
  })

  it('전투 중 이동은 거부되고, 도망은 성공해 도착 방 스냅샷을 받으며 관찰자는 fled 퇴장을 본다', async () => {
    const m = monster(VICTIM, '고블린')
    const h = harness({
      arenaCreatures: [m],
      seeds: [player(A, A_NAME, ARENA), player(B, B_NAME, ARENA)],
    })
    h.arena.exits.push(NORTH_TO_REVIVE)
    await h.enter(A)
    await h.enter(B)
    // 공격 굴림을 흐름에서 빼기 위해 적대 목록에 직접 넣는다.
    const creature = h.creatureIn(h.arena, VICTIM)
    if (creature === undefined) throw new Error('시나리오 몬스터 없음')
    creature.enemies.push(A)
    h.clearSent()

    // (1) 전투 중 이동 — 전투 게이트 거부, 재배치·방송 없음(굴림 0).
    combatRngScript.load([])
    const moveEvents = run(h, A, { type: 'world:move', direction: EXIT_NAME })
    expect(moveEvents).toEqual([
      { type: 'error', code: 'rule_rejected', message: '싸우는 중에는 이동할 수 없습니다' },
    ])
    expect(h.arena.occupants.has(A)).toBe(true)
    expect(h.revive.occupants.has(A)).toBe(false)
    expect(presenceFor(h, B)).toHaveLength(0)

    // (2) 도망 — 출구 굴림 1회 성공.
    combatRngScript.load([FLEE_PASS])
    const fleeEvents = run(h, A, { type: 'combat:flee' })
    expect(combatRngScript.consumed()).toEqual([[1, 100, FLEE_PASS]])
    expect(combatRngScript.remaining()).toBe(0)

    expect(fleeEvents.map((e) => e.type)).toEqual(['combat:flee', 'world:room'])
    expect(fleeEvents[0]).toEqual({
      type: 'combat:flee',
      outcome: { kind: 'fled', direction: EXIT_NAME },
      expLost: 0,
    })
    expect(only(fleeEvents, 'world:room').roomId).toBe(REVIVE)

    // (3) 점유 이동.
    expect(h.revive.occupants.has(A)).toBe(true)
    expect(h.arena.occupants.has(A)).toBe(false)

    // (4) 관찰자 B — fled 퇴장 1건.
    const presence = presenceFor(h, B)
    expect(presence).toHaveLength(1)
    expect(presence[0]).toMatchObject({
      type: 'world:presence',
      roomId: ARENA,
      subject: { kind: 'player', characterId: A, name: A_NAME },
      change: { change: 'moved-out', direction: EXIT_NAME, fled: true, announce: true },
    })

    // (5) 영속 스냅샷 — 도착 방.
    expect(h.lastSaved(A)?.currentRoom).toBe(REVIVE)

    // (6) 출발 방 몬스터의 적대 목록은 지우지 않는다(오라클 그대로).
    expect(h.creatureIn(h.arena, VICTIM)?.enemies).toContain(A)

    // (7) 출발 방 전투 tick — 적대 목록에 A가 남아 있어도 ARENA occupants에 없으므로 공격하지 않는다
    // (combatTick present 적 필터). 굴림 0, A는 전투 이벤트를 받지 않고 HP가 그대로다.
    const hpBefore = h.state(A).hpCurrent
    h.clearSent()
    combatRngScript.load([])
    h.runCreatureTick()
    expect(combatRngScript.remaining()).toBe(0)
    expect(combatRngScript.consumed()).toEqual([])
    expect(h.eventsFor(A).filter((e) => e.type.startsWith('combat:'))).toEqual([])
    expect(h.state(A).hpCurrent).toBe(hpBefore)
  })
})
