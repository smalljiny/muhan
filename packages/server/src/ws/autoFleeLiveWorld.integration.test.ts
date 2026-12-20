import { describe, it, expect, vi } from 'vitest'
import {
  StatIndex,
  bonusOf,
  type Character,
  type ClientCommand,
  type ExitEdge,
  type ServerEvent,
} from 'shared'

// 굴림 결정성 — `fleeLiveWorld.integration.test.ts`와 같은 문서화된 예외(defaultCombatRng export만 교체).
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
  MONSTER_HIT,
  MISS,
  CAST_PASS,
  SPELL_PICK,
  SHURTS_ROLL,
  COUNTER_HIT,
  SHURTS,
  monster,
  only,
  player,
  spellsWith,
  expectedMonsterDamage,
  useTrackedHarness,
  type LiveWorldHarness,
} from './creatureTickLiveWorld.testutil.js'
import { createCommandRegistry, dispatch } from './router.js'
import { createNoopChannelAdapter } from './noopChannelAdapter.js'
import { createPermissivePermissionAdapter } from './permissivePermissionAdapter.js'
import { assemblePlayerCombatState } from '../combat/assemblePlayerCombatState.js'
import { hitThreshold } from '../combat/attackStats.js'
import { toCombatant } from '../combat/combatant.js'
import { PALADIN } from '../combat/constants.js'
import { paladinFleePenalty } from '../combat/flee.js'
import { F_ISSET, MMAGIC, PFEARS } from '../world/hexFlags.js'
import { flagsHex } from '../world/roomFixtures.testutil.js'

/**
 * 자동 도주 라이브 통합 테스트(#198, 스펙 G2·G3) — 프로덕션 조립(`createLiveWorldWiring` → `assembleAndBindCombatTick`
 * → `createAutoFlee`)을 boot 순서 하네스로 관통한다. 몬스터 근접 명중 뒤 도망수치(PWIMPY)·공포(PFEARS) 판정이
 * 도망 명령과 같은 실행 코어로 출구를 고르고 결과를 본인에게 push하는지, 판정 지점 밖에서는 굴림을 소비하지
 * 않는지를 고정한다.
 *
 * 굴림 예산(각 `it`이 주석으로 적는다): 몬스터 근접 명중 `MONSTER_HIT` 1(근접 주사위 없음) → 표적 반격 빗맞음
 * `MISS` 1(반격 쿨다운 1초 < 몬스터 케이던스라 매 라운드 반격한다) → (PFEARS면 `rng(1,100)` 1) → (도주면 출구
 * 굴림 `rng(1,100)` 1, 출구 '북' 1개). 몬스터는 비선공이라 선공 굴림이 없다. 자동 도주 실행의 예외(예: 예산 초과
 * 굴림)는 연결 계층이 삼키고 로그로 남기므로, 모든 시나리오가 잔여 0과 함께 logger.error 0건을 단언한다.
 */

const A = 'char-a'
const B = 'char-b'
const A_NAME = '겁쟁이'
const B_NAME = '구경꾼'
const VICTIM = `${ARENA}:c0`
const EXIT_NAME = '북'
/** 출구 굴림 성공값 — `rng(1,100)` 최솟값(`roll < 65 + bonusOf(dex)*5`). */
const FLEE_PASS = 1
/** 출구 굴림 실패값 — `rng(1,100)` 최댓값(임계 ≤ 100 전제). */
const FLEE_FAIL = 100
/** PFEARS 굴림 도주값 — `rng(1,100)` 최댓값(`ff < roll`, ff < 100 전제). */
const FEAR_PASS = 100
/** 아무 판정에도 걸리는 도망수치(스키마 상한 없음, 2 이상). */
const WIMPY_ALWAYS = 1000

const harness = useTrackedHarness()

/** ARENA → REVIVE 출구 '북'(flags 전부 0). ARENA에는 기본 출구가 없다. */
const NORTH_TO_REVIVE: ExitEdge = {
  name: EXIT_NAME,
  targetRoomId: REVIVE,
  flags: [0, 0, 0, 0],
  key: 0,
  ltime: 0,
  interval: 60,
}

/** 시드 A가 이번 몬스터 근접 1대를 맞은 뒤의 hp — 프로덕션 공식으로 산출한다. */
function hpAfterHit(seed: Character, creature: Parameters<typeof monster>[2] = {}): number {
  const state = assemblePlayerCombatState({ character: seed, inventory: [] }, '')
  return state.hpCurrent - expectedMonsterDamage(monster(VICTIM, '고블린', creature), state)
}

/** 근접 피해가 하한 1로 클램프되는 약한 몬스터 — 두 라운드를 맞아도 죽지 않는다. */
const WEAK_HIT = { pdice: 1 }

interface Scenario {
  readonly a?: Partial<Character>
  readonly b?: Partial<Character>
  readonly creature?: Parameters<typeof monster>[2]
  readonly enemies?: readonly string[]
}

/** ARENA에 몬스터 1마리와 A(+선택 B)를 넣고 출구 '북'을 연다. 적 목록은 직접 넣는다(오프너 굴림 없음). */
async function setup(s: Scenario): Promise<LiveWorldHarness> {
  const seeds = [player(A, A_NAME, ARENA, s.a)]
  if (s.b !== undefined) seeds.push(player(B, B_NAME, ARENA, s.b))
  const h = harness({
    arenaCreatures: [
      monster(VICTIM, '고블린', { ...s.creature, enemies: [...(s.enemies ?? [A])] }),
    ],
    seeds,
  })
  h.arena.exits.push(NORTH_TO_REVIVE)
  await h.enter(A)
  if (s.b !== undefined) await h.enter(B)
  h.clearSent()
  return h
}

/** 크리처 tick 1회를 예산대로 돌리고 잔여 0·격리 로그 0을 단언한다. */
function tick(h: LiveWorldHarness, budget: readonly number[]): void {
  combatRngScript.load(budget)
  h.runCreatureTick()
  expect(combatRngScript.remaining()).toBe(0)
  expect(h.logger.error).not.toHaveBeenCalled()
}

function fleeEvents(h: LiveWorldHarness, id: string): ServerEvent[] {
  return h.eventsFor(id).filter((e) => e.type === 'combat:flee')
}

function victim(h: LiveWorldHarness) {
  const creature = h.creatureIn(h.arena, VICTIM)
  if (creature === undefined) throw new Error('시나리오 몬스터 없음')
  return creature
}

/** wiring의 `optionsDeps`로 등록한 레지스트리에 설정 명령을 디스패치한다. */
function runOption(h: LiveWorldHarness, command: ClientCommand): readonly ServerEvent[] {
  const registry = createCommandRegistry(createNoopChannelAdapter({ info: vi.fn() }), {
    options: h.wiring.optionsDeps,
  })
  const result = dispatch(
    registry,
    command,
    { accountId: `acct-${A}`, characterId: A },
    createPermissivePermissionAdapter(),
  )
  expect(result.outcome).toBe('handled')
  return result.events
}

describe('자동 도주 — 결정성 전제', () => {
  it('출구 굴림 성공·실패값과 PFEARS 도주값이 시드 A의 공식에서 성립하고, 근접 1대에 죽지 않는다', async () => {
    const h = await setup({})
    const dex = h.live(A).stats[StatIndex.dexterity]
    const con = h.live(A).stats[StatIndex.constitution]
    expect(65 + bonusOf(dex) * 5).toBeGreaterThan(FLEE_PASS)
    expect(65 + bonusOf(dex) * 5).toBeLessThanOrEqual(FLEE_FAIL)
    // PFEARS ff = 40 + 40(hp < hpMax) + bonusOf(con)*3 (팔라딘 아님) — FEAR_PASS가 넘는다.
    expect(40 + 40 + bonusOf(con) * 3).toBeLessThan(FEAR_PASS)
    const hpAfter = hpAfterHit(player(A, A_NAME, ARENA))
    expect(h.state(A).hpCurrent - expectedMonsterDamage(victim(h), h.state(A))).toBe(hpAfter)
    expect(hpAfter).toBeGreaterThan(2) // 임계 초과 시나리오가 2 이상 임계를 쓸 수 있다.
  })
})

describe('자동 도주 — PWIMPY', () => {
  it('성공: 라운드 통지 뒤 combat:flee{fled}·world:room, REVIVE로 옮겨지고 B는 fled 퇴장을 보며 다음 tick에 공격받지 않는다', async () => {
    const hpAfter = hpAfterHit(player(A, A_NAME, ARENA))
    const h = await setup({ a: { wimpy: { threshold: hpAfter } }, b: {} })

    // 예산 3: 근접 명중 + A 반격 빗맞음 + 출구 굴림 성공. PWIMPY 판정은 굴림이 없다.
    tick(h, [MONSTER_HIT, MISS, FLEE_PASS])

    const events = h.eventsFor(A)
    expect(events.map((e) => e.type)).toEqual([
      'combat:round',
      'character:stats',
      'combat:flee',
      'world:room',
    ])
    expect(only(events, 'combat:flee')).toEqual({
      type: 'combat:flee',
      outcome: { kind: 'fled', direction: EXIT_NAME },
      expLost: 0,
    })
    expect(only(events, 'world:room').roomId).toBe(REVIVE)
    expect(h.live(A).currentRoom).toBe(REVIVE)
    expect(h.revive.occupants.has(A)).toBe(true)
    expect(h.arena.occupants.has(A)).toBe(false)
    expect(h.lastSaved(A)?.currentRoom).toBe(REVIVE)
    const presence = h.eventsFor(B).filter((e) => e.type === 'world:presence')
    expect(presence).toHaveLength(1)
    expect(presence[0]).toMatchObject({
      type: 'world:presence',
      roomId: ARENA,
      subject: { kind: 'player', characterId: A, name: A_NAME },
      change: { change: 'moved-out', direction: EXIT_NAME, fled: true },
    })

    // 도망 뒤 공격 없음 — 몬스터 행동 시각으로 진행해 실제로 디스패치되게 한다(B가 남아 ARENA가 활성).
    const nextActionAt = victim(h).nextActionAt
    if (nextActionAt === undefined) throw new Error('몬스터 nextActionAt 미설정')
    h.setNow(nextActionAt)
    h.clearSent()
    // 예산 0: A는 방에 없고, 남은 B는 적이 아니며 몬스터는 비선공이라 선공 굴림도 없다.
    tick(h, [])
    expect(h.eventsFor(A).filter((e) => e.type.startsWith('combat:'))).toEqual([])
    expect(victim(h).nextActionAt).toBeGreaterThan(nextActionAt)
  })

  it('실패: combat:flee{failed}만 오고 방에 남으며, 다음 명중 라운드에 다시 판정한다', async () => {
    const hpAfter = hpAfterHit(player(A, A_NAME, ARENA), WEAK_HIT)
    const h = await setup({ a: { wimpy: { threshold: hpAfter } }, creature: WEAK_HIT })
    expect(hpAfter - expectedMonsterDamage(victim(h), h.state(A))).toBeGreaterThan(0) // 둘째 명중에 생존

    // 예산 3: 근접 명중 + 반격 빗맞음 + 출구 굴림 실패.
    tick(h, [MONSTER_HIT, MISS, FLEE_FAIL])
    expect(fleeEvents(h, A)).toEqual([
      { type: 'combat:flee', outcome: { kind: 'failed' }, expLost: 0 },
    ])
    expect(h.eventsFor(A).map((e) => e.type)).not.toContain('world:room')
    expect(h.arena.occupants.has(A)).toBe(true)
    expect(h.live(A).currentRoom).toBe(ARENA)

    // 다음 라운드 — 예산 3: 근접 명중 + 반격 빗맞음(쿨다운 1초 경과) + 출구 굴림 소비(재판정).
    h.setNow(victim(h).nextActionAt ?? START_TICK)
    h.clearSent()
    tick(h, [MONSTER_HIT, MISS, FLEE_FAIL])
    expect(only(h.eventsFor(A), 'combat:round').youDied).toBe(false)
    expect(fleeEvents(h, A)).toEqual([
      { type: 'combat:flee', outcome: { kind: 'failed' }, expLost: 0 },
    ])
    expect(h.arena.occupants.has(A)).toBe(true)
  })

  it('임계 초과: 도망 없음, 판정 굴림 0', async () => {
    const hpAfter = hpAfterHit(player(A, A_NAME, ARENA))
    const h = await setup({ a: { wimpy: { threshold: hpAfter - 1 } } })

    // 예산 2: 근접 명중 + 반격 빗맞음. 판정·출구 굴림 없음.
    tick(h, [MONSTER_HIT, MISS])
    expect(fleeEvents(h, A)).toEqual([])
    expect(h.arena.occupants.has(A)).toBe(true)
  })
})

describe('자동 도주 — 판정 지점 밖', () => {
  it('사망 우선: 근접으로 hp < 1이면 사망 seam 경로만 돌고 combat:flee 0건', async () => {
    const h = await setup({ a: { hpCurrent: 1, wimpy: { threshold: WIMPY_ALWAYS } } })

    // 예산 2: 근접 명중(사망 대기) + 반격 빗맞음 → 라운드 끝 사망·부활.
    tick(h, [MONSTER_HIT, MISS])
    expect(only(h.eventsFor(A), 'combat:round').youDied).toBe(true)
    expect(fleeEvents(h, A)).toEqual([])
    expect(h.live(A).currentRoom).toBe(REVIVE)
  })

  it('미명중: combat:flee 0건', async () => {
    const h = await setup({ a: { wimpy: { threshold: WIMPY_ALWAYS } } })

    // 예산 2: 근접 빗맞음 + 반격 빗맞음.
    tick(h, [MISS, MISS])
    expect(only(h.eventsFor(A), 'combat:round').received).toMatchObject({
      kind: 'melee',
      hit: false,
    })
    expect(fleeEvents(h, A)).toEqual([])
    expect(h.arena.occupants.has(A)).toBe(true)
  })

  it("MMAGIC 시전('cast') 라운드: combat:flee 0건", async () => {
    const h = await setup({
      a: { wimpy: { threshold: WIMPY_ALWAYS } },
      creature: { flags: flagsHex(MMAGIC), spells: spellsWith(SHURTS), mpmax: 30, mpcur: 30 },
    })

    // 예산 4: 시전 확률 통과 + 주문 선택 + 삭풍 피해(비치사) + 반격 빗맞음. 근접이 없어 판정도 없다.
    tick(h, [CAST_PASS, SPELL_PICK, SHURTS_ROLL, MISS])
    expect(only(h.eventsFor(A), 'combat:round').received).toMatchObject({ kind: 'cast' })
    expect(only(h.eventsFor(A), 'combat:round').youDied).toBe(false)
    expect(fleeEvents(h, A)).toEqual([])
    expect(h.arena.occupants.has(A)).toBe(true)
  })

  it('반격으로 몬스터 사망: 근접이 명중했어도 combat:flee 0건', async () => {
    const h = await setup({
      a: { wimpy: { threshold: WIMPY_ALWAYS } },
      creature: { hpmax: 10, hpcur: 1 },
    })

    // 예산 4: 근접 명중 + A 반격 명중 3(명중·피해·크리) → 몬스터 사망.
    tick(h, [MONSTER_HIT, ...COUNTER_HIT])
    expect(only(h.eventsFor(A), 'combat:round').monsterDied).toBe(true)
    expect(fleeEvents(h, A)).toEqual([])
    expect(h.arena.occupants.has(A)).toBe(true)
  })

  it('비표적: presentEnemies[1]인 B가 PWIMPY이고 임계 이하여도 B에게 combat:flee 0건', async () => {
    const h = await setup({
      b: { wimpy: { threshold: WIMPY_ALWAYS } },
      enemies: [A, B],
    })

    // 예산 3: A 근접 명중 + B 반격 빗맞음 + A 반격 빗맞음(역순). A는 PWIMPY가 없어 판정 굴림 0.
    tick(h, [MONSTER_HIT, MISS, MISS])
    expect(fleeEvents(h, B)).toEqual([])
    expect(fleeEvents(h, A)).toEqual([])
    expect(h.arena.occupants.has(B)).toBe(true)
  })
})

describe('자동 도주 — PFEARS', () => {
  const fear = { fear: { until: START_TICK + 1000 } }

  it('PFEARS만: ff < roll이면 도망한다', async () => {
    const h = await setup({ a: { statusEffects: fear } })
    expect(F_ISSET(h.state(A).flags, PFEARS)).toBe(true)
    expect(hitThreshold(toCombatant(victim(h)), toCombatant(h.state(A)))).toBeLessThanOrEqual(
      MONSTER_HIT,
    )

    // 예산 4: 근접 명중 + 반격 빗맞음 + PFEARS 굴림 도주 + 출구 굴림 성공.
    tick(h, [MONSTER_HIT, MISS, FEAR_PASS, FLEE_PASS])
    expect(only(h.eventsFor(A), 'combat:flee').outcome).toEqual({
      kind: 'fled',
      direction: EXIT_NAME,
    })
    expect(h.live(A).currentRoom).toBe(REVIVE)
  })

  it('PWIMPY와 함께 켜져 있고 hp > 임계면 PFEARS 굴림이 없다(else-if)', async () => {
    const hpAfter = hpAfterHit(player(A, A_NAME, ARENA))
    const h = await setup({ a: { statusEffects: fear, wimpy: { threshold: hpAfter - 1 } } })

    // 예산 2: 근접 명중 + 반격 빗맞음. PWIMPY 분기가 체인을 결정해 PFEARS 굴림 0.
    tick(h, [MONSTER_HIT, MISS])
    expect(fleeEvents(h, A)).toEqual([])
    expect(h.arena.occupants.has(A)).toBe(true)
  })
})

describe('자동 도주 — 팔라딘 손실', () => {
  it('level > 20 팔라딘은 자동 도주에서도 경험치를 잃고 combat:flee → character:stats → world:room 순서다', async () => {
    const level = 21
    const experience = 100_000
    const seed = player(A, A_NAME, ARENA, { class: PALADIN, level, experience })
    const hpAfter = hpAfterHit(seed)
    const h = await setup({
      a: { class: PALADIN, level, experience, wimpy: { threshold: hpAfter } },
    })
    // 반격 빗맞음 전제 — 팔라딘 level 21의 반격 명중 임계가 MISS보다 크다.
    expect(hitThreshold(toCombatant(h.state(A)), toCombatant(victim(h)))).toBeGreaterThan(MISS)
    const expLost = paladinFleePenalty(PALADIN, level, experience)
    expect(expLost).toBeGreaterThan(0)

    // 예산 3: 근접 명중 + 반격 빗맞음 + 출구 굴림 성공. 손실은 굴림이 없다.
    tick(h, [MONSTER_HIT, MISS, FLEE_PASS])
    const types = h.eventsFor(A).map((e) => e.type)
    expect(types.slice(types.indexOf('combat:flee'))).toEqual([
      'combat:flee',
      'character:stats',
      'world:room',
    ])
    expect(only(h.eventsFor(A), 'combat:flee').expLost).toBe(expLost)
    expect(h.live(A).experience).toBe(experience - expLost)
    expect(h.lastSaved(A)).toMatchObject({ currentRoom: REVIVE, experience: experience - expLost })
  })
})

describe('자동 도주 — 설정 직후 새 임계값 (G2)', () => {
  it('설정 도망수치 N 뒤 다음 명중 라운드가 N으로 판정해 도망한다(이전 임계로는 도망하지 않는 값)', async () => {
    const hpAfter = hpAfterHit(player(A, A_NAME, ARENA))
    const h = await setup({ a: { wimpy: { threshold: 2 } } })
    const stateBefore = h.state(A)

    expect(runOption(h, { type: 'character:setOption', option: 'wimpy', value: hpAfter })).toEqual([
      {
        type: 'character:options',
        wimpy: hpAfter,
        familyRecall: false,
        tells: true,
        broadcast: true,
        cheer: true,
      },
    ])
    expect(h.state(A)).toBe(stateBefore) // 전투상태를 다시 조립하지 않는다(D6).

    // 예산 3: 근접 명중 + 반격 빗맞음 + 출구 굴림 성공.
    tick(h, [MONSTER_HIT, MISS, FLEE_PASS])
    expect(only(h.eventsFor(A), 'combat:flee').outcome.kind).toBe('fled')
    expect(h.live(A).currentRoom).toBe(REVIVE)
  })

  it('해제 도망수치 뒤 다음 명중 라운드는 판정 굴림도 도망도 없다', async () => {
    const h = await setup({ a: { wimpy: { threshold: WIMPY_ALWAYS } } })

    expect(runOption(h, { type: 'character:clearOption', option: 'wimpy' })).toEqual([
      { type: 'character:optionCleared', option: 'wimpy' },
    ])

    // 예산 2: 근접 명중 + 반격 빗맞음. PWIMPY가 꺼져 판정 굴림·출구 굴림 없음.
    tick(h, [MONSTER_HIT, MISS])
    expect(fleeEvents(h, A)).toEqual([])
    expect(h.arena.occupants.has(A)).toBe(true)
    expect(h.lastSaved(A)?.wimpy).toBeNull()
  })
})

describe('자동 도주 — 출발 방 동결', () => {
  it('출발 방의 유일한 점유자가 도망하면 같은 tick의 남은 몬스터는 행동하지 않는다', async () => {
    const hpAfter = hpAfterHit(player(A, A_NAME, ARENA))
    const second = `${ARENA}:c1`
    const h = harness({
      arenaCreatures: [
        monster(VICTIM, '고블린', { enemies: [A] }),
        monster(second, '오크', { enemies: [A] }),
      ],
      seeds: [player(A, A_NAME, ARENA, { wimpy: { threshold: hpAfter } })],
    })
    h.arena.exits.push(NORTH_TO_REVIVE)
    await h.enter(A)
    h.clearSent()
    const secondBefore = h.creatureIn(h.arena, second)?.nextActionAt

    // 예산 3: 첫 몬스터 근접 명중 + A 반격 빗맞음 + 출구 굴림 성공. 도망으로 ARENA가 비어 비활성화되므로 둘째
    // 몬스터는 autonomic·재스케줄·전투 디스패치를 받지 않는다(굴림 0).
    tick(h, [MONSTER_HIT, MISS, FLEE_PASS])

    expect(h.live(A).currentRoom).toBe(REVIVE)
    const rounds = h.eventsFor(A).filter((e) => e.type === 'combat:round')
    expect(rounds.map((e) => e.creatureInstanceId)).toEqual([VICTIM])
    expect(h.creatureIn(h.arena, second)?.nextActionAt).toBe(secondBefore)
  })
  it('다른 플레이어가 남아 출발 방이 활성이어도 같은 tick의 둘째 몬스터는 도망한 A를 공격하지 않는다', async () => {
    const hpAfter = hpAfterHit(player(A, A_NAME, ARENA))
    const second = `${ARENA}:c1`
    const h = harness({
      arenaCreatures: [
        monster(VICTIM, '고블린', { enemies: [A] }),
        monster(second, '오크', { enemies: [A] }),
      ],
      seeds: [
        player(A, A_NAME, ARENA, { wimpy: { threshold: hpAfter } }),
        player(B, B_NAME, ARENA),
      ],
    })
    h.arena.exits.push(NORTH_TO_REVIVE)
    await h.enter(A)
    await h.enter(B)
    h.clearSent()

    // 예산 3: 첫 몬스터 근접 명중 + A 반격 빗맞음 + 출구 굴림 성공. B가 남아 ARENA는 활성으로 남지만, 둘째
    // 몬스터의 표적 A는 이미 방에 없어 공격을 건너뛴다. B는 적이 아니고 몬스터는 비선공이라 굴림 0.
    tick(h, [MONSTER_HIT, MISS, FLEE_PASS])

    expect(h.live(A).currentRoom).toBe(REVIVE)
    expect(h.arena.occupants.has(A)).toBe(false)
    expect(h.arena.occupants.has(B)).toBe(true)
    const rounds = h.eventsFor(A).filter((e) => e.type === 'combat:round')
    expect(rounds.map((e) => e.creatureInstanceId)).toEqual([VICTIM])
    expect(fleeEvents(h, A)).toHaveLength(1)
    expect(h.eventsFor(B).filter((e) => e.type.startsWith('combat:'))).toEqual([])
  })
})

describe('자동 도주 — bounced(레벨 제한 되돌아옴)', () => {
  const BOUNCE_REASON = '어떤 힘에 의해 다시 되돌아 왔습니다.'

  it('도착 방 lolevel > level이면 combat:round → character:stats → combat:flee{bounced} 순서이고 방에 남는다', async () => {
    const hpAfter = hpAfterHit(player(A, A_NAME, ARENA))
    const h = await setup({ a: { wimpy: { threshold: hpAfter } }, b: {} })
    h.revive.lolevel = 50
    expect(h.live(A).level).toBeLessThan(50)

    // 예산 3: 근접 명중 + A 반격 빗맞음 + 출구 굴림 성공(도착 판정에서 되돌아온다).
    tick(h, [MONSTER_HIT, MISS, FLEE_PASS])

    const events = h.eventsFor(A)
    expect(events.map((e) => e.type)).toEqual(['combat:round', 'character:stats', 'combat:flee'])
    expect(only(events, 'combat:flee')).toEqual({
      type: 'combat:flee',
      outcome: { kind: 'bounced', reason: BOUNCE_REASON },
      expLost: 0,
    })
    expect(h.live(A).currentRoom).toBe(ARENA)
    expect(h.arena.occupants.has(A)).toBe(true)
    expect(h.revive.occupants.has(A)).toBe(false)
    expect(h.eventsFor(B).filter((e) => e.type === 'world:presence')).toEqual([])
  })

  it('level > 20 팔라딘이 되돌아오면 손실을 반영하고 combat:flee 뒤에 character:stats를 잇는다', async () => {
    const level = 21
    const experience = 100_000
    const seed = player(A, A_NAME, ARENA, { class: PALADIN, level, experience })
    const hpAfter = hpAfterHit(seed)
    const h = await setup({
      a: { class: PALADIN, level, experience, wimpy: { threshold: hpAfter } },
    })
    h.revive.lolevel = 50
    expect(hitThreshold(toCombatant(h.state(A)), toCombatant(victim(h)))).toBeGreaterThan(MISS)
    const expLost = paladinFleePenalty(PALADIN, level, experience)
    expect(expLost).toBeGreaterThan(0)

    // 예산 3: 근접 명중 + 반격 빗맞음 + 출구 굴림 성공(되돌아옴). 손실은 굴림이 없다.
    tick(h, [MONSTER_HIT, MISS, FLEE_PASS])

    const events = h.eventsFor(A)
    expect(events.map((e) => e.type)).toEqual([
      'combat:round',
      'character:stats',
      'combat:flee',
      'character:stats',
    ])
    expect(only(events, 'combat:flee')).toEqual({
      type: 'combat:flee',
      outcome: { kind: 'bounced', reason: BOUNCE_REASON },
      expLost,
    })
    expect(h.live(A).experience).toBe(experience - expLost)
    expect(h.lastSaved(A)).toMatchObject({ currentRoom: ARENA, experience: experience - expLost })
  })
})
