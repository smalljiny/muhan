import { afterEach, describe, it, expect, vi } from 'vitest'
import type { ServerEvent } from 'shared'

// 굴림 결정성 — wiring이 `defaultCombatRng`를 하드코딩하므로 그 export만 스크립트 큐로 바꾼다
// (`meleeSkillLiveWorld.integration.test.ts`·`meleeSkillPvpSocket.integration.test.ts`와 같은 문서화된 예외).
vi.mock('../combat/dice.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../combat/dice.js')>()
  const { combatRngScript } = await import('./scriptedCombatRng.testutil.js')
  return { ...actual, defaultCombatRng: combatRngScript.rng }
})

import { combatRngScript } from './scriptedCombatRng.testutil.js'
import { monster } from './creatureTickLiveWorld.testutil.js'
import { CLERIC, INVINCIBLE, MAGE } from '../combat/constants.js'
import { assemblePlayerCombatState } from '../combat/assemblePlayerCombatState.js'
import { composeCharacterFlags } from '../character/flags.js'
import { turnCooldownChance } from '../combat/turnCooldownSkill.js'
import { hasFlag } from '../world/door.js'
import { RNOKIL } from '../world/moveGates.js'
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
 * 직업 대기 공유 기술 실소켓 통합 테스트(turn-cooldown-skills Story 6, G1·G3, D13) — 실제 방 그래프를
 * `buildApp({ liveWorldDeps })`(plugin 조립: `buildGameCommandDeps`의 `turnCooldownSkill: wiring.attackDeps`)에
 * 싣고 WS 프레임의 Zod 파싱 → 세션 FSM → 라우터 → 핸들러 → plugin 송신(본인·관찰자 소켓)을 관통한다.
 * 시계는 하네스 고정 `now = 0`이고, 굴림만 스크립트 큐다(예산 초과·범위 밖·잔여를 모두 잡는다).
 */

/** 공격 방 — data/world 1번 방. 대상 몬스터를 진입 전에 방 그래프에 넣는다. */
const ROOM = 1
const A = 'char-turn-a'
const B = 'char-turn-b'
const A_NAME = '공격자'
const B_NAME = '구경꾼'
const GOBLIN = 'live:1:goblin'

const ofType = <T extends ServerEvent['type']>(events: readonly ServerEvent[], type: T) =>
  events.filter((e): e is Extract<ServerEvent, { type: T }> => e.type === type)

/** 1번 방에 고블린을 넣은 앱을 만든다(진입 전에 넣어야 world:room에 실린다). */
function appWithGoblin(accounts: readonly LiveAccount[], overrides = {}) {
  const { app, graph } = makeMultiAccountApp(accounts)
  const room = graph.get(ROOM)
  if (room === undefined) throw new Error('1번 방 없음')
  // 전제 — 몬스터 대상 기술이 막히지 않는 방이다.
  expect(hasFlag(room.flags, RNOKIL)).toBe(false)
  room.creatures.push(monster(GOBLIN, '고블린', overrides))
  return { app, room }
}

describe('직업 대기 공유 기술 skill:turnCooldown — 실소켓', () => {
  useLiveWorldTestEnv()
  afterEach(() => combatRngScript.reset())

  it('도술사 흡성대법 처치 → 본인 결과{died}·스탯(hp·경험치 증가)·world:room, 관찰자 observed{died} → world:room', async () => {
    const mage = liveAccount(A, A_NAME, { currentRoom: ROOM, class: MAGE })
    const watcher = liveAccount(B, B_NAME, { currentRoom: ROOM })
    const { app, room } = appWithGoblin([mage, watcher], {
      hpmax: 100,
      hpcur: 100,
      experience: 500,
    })
    await app.ready()
    const a = await enterAs(app, mage)
    const b = await enterAs(app, watcher)
    // 결정성 전제 — 1d100 1은 성공이다(성공률 ≥ 1). 피해 trunc((7+73)/4)*10 = 200 ≥ hp 100이라 처치다.
    const state = assemblePlayerCombatState(
      { character: mage.character, inventory: [] },
      composeCharacterFlags(mage.character, 0),
    )
    expect(state.level).toBe(7)
    expect(turnCooldownChance('absorb', state, 3)).toBeGreaterThanOrEqual(1)
    const before = ofType(a.events, 'character:stats').at(-1)
    if (before === undefined) throw new Error('진입 스탯 없음')
    const aMark = a.events.length
    const bMark = b.events.length

    // 굴림: 흡성대법은 첫 1d100 하나뿐이다(magic3.c:350).
    combatRngScript.load([1])
    a.ws.send(
      JSON.stringify({ type: 'skill:turnCooldown', skill: 'absorb', target: '고블린', id: 'a1' }),
    )
    const mine = () => a.events.slice(aMark).filter((e) => e.type !== 'world:presence')
    const theirs = () => b.events.slice(bMark).filter((e) => e.type !== 'world:presence')
    await waitFor(
      () =>
        mine().some((e) => e.type === 'world:room') &&
        theirs().some((e) => e.type === 'world:room'),
    )
    expect(combatRngScript.remaining()).toBe(0)

    expect(mine().map((e) => e.type)).toEqual([
      'skill:turnCooldownResult',
      'character:stats',
      'world:room',
    ])
    expect(mine()[0]).toEqual({
      type: 'skill:turnCooldownResult',
      skill: 'absorb',
      target: { instanceId: GOBLIN, name: '고블린' },
      outcome: 'damaged',
      damage: 200,
      died: true,
    })
    // 상태 이벤트라 correlationId가 없다(spec §3.2).
    // D7 — 본인 HP는 피해만큼 늘고 최대치 상한이 없다(magic3.c:379-382). 처치 경험치가 실린다.
    const stats = ofType(mine(), 'character:stats')[0]
    expect(stats?.hpCurrent).toBe(before.hpCurrent + 200)
    expect(stats?.experience).toBeGreaterThan(before.experience)
    expect(room.creatures.some((c) => c.instanceId === GOBLIN)).toBe(false)

    expect(theirs().map((e) => e.type)).toEqual(['skill:turnCooldownObserved', 'world:room'])
    expect(theirs()[0]).toEqual({
      type: 'skill:turnCooldownObserved',
      skill: 'absorb',
      actor: { characterId: A, name: A_NAME },
      target: { instanceId: GOBLIN, name: '고블린' },
      outcome: 'damaged',
      damage: 200,
      died: true,
    })
    expect(a.events.some((e) => e.type === 'error')).toBe(false)

    await shutdownApp(app, [a.ws, b.ws])
  })

  it('불제자 방혼술 비언데드 → error{rule_rejected, "죽은 괴물에게만 사용가능합니다."}', async () => {
    const cleric = liveAccount(A, A_NAME, { currentRoom: ROOM, class: CLERIC })
    // 전제 — MUNDED가 없는 몬스터(기본 플래그)다.
    const { app } = appWithGoblin([cleric])
    await app.ready()
    const s = await enterAs(app, cleric)

    // 사전 단계 거부라 굴림이 없다(magic3.c:189-191).
    combatRngScript.load([])
    s.ws.send(
      JSON.stringify({ type: 'skill:turnCooldown', skill: 'turn', target: '고블린', id: 'u1' }),
    )
    await waitFor(() => s.events.some((e) => e.type === 'error'))
    expect(combatRngScript.remaining()).toBe(0)
    expect(ofType(s.events, 'error')).toEqual([
      expect.objectContaining({
        code: 'rule_rejected',
        message: '죽은 괴물에게만 사용가능합니다.',
        correlationId: 'u1',
      }),
    ])
    expect(s.events.some((e) => e.type === 'skill:turnCooldownResult')).toBe(false)

    await shutdownApp(app, [s.ws])
  })

  it('대기 공유 — 무적 캐릭터가 혈도봉쇄 직후 독살포를 쓰면 남은 초 문구로 거부된다(LT_TURNS 하나)', async () => {
    const invincible = liveAccount(A, A_NAME, { currentRoom: ROOM, class: INVINCIBLE })
    const { app } = appWithGoblin([invincible])
    await app.ready()
    const s = await enterAs(app, invincible)

    // 혈도봉쇄: 1d100 100은 실패(성공률 상한 80, 무적은 포졸 +10 없음) — 굴림 1개, 대기 20 소모.
    combatRngScript.load([100])
    s.ws.send(
      JSON.stringify({
        type: 'skill:turnCooldown',
        skill: 'magic_stop',
        target: '고블린',
        id: 'm1',
      }),
    )
    await waitFor(() => ofType(s.events, 'skill:turnCooldownResult').length === 1)
    expect(combatRngScript.remaining()).toBe(0)
    expect(ofType(s.events, 'skill:turnCooldownResult')[0]).toMatchObject({
      skill: 'magic_stop',
      outcome: 'resisted',
      died: false,
    })

    // 같은 시각(now 0) 독살포 — 같은 슬롯이라 굴림 없이 남은 20초로 거부된다(misc.c:734-742).
    combatRngScript.load([])
    s.ws.send(
      JSON.stringify({
        type: 'skill:turnCooldown',
        skill: 'poison_mon',
        target: '고블린',
        id: 'p1',
      }),
    )
    await waitFor(() => s.events.some((e) => e.type === 'error'))
    expect(combatRngScript.remaining()).toBe(0)
    expect(ofType(s.events, 'error')).toEqual([
      expect.objectContaining({
        code: 'rule_rejected',
        message: '20초동안 기다리세요.',
        correlationId: 'p1',
      }),
    ])
    expect(ofType(s.events, 'skill:turnCooldownResult')).toHaveLength(1)

    await shutdownApp(app, [s.ws])
  })
})
