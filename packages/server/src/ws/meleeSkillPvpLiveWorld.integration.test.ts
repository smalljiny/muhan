import { describe, it, expect, vi } from 'vitest'
import type { ClientCommand, ServerEvent } from 'shared'

// 굴림 결정성 — wiring이 `defaultCombatRng`를 하드코딩하므로 그 export만 스크립트 큐로 바꾼다
// (`pvpLiveWorld.integration.test.ts`·`meleeSkillLiveWorld.integration.test.ts`와 같은 문서화된 예외).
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
  expectAllSentWireValid,
  player,
  useTrackedHarness,
  type HarnessOptions,
  type LiveWorldHarness,
} from './creatureTickLiveWorld.testutil.js'
import { BARBARIAN, FIGHTER, THIEF } from '../combat/constants.js'
import { playerSelfDice } from '../combat/attackStats.js'
import type { PlayerCombatState } from '../combat/playerState.js'
import {
  bashChance,
  kickChance,
  skillHitThreshold,
  type SkillTarget,
} from '../combat/meleeSkill.js'
import { skillAttacker } from './handlers/meleeSkillExecCommon.js'
import { makeWeapon, types } from './handlers/meleeSkillCreature.testutil.js'
import { CMD_ID } from './handlers/meleeSkill.testutil.js'
import { buildGameCommandDeps } from './commandRegistryDeps.js'
import type { LiveWorldWiring } from './liveWorldWiring.js'
import { createNoopChannelAdapter } from './noopChannelAdapter.js'
import { createPermissivePermissionAdapter } from './permissivePermissionAdapter.js'
import { createCommandRegistry, dispatch } from './router.js'
import { RNOKIL } from '../world/moveGates.js'
import { roomFlags } from '../world/roomFixtures.testutil.js'

/**
 * 직업 전투 기술 PvP 라이브 월드 통합 테스트(melee-attack-skills Story 9, G1·G3, D7·D16, OQ9).
 *
 * 프로덕션 조립(`createLiveWorldWiring`)의 deps를 plugin과 같은 `buildGameCommandDeps`로 라우터 레지스트리에
 * 연결하고 `dispatch`로 `skill:melee`를 보낸다. 세 계정 — A(공격자)·B(피해자, 둘 다 PCHAOS)·C(관찰자)가 대련장이
 * 아닌 같은 방에 있다. 사람 처치는 PvP 사망 seam(`firePvpDeath` → `notifyPlayerDeath{killerId}`)을 타고, 사망
 * 공지 `chat:notice{died}`의 처치자 이름이 공격자 이름이다(D16·OQ9). 굴림만 스크립트 큐다.
 */

const A = 'char-a'
const B = 'char-b'
const C = 'char-c'
const A_NAME = '임꺽정'
const B_NAME = '철수'
const C_NAME = '구경꾼'

const harness = useTrackedHarness()

async function enterArena(
  attacker: Parameters<typeof player>[3],
  options: Partial<HarnessOptions> & { readonly victimHp?: number } = {},
): Promise<LiveWorldHarness> {
  const { victimHp, ...rest } = options
  const seeds = [
    player(A, A_NAME, ARENA, { chaos: true, lastSeenTick: START_TICK, ...attacker }),
    player(B, B_NAME, ARENA, {
      chaos: true,
      lastSeenTick: START_TICK,
      ...(victimHp === undefined ? {} : { hpCurrent: victimHp }),
    }),
    player(C, C_NAME, ARENA, { lastSeenTick: START_TICK }),
  ]
  const h = harness({ ...rest, seeds })
  for (const seed of seeds) await h.enter(seed._id)
  h.clearSent()
  h.markDirty.mockClear()
  return h
}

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

const victimTarget = (victim: PlayerCombatState): SkillTarget => ({
  kind: 'player',
  level: victim.level,
  dexterity: victim.dexterity,
  flags: victim.flags,
})

const withoutNotices = (events: readonly ServerEvent[]) =>
  events.filter((event) => event.type !== 'chat:notice')
const noticesOf = (events: readonly ServerEvent[]) =>
  events.filter((event) => event.type === 'chat:notice')

describe('직업 전투 기술 라이브 월드 — 사람 대상', () => {
  it('권법가 차기 처치 → 소켓별 순서대로 통지하고 사망 공지의 처치자가 공격자 이름이다', async () => {
    const h = await enterArena({ class: BARBARIAN }, { victimHp: 1 })
    const state = h.state(A)
    const victim = h.state(B)
    // 결정성 전제 — 1d100 1은 성공, 1d20 20은 명중이다.
    expect(kickChance(skillAttacker(state), victimTarget(victim))).toBeGreaterThanOrEqual(1)
    expect(
      skillHitThreshold({ skill: 'kick', thaco: state.thaco, armor: victim.armor, hidden: false }),
    ).toBeLessThanOrEqual(20)
    const dice = playerSelfDice(state)
    const rolls = Array.from({ length: dice.ndice }, () => dice.sdice)

    // 굴림: 1d100 → 1d20 → mdice(자기).
    combatRngScript.load([1, 20, ...rolls])
    const events = send(h.wiring, {
      type: 'skill:melee',
      skill: 'kick',
      target: B_NAME,
      id: CMD_ID,
    })
    expect(combatRngScript.remaining()).toBe(0)

    // 사망 갈래는 모든 이벤트를 push한다 — 반환은 비어 있다.
    expect(events).toEqual([])
    expect(h.logger.error).not.toHaveBeenCalled()
    const forA = withoutNotices(h.eventsFor(A))
    expect(types(forA)).toEqual([
      'skill:meleeResult',
      'character:stats',
      'world:presence',
      'world:room',
    ])
    expect(forA[0]).toMatchObject({
      skill: 'kick',
      target: { kind: 'player', characterId: B, name: B_NAME },
      succeeded: true,
      died: true,
    })

    expect(types(h.eventsFor(B))).toEqual([
      'skill:meleeReceived',
      'chat:notice',
      'world:room',
      'inventory:snapshot',
      'character:stats',
    ])
    expect(h.eventsFor(B)[0]).toMatchObject({
      skill: 'kick',
      attacker: { characterId: A, name: A_NAME },
      died: true,
    })
    // OQ9 — 사망 공지의 처치자는 공격자 캐릭터 이름 리터럴이다.
    const notice = {
      type: 'chat:notice',
      notice: { kind: 'died', name: B_NAME, killer: { kind: 'player', name: '임꺽정' } },
    }
    expect(h.eventsFor(B)[1]).toEqual(notice)
    expect(h.eventsFor(B)[2]).toMatchObject({ roomId: REVIVE })
    expect(h.eventsFor(B)[3]).toMatchObject({ reason: 'death' })

    const forC = withoutNotices(h.eventsFor(C))
    expect(types(forC)).toEqual(['skill:meleeObserved', 'world:presence', 'world:room'])
    expect(forC[0]).toMatchObject({
      skill: 'kick',
      actor: { characterId: A, name: A_NAME },
      died: true,
    })
    // 관찰자·공격자도 같은 처치자 이름의 사망 공지를 받는다(전 서버 공지).
    expect(noticesOf(h.eventsFor(C))).toEqual([notice])
    expect(noticesOf(h.eventsFor(A))).toEqual([notice])

    expect(h.live(B).currentRoom).toBe(REVIVE)
    expect(h.arena.occupants.has(B)).toBe(false)
    expectAllSentWireValid(h)
  })

  it('검사 맹공 생존 → 피해자 체력이 준 character:stats를 받고 혼동이 남지 않는다', async () => {
    const h = await enterArena({ class: FIGHTER })
    const state = h.state(A)
    const victim = h.state(B)
    const hpBefore = victim.hpCurrent
    const flagsBefore = victim.flags
    const effectsBefore = structuredClone(h.live(B).statusEffects)
    expect(bashChance(skillAttacker(state), victimTarget(victim))).toBeGreaterThanOrEqual(1)
    expect(
      skillHitThreshold({ skill: 'bash', thaco: state.thaco, armor: victim.armor, hidden: false }),
    ).toBeLessThanOrEqual(20)
    const dice = playerSelfDice(state)
    const rolls = Array.from({ length: dice.ndice }, () => 1)
    // 맨손 `mdice*3`(최소 굴림) → 검사 하한 `max(trunc(hp/4), n)`(command8.c:636-660).
    const damage = Math.max(Math.trunc(hpBefore / 4), (dice.ndice + dice.pdice) * 3)
    // 전제 — 피해가 체력보다 작아 생존한다.
    expect(damage).toBeLessThan(hpBefore)

    // 굴림: 1d100 → 1d20 → 혼동 mrand(5,8)(버림) → mdice(자기, 최소) → 검사 1d100(≤ 50이면 ×3 없음).
    combatRngScript.load([1, 20, 5, ...rolls, 50])
    const events = send(h.wiring, { type: 'skill:melee', skill: 'bash', target: B_NAME })
    expect(combatRngScript.remaining()).toBe(0)

    expect(types(events)).toEqual(['skill:meleeResult', 'character:stats'])
    expect(events[0]).toMatchObject({ succeeded: true, damage, died: false })
    expect(types(h.eventsFor(B))).toEqual(['skill:meleeReceived', 'character:stats'])
    expect(h.eventsFor(B)[1]).toMatchObject({ hpCurrent: hpBefore - damage })
    expect(h.state(B).hpCurrent).toBe(hpBefore - damage)
    expect(h.live(B).hpCurrent).toBe(hpBefore - damage)
    // 사람에게는 혼동이 없다(OQ6) — 피해자 flags·상태이상이 그대로다.
    expect(h.state(B).flags).toBe(flagsBefore)
    expect(h.live(B).statusEffects).toEqual(effectsBefore)
    expect(types(h.eventsFor(C))).toEqual(['skill:meleeObserved'])
    expectAllSentWireValid(h)
  })

  it('안전지대 방에서 기습 → 공격자만 rule_rejected 원문을 받고 피해자·관찰자는 아무것도 받지 않는다', async () => {
    const h = await enterArena(
      { class: THIEF, hidden: { until: START_TICK + 30 } },
      {
        arenaFlags: roomFlags(RNOKIL),
        inventories: { [A]: [makeWeapon({ owner: { type: 'character', id: A } })] },
      },
    )
    const hpBefore = h.state(B).hpCurrent
    const attackAtBefore = h.state(A).nextAttackAt

    combatRngScript.load([])
    const events = send(h.wiring, {
      type: 'skill:melee',
      skill: 'backstab',
      target: B_NAME,
      id: CMD_ID,
    })

    expect(events).toEqual([
      {
        type: 'error',
        code: 'rule_rejected',
        message: '이 방에서는 싸울 수 없습니다.',
        correlationId: CMD_ID,
      },
    ])
    expect(h.eventsFor(B)).toEqual([])
    // 거부는 반환으로만 간다 — 공격자에게 push가 없다.
    expect(h.eventsFor(A)).toEqual([])
    expect(h.eventsFor(C)).toEqual([])
    expect(h.state(B).hpCurrent).toBe(hpBefore)
    // 사전 단계 거부 — 대기 소모·은신 해제가 없다.
    expect(h.state(A).nextAttackAt).toBe(attackAtBefore)
    expect(h.live(A).hidden).not.toBeNull()
  })
})
