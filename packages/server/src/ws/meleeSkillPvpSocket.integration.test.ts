import { describe, it, expect, vi } from 'vitest'
import type { ServerEvent } from 'shared'

// 굴림 결정성 — wiring이 `defaultCombatRng`를 하드코딩하므로 그 export만 스크립트 큐로 바꾼다
// (`pvpLiveWorld.integration.test.ts`·`meleeSkillPvpLiveWorld.integration.test.ts`와 같은 문서화된 예외).
vi.mock('../combat/dice.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../combat/dice.js')>()
  const { combatRngScript } = await import('./scriptedCombatRng.testutil.js')
  return { ...actual, defaultCombatRng: combatRngScript.rng }
})

import { combatRngScript } from './scriptedCombatRng.testutil.js'
import { BARBARIAN } from '../combat/constants.js'
import { assemblePlayerCombatState } from '../combat/assemblePlayerCombatState.js'
import { playerSelfDice } from '../combat/attackStats.js'
import { kickChance, skillHitThreshold } from '../combat/meleeSkill.js'
import { composeCharacterFlags } from '../character/flags.js'
import { hasFlag } from '../world/door.js'
import { RNOKIL, RSUVIV } from '../world/moveGates.js'
import { skillAttacker } from './handlers/meleeSkillExecCommon.js'
import { waitFor } from './wsTestClient.testutil.js'
import {
  enterAs,
  liveAccount,
  makeMultiAccountApp,
  shutdownApp,
  useLiveWorldTestEnv,
  type LiveAccount,
} from './multiAccountLiveWorld.testutil.js'

/*
 * 직업 전투 기술 PvP 실소켓 통합 테스트(melee-attack-skills Story 9, D16·OQ9) — 실제 방 그래프를
 * `buildApp({ liveWorldDeps })`(plugin 조립: 라우터 `skill:melee` 등록)에 싣고 계정 둘의 WS 소켓으로 관통한다.
 * 클라이언트 프레임의 Zod 파싱 → 세션 FSM → 라우터 → 사전 단계·사람 실행 → plugin 송신 경로를 확인한다. 상세한
 * 수신자별 순서·관찰자 공지는 boot 순서 하네스 테스트(`meleeSkillPvpLiveWorld.integration.test.ts`)가 맡는다.
 * 굴림만 스크립트 큐다(차기 성공·명중·자기 주사위).
 */

/** 공격 방 — data/world 1번 방(안전지대·대련장 아님을 전제로 단언한다). */
const ROOM = 1
const A = 'char-skill-a'
const B = 'char-skill-b'
const A_NAME = '임꺽정'
const B_NAME = '철수'

const attackerAccount = (): LiveAccount =>
  liveAccount(A, A_NAME, { currentRoom: ROOM, class: BARBARIAN, chaos: true })
const victimAccount = (): LiveAccount =>
  liveAccount(B, B_NAME, { currentRoom: ROOM, chaos: true, hpCurrent: 1 })

const ofType = <T extends ServerEvent['type']>(events: readonly ServerEvent[], type: T) =>
  events.filter((e): e is Extract<ServerEvent, { type: T }> => e.type === type)

describe('직업 전투 기술 skill:melee — 실소켓 사람 대상', () => {
  useLiveWorldTestEnv()

  it('권법가 차기 처치 → 공격자 meleeResult{died}, 피해자 meleeReceived{died}와 처치자 이름 사망 공지', async () => {
    const attacker = attackerAccount()
    const victim = victimAccount()
    const { app, graph } = makeMultiAccountApp([attacker, victim])
    const room = graph.get(ROOM)
    // 전제 — PvP가 허용되는 방이어야 한다.
    expect(room).toBeDefined()
    expect(hasFlag(room?.flags ?? [], RNOKIL)).toBe(false)
    expect(hasFlag(room?.flags ?? [], RSUVIV)).toBe(false)
    await app.ready()
    const a = await enterAs(app, attacker)
    const b = await enterAs(app, victim)

    // 결정성 전제 — 1d100 1은 성공, 1d20 20은 명중이다(시계 0, 맨손 문서 값).
    const stateOf = (c: LiveAccount) =>
      assemblePlayerCombatState(
        { character: c.character, inventory: [] },
        composeCharacterFlags(c.character, 0),
      )
    const aState = stateOf(attacker)
    const bState = stateOf(victim)
    expect(
      kickChance(skillAttacker(aState), {
        kind: 'player',
        level: bState.level,
        dexterity: bState.dexterity,
        flags: bState.flags,
      }),
    ).toBeGreaterThanOrEqual(1)
    expect(
      skillHitThreshold({ skill: 'kick', thaco: aState.thaco, armor: bState.armor, hidden: false }),
    ).toBeLessThanOrEqual(20)
    const dice = playerSelfDice(aState)

    // 굴림: 1d100 → 1d20 → mdice(자기).
    combatRngScript.load([1, 20, ...Array.from({ length: dice.ndice }, () => dice.sdice)])
    a.ws.send(JSON.stringify({ type: 'skill:melee', skill: 'kick', target: B_NAME, id: 'k1' }))

    await waitFor(
      () =>
        ofType(a.events, 'skill:meleeResult').length === 1 &&
        ofType(b.events, 'skill:meleeReceived').length === 1 &&
        ofType(b.events, 'chat:notice').length === 1,
    )
    expect(combatRngScript.remaining()).toBe(0)
    expect(ofType(a.events, 'skill:meleeResult')[0]).toMatchObject({
      skill: 'kick',
      target: { kind: 'player', characterId: B, name: B_NAME },
      succeeded: true,
      died: true,
    })
    expect(ofType(b.events, 'skill:meleeReceived')[0]).toMatchObject({
      skill: 'kick',
      attacker: { characterId: A, name: A_NAME },
      died: true,
    })
    // OQ9 — 처치자는 공격자 캐릭터 이름 리터럴이다.
    expect(ofType(b.events, 'chat:notice')[0]).toEqual({
      type: 'chat:notice',
      notice: { kind: 'died', name: B_NAME, killer: { kind: 'player', name: '임꺽정' } },
    })
    expect(a.events.some((e) => e.type === 'error')).toBe(false)

    await shutdownApp(app, [a.ws, b.ws])
  })
})
