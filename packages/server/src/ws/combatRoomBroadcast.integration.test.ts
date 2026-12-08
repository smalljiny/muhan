import { describe, it, expect, vi } from 'vitest'
import type { ClientCommand, ServerEvent } from 'shared'

// 굴림 결정성 — wiring이 `defaultCombatRng`를 하드코딩하므로 그 export만 스크립트 큐로 바꾼다
// (`creatureTickLiveWorld.integration.test.ts`와 같은 문서화된 예외). 나머지 dice export는 실제 구현 그대로다.
vi.mock('../combat/dice.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../combat/dice.js')>()
  const { combatRngScript } = await import('./scriptedCombatRng.testutil.js')
  return { ...actual, defaultCombatRng: combatRngScript.rng }
})

import { combatRngScript } from './scriptedCombatRng.testutil.js'
import {
  ARENA,
  MISS,
  COUNTER_HIT,
  monster,
  player,
  only,
  useTrackedHarness,
} from './creatureTickLiveWorld.testutil.js'
import { createAttackHandler } from './handlers/attack.js'
import { normalizeHandlerEvents } from './router.js'

/**
 * 전투 결과 방 전파 — 두 세션 프로덕션 조립 통합 테스트(#186, 스펙 G2 tick·G5).
 *
 * `createLiveWorldWiring`이 만든 하나의 방 송신기(sendToRoom)를 통지기와 공격 핸들러가 쓰는지 확인한다. 같은
 * 방에 있지만 라운드에 참여하지 않은 세션도 tick 라운드 몬스터 사망 방 뷰를 받아야 하고, 공격 명령은 공격자
 * 외 점유자에게 관찰자 통지(`combat:observed`)와 사망 방 뷰를 이 순서로 보낸다.
 */

const A = 'char-a'
const B = 'char-b'

/** 하네스 생성 — afterEach가 송신 이벤트 전체의 와이어 스키마를 검사하고 굴림 큐를 비운다. */
const harness = useTrackedHarness()

describe('전투 결과 방 전파 — tick 라운드 몬스터 사망', () => {
  it('반격으로 몬스터가 죽으면 같은 방 비참여 세션도 그 몬스터가 빠진 world:room을 받는다', async () => {
    const m = monster(`${ARENA}:c0`, '고블린', { hpmax: 10, hpcur: 1, enemies: [A] })
    const h = harness({
      arenaCreatures: [m],
      seeds: [player(A, '갑돌', ARENA), player(B, '을순', ARENA)],
    })
    await h.enter(A)
    await h.enter(B)
    // 진입 seam의 presence(B 진입 시 A가 받는 world:presence)가 아래 정확한 목록 단언에 섞이지 않게 비운다.
    h.clearSent()

    // 굴림 예산 4: 몬스터 근접 A 빗맞음 1 + A 반격 명중 3(처치).
    combatRngScript.load([MISS, ...COUNTER_HIT])
    h.runCreatureTick()
    expect(combatRngScript.remaining()).toBe(0)

    // 비참여 점유자 B: 방 뷰 1건만 받는다(combat:round 없음 — 라운드 수신자 불변).
    const bEvents = h.eventsFor(B)
    expect(bEvents.map((e) => e.type)).toEqual(['world:room'])
    const bView = only(bEvents, 'world:room')
    expect(bView.roomId).toBe(ARENA)
    expect(bView.creatures.map((c) => c.instanceId)).not.toContain(m.instanceId)

    // 당사자 A: 기존과 같다.
    expect(h.eventsFor(A).map((e) => e.type)).toEqual([
      'combat:round',
      'character:stats',
      'world:room',
    ])
    expect(h.creatureIn(h.arena, m.instanceId)).toBeUndefined()
  })
})

describe('전투 결과 방 전파 — 공격 명령', () => {
  const attack: ClientCommand = { type: 'combat:attack', target: '고블린' }

  /** 프로덕션 조립(`wiring.attackDeps`)으로 만든 핸들러로 A가 공격한다. 반환은 라우터 규칙으로 정규화한다. */
  function attackAs(h: ReturnType<typeof harness>): readonly ServerEvent[] {
    const handler = createAttackHandler(h.wiring.attackDeps)
    return normalizeHandlerEvents(handler(attack, { accountId: `acct-${A}`, characterId: A }))
  }

  it('비사망 공격이면 같은 방 B가 combat:observed 1건만 받는다', async () => {
    const m = monster(`${ARENA}:c0`, '고블린')
    const h = harness({
      arenaCreatures: [m],
      seeds: [player(A, '갑돌', ARENA), player(B, '을순', ARENA)],
    })
    await h.enter(A)
    await h.enter(B)
    h.clearSent()

    // 굴림 예산 3: 오프너 명중·피해·크리(hp 1000이라 죽지 않는다).
    combatRngScript.load([...COUNTER_HIT])
    const returned = attackAs(h)
    expect(combatRngScript.remaining()).toBe(0)

    expect(returned.map((e) => e.type)).toEqual(['combat:attacked', 'character:stats'])
    const bEvents = h.eventsFor(B)
    expect(bEvents.map((e) => e.type)).toEqual(['combat:observed'])
    const observed = only(bEvents, 'combat:observed')
    expect(observed.attacker).toEqual({ characterId: A, name: '갑돌' })
    expect(observed).toMatchObject({ targetInstanceId: m.instanceId, died: false })
    // 공격자 A는 전송으로 아무것도 받지 않는다(반환으로만 받는다).
    expect(h.eventsFor(A)).toEqual([])
  })

  it('처치하면 B는 combat:observed → world:room 순으로 받고, A는 사망 방 뷰를 반환으로 한 번만 받는다', async () => {
    const m = monster(`${ARENA}:c0`, '고블린', { hpcur: 1 })
    const h = harness({
      arenaCreatures: [m],
      seeds: [player(A, '갑돌', ARENA), player(B, '을순', ARENA)],
    })
    await h.enter(A)
    await h.enter(B)
    h.clearSent()

    // 굴림 예산 3: 오프너 명중·피해·크리(hp 1이라 처치).
    combatRngScript.load([...COUNTER_HIT])
    const returned = attackAs(h)
    expect(combatRngScript.remaining()).toBe(0)

    const bEvents = h.eventsFor(B)
    expect(bEvents.map((e) => e.type)).toEqual(['combat:observed', 'world:room'])
    expect(only(bEvents, 'combat:observed')).toMatchObject({
      attacker: { characterId: A, name: '갑돌' },
      died: true,
    })
    expect(only(bEvents, 'world:room').creatures.map((c) => c.instanceId)).not.toContain(
      m.instanceId,
    )

    expect(h.eventsFor(A).filter((e) => e.type === 'world:room')).toHaveLength(0)
    expect(returned.filter((e) => e.type === 'world:room')).toHaveLength(1)
    expect(h.creatureIn(h.arena, m.instanceId)).toBeUndefined()
  })
})
