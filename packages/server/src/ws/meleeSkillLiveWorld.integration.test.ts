import { describe, it, expect, vi } from 'vitest'
import type { ClientCommand, ServerEvent } from 'shared'

// 굴림 결정성 — wiring이 `defaultCombatRng`를 하드코딩하므로 그 export만 스크립트 큐로 바꾼다
// (`creatureTickLiveWorld.integration.test.ts`·`selfBuffLiveWorld.integration.test.ts`와 같은 문서화된 예외).
vi.mock('../combat/dice.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../combat/dice.js')>()
  const { combatRngScript } = await import('./scriptedCombatRng.testutil.js')
  return { ...actual, defaultCombatRng: combatRngScript.rng }
})

import { combatRngScript } from './scriptedCombatRng.testutil.js'
import {
  ARENA,
  MISS,
  MONSTER_HIT,
  START_TICK,
  expectedMonsterDamage,
  monster,
  only,
  player,
  useTrackedHarness,
} from './creatureTickLiveWorld.testutil.js'
import { BARBARIAN, THIEF } from '../combat/constants.js'
import { playerSelfDice } from '../combat/attackStats.js'
import { bashChance, skillHitThreshold } from '../combat/meleeSkill.js'
import { skillAttacker } from './handlers/skillExecCommon.js'
import { F_CLR, F_ISSET, MBEFUD } from '../world/hexFlags.js'
import { makeWeapon, types } from './handlers/meleeSkillCreature.testutil.js'
import { CMD_ID } from './handlers/meleeSkill.testutil.js'
import { buildGameCommandDeps } from './commandRegistryDeps.js'
import type { LiveWorldWiring } from './liveWorldWiring.js'
import { createNoopChannelAdapter } from './noopChannelAdapter.js'
import { createPermissivePermissionAdapter } from './permissivePermissionAdapter.js'
import { createCommandRegistry, dispatch } from './router.js'

/**
 * 직업 전투 기술 라이브 월드 통합 테스트(melee-attack-skills Story 6, G1·G2, D13).
 *
 * 프로덕션 조립(`createLiveWorldWiring`)의 deps를 plugin과 같은 `buildGameCommandDeps`로 라우터 레지스트리에
 * 연결하고 `dispatch`로 `skill:melee`를 보낸다 — `meleeSkill: wiring.attackDeps`(D13)가 실제로 실린 경로다.
 * 몬스터 반격은 실 크리처 tick 슬롯이 맡는다. 굴림만 스크립트 큐다(예산 초과·범위 밖·잔여를 모두 잡는다).
 */

const A = 'char-a'
const B = 'char-b'
const A_NAME = '공격자'
const B_NAME = '구경꾼'
const GOBLIN = `${ARENA}:c0`

const harness = useTrackedHarness()

function send(wiring: LiveWorldWiring, command: ClientCommand): readonly ServerEvent[] {
  const registry = createCommandRegistry(
    createNoopChannelAdapter({ info: vi.fn() }),
    buildGameCommandDeps(wiring, wiring.liveWorldBinding),
  )
  const result = dispatch(
    registry,
    command,
    { accountId: `acct-${A}`, characterId: A },
    createPermissivePermissionAdapter(),
  )
  expect(result.outcome).toBe('handled')
  return result.events
}

describe('직업 전투 기술 라이브 월드 — 몬스터 대상', () => {
  it('권법가 맹공 명중 → 결과·스탯, 적대·혼동이 남고 다음 tick 몬스터 피해가 1/3로 준다', async () => {
    const h = harness({
      arenaCreatures: [monster(GOBLIN, '고블린')],
      seeds: [
        player(A, A_NAME, ARENA, { class: BARBARIAN, lastSeenTick: START_TICK }),
        player(B, B_NAME, ARENA, { lastSeenTick: START_TICK }),
      ],
    })
    await h.enter(A)
    await h.enter(B)
    h.clearSent()
    const goblin = h.creatureIn(h.arena, GOBLIN)
    if (goblin === undefined) throw new Error('고블린 없음')
    const state = h.state(A)
    // 결정성 전제 — 1d100 1은 성공, 1d20 20은 명중이다.
    expect(bashChance(skillAttacker(state), { kind: 'monster', ...goblin })).toBeGreaterThanOrEqual(
      1,
    )
    expect(
      skillHitThreshold({ skill: 'bash', thaco: state.thaco, armor: goblin.armor, hidden: false }),
    ).toBeLessThanOrEqual(20)
    const dice = playerSelfDice(state)
    const rolls = Array.from({ length: dice.ndice }, () => dice.sdice)
    const damage = (dice.ndice * dice.sdice + dice.pdice) * 3

    // 굴림: 1d100 → 1d20 → 혼동 mrand(5,8) → mdice(자기) → 권법가 1d100(≤ 50이면 ×1.5 없음).
    combatRngScript.load([1, 20, 5, ...rolls, 50])
    const events = send(h.wiring, {
      type: 'skill:melee',
      skill: 'bash',
      target: '고블린',
      id: CMD_ID,
    })
    expect(combatRngScript.remaining()).toBe(0)

    expect(types(events)).toEqual(['skill:meleeResult', 'character:stats'])
    expect(events[0]).toEqual({
      type: 'skill:meleeResult',
      skill: 'bash',
      target: { kind: 'creature', instanceId: GOBLIN, name: '고블린' },
      succeeded: true,
      damage,
      died: false,
      targetHealth: null,
    })
    expect(goblin.enemies).toContain(A)
    expect(goblin.hpcur).toBe(1000 - damage)
    expect(F_ISSET(goblin.flags, MBEFUD)).toBe(true)
    expect(goblin.befuddledUntil).toBe(START_TICK + 5)
    expect(only(h.eventsFor(B), 'skill:meleeObserved')).toMatchObject({ died: false })

    // 다음 tick(맹공 대기 1초 경과): 고블린 근접 명중 1 + 공격자 반격 빗맞음 1.
    const hpBefore = h.state(A).hpCurrent
    const befuddled = expectedMonsterDamage(goblin, h.state(A))
    const plain = expectedMonsterDamage(
      { ...goblin, flags: F_CLR(goblin.flags, MBEFUD) },
      h.state(A),
    )
    // 전제 — 혼동 피해가 0보다 크고 평소보다 작아야 1/3 감소가 관측된다.
    expect(befuddled).toBeGreaterThan(0)
    expect(befuddled).toBeLessThan(plain)
    expect(befuddled).toBe(Math.trunc(plain / 3))
    h.setNow(START_TICK + 1)
    combatRngScript.load([MONSTER_HIT, MISS])
    h.runCreatureTick()
    expect(combatRngScript.remaining()).toBe(0)
    expect(h.state(A).hpCurrent).toBe(hpBefore - befuddled)
  })

  it('은신 도둑 기습 처치 → 경험치가 공격자 스탯에 보이고 관찰자는 meleeObserved{died} → world:room', async () => {
    const h = harness({
      arenaCreatures: [monster(GOBLIN, '고블린', { hpmax: 10, hpcur: 10, experience: 500 })],
      seeds: [
        player(A, A_NAME, ARENA, {
          class: THIEF,
          level: 10,
          lastSeenTick: START_TICK,
          hidden: { until: START_TICK + 30 },
        }),
        player(B, B_NAME, ARENA, { lastSeenTick: START_TICK }),
      ],
      inventories: { [A]: [makeWeapon({ owner: { type: 'character', id: A } })] },
    })
    await h.enter(A)
    await h.enter(B)
    h.clearSent()
    const expBefore = h.live(A).experience

    // 굴림: 1d20 → mdice(1d4) → 도둑 mrand(20,35).
    // 결정성 전제 — 은신 기습 임계(thaco − armor/8 + 2)가 20 이하라 1d20 20은 명중이다.
    const { thaco } = h.state(A)
    expect(
      skillHitThreshold({ skill: 'backstab', thaco, armor: 0, hidden: true }),
    ).toBeLessThanOrEqual(20)
    combatRngScript.load([20, 4, 30])
    const events = send(h.wiring, { type: 'skill:melee', skill: 'backstab', target: '고블린' })
    expect(combatRngScript.remaining()).toBe(0)

    expect(types(events)).toEqual(['skill:meleeResult', 'character:stats', 'world:room'])
    expect(events[0]).toMatchObject({ succeeded: true, damage: 12, died: true })
    const stats = only(events, 'character:stats')
    expect(h.live(A).experience).toBeGreaterThan(expBefore)
    expect(stats.experience).toBe(h.live(A).experience)
    expect(h.live(A).hidden).toBeNull()
    expect(h.creatureIn(h.arena, GOBLIN)).toBeUndefined()

    const observed = h.eventsFor(B).filter((e) => e.type !== 'world:presence')
    expect(types(observed)).toEqual(['skill:meleeObserved', 'world:room'])
    expect(observed[0]).toMatchObject({
      skill: 'backstab',
      actor: { characterId: A, name: A_NAME },
      died: true,
    })
  })

  it('차기 직후 같은 연결의 근접 공격은 대기 거부 없이 통과한다(슬롯 독립)', async () => {
    const h = harness({
      arenaCreatures: [monster(GOBLIN, '고블린')],
      seeds: [player(A, A_NAME, ARENA, { class: BARBARIAN, lastSeenTick: START_TICK })],
    })
    await h.enter(A)
    h.clearSent()

    // 차기: 1d100 100은 실패(성공률 상한 85) — 굴림 1개.
    combatRngScript.load([100])
    const kicked = send(h.wiring, { type: 'skill:melee', skill: 'kick', target: '고블린' })
    expect(combatRngScript.remaining()).toBe(0)
    expect(kicked[0]).toMatchObject({ type: 'skill:meleeResult', succeeded: false })
    expect(h.state(A).nextKickAt).toBe(START_TICK + 2)

    // 근접 공격: 명중 굴림 빗맞음 1개 — 대기 거부(error)가 아니라 판정까지 간다.
    combatRngScript.load([MISS])
    const attacked = send(h.wiring, { type: 'combat:attack', target: '고블린' })
    expect(combatRngScript.remaining()).toBe(0)
    expect(types(attacked)).toEqual(['combat:attacked', 'character:stats'])
  })
})
