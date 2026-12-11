import { afterEach, describe, it, expect, vi } from 'vitest'

// 굴림 결정성 — `creatureTickLiveWorld.integration.test.ts`와 같은 문서화된 예외(defaultCombatRng export만 교체).
vi.mock('../combat/dice.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../combat/dice.js')>()
  const { combatRngScript } = await import('./scriptedCombatRng.testutil.js')
  return { ...actual, defaultCombatRng: combatRngScript.rng }
})

import { serverEventSchema, type ServerEvent } from 'shared'
import { combatRngScript } from './scriptedCombatRng.testutil.js'
import {
  ARENA,
  MISS,
  COUNTER_HIT,
  monster,
  player,
  buildHarness,
  expectAllSentWireValid,
  type LiveWorldHarness,
} from './creatureTickLiveWorld.testutil.js'
import { createCommandRegistry, dispatch, type DispatchResult } from './router.js'
import { createNoopChannelAdapter } from './noopChannelAdapter.js'
import { createPermissivePermissionAdapter } from './permissivePermissionAdapter.js'

/**
 * 금화 줍기 라이브 통합 테스트(#196 Story 10, spec G6 (a)) — 프로덕션 조립 경로(바인딩 슬롯 + worldRuntime +
 * wiring)에서 tick 반격 처치로 방 바닥에 떨어진 금화를, wiring이 조립한 `getDeps`로 등록한 `item:get` 명령으로
 * 줍는 흐름을 검증한다.
 *
 * 처치 굴림은 금화 드롭 통합 테스트(Story 5)와 같다: 몬스터 근접 빗맞음 1 + P 반격 명중 3(처치).
 * 재줍기 거부는 별도 `it`로 분리해 관찰자 스냅샷 단언 없이 `not-found`만 본다 — 방 아이템 제거가 빠지는
 * 회귀가 그 단언으로 실패하게 하기 위해서다.
 */

const P = 'char-p'
const Q = 'char-q'
const GOLD = 500
const START_GOLD = 100
const COIN_ID = `${ARENA}:c0:gold`
const COIN_NAME = `${GOLD}냥`
const NOT_FOUND = '그런건 여기 없어요.'

afterEach(() => {
  combatRngScript.reset()
})

/** 금화 가진 몬스터를 반격으로 처치해 방 바닥에 금화를 남긴 하네스를 만든다(P·Q 같은 방). */
async function killGoldCarrier(): Promise<LiveWorldHarness> {
  const m = monster(`${ARENA}:c0`, '고블린', { hpmax: 10, hpcur: 1, enemies: [P], gold: GOLD })
  const h = buildHarness({
    arenaCreatures: [m],
    seeds: [
      player(P, '갑돌', ARENA, { gold: START_GOLD }),
      player(Q, '을순', ARENA, { gold: START_GOLD }),
    ],
  })
  await h.enter(P)
  await h.enter(Q)

  // 굴림 예산 4: 몬스터 근접 P 빗맞음 1 + P 반격 명중 3(처치).
  combatRngScript.load([MISS, ...COUNTER_HIT])
  h.runCreatureTick()
  expect(combatRngScript.remaining()).toBe(0)
  expect(h.creatureIn(h.arena, m.instanceId)).toBeUndefined()
  expect(h.arena.items.map((i) => i.instanceId)).toContain(COIN_ID)
  h.clearSent()
  h.markDirty.mockClear()
  return h
}

/** wiring의 `getDeps`로 등록한 레지스트리에 `item:get{target:'동전'}`을 디스패치한다. */
function pickUp(h: LiveWorldHarness, characterId: string, id: string): DispatchResult {
  const logger = { info: vi.fn() }
  const registry = createCommandRegistry(createNoopChannelAdapter(logger), {
    get: h.wiring.getDeps,
  })
  return dispatch(
    registry,
    { type: 'item:get', target: '동전', id },
    { accountId: `acct-${characterId}`, characterId },
    createPermissivePermissionAdapter(),
  )
}

describe('금화 줍기 프로덕션 조립 — 처치 → 줍기', () => {
  it('첫 플레이어가 줍으면 gold가 value만큼 늘고 마킹 스냅샷이 같으며 관찰자는 item:observed → world:room을 받는다', async () => {
    const h = await killGoldCarrier()

    const result = pickUp(h, P, 'g1')

    // 본인 검사 — 반환은 정확히 [item:gotGold, character:stats, world:room] 순서이고 모든 이벤트가 와이어
    // 스키마를 통과한다.
    expect(result.outcome).toBe('handled')
    expect(result.events.map((e) => e.type)).toEqual([
      'item:gotGold',
      'character:stats',
      'world:room',
    ])
    for (const event of result.events) {
      expect(serverEventSchema.safeParse(event).success, JSON.stringify(event)).toBe(true)
    }
    expect(result.events[0]).toEqual({
      type: 'item:gotGold',
      name: COIN_NAME,
      amount: GOLD,
      gold: START_GOLD + GOLD,
    })
    // 스탯 스냅샷은 가산 뒤 금화를 싣는다(패널 금화의 단일 출처).
    const ownStats = result.events[1]
    expect(ownStats?.type === 'character:stats' ? ownStats.gold : null).toBe(START_GOLD + GOLD)
    const ownView = result.events[2]
    expect(ownView?.type === 'world:room' ? ownView.items : null).toEqual([])

    // 라이브 gold 증가 + 마킹 스냅샷 일치.
    expect(h.live(P).gold).toBe(START_GOLD + GOLD)
    expect(h.lastSaved(P)?.gold).toBe(START_GOLD + GOLD)
    expect(h.arena.items.map((i) => i.instanceId)).not.toContain(COIN_ID)

    // 관찰자 검사 — item:observed가 먼저, 이어서 금화가 빠진 world:room.
    const observed: ServerEvent[] = h.eventsFor(Q)
    expect(observed.map((e) => e.type)).toEqual(['item:observed', 'world:room'])
    expect(observed[0]).toEqual({
      type: 'item:observed',
      actor: { characterId: P, name: '갑돌' },
      action: 'get',
      itemNames: [COIN_NAME],
      containerName: null,
      amount: null,
      wearflag: null,
    })
    const observerView = observed[1]
    expect(observerView?.type === 'world:room' ? observerView.roomId : null).toBe(ARENA)
    expect(observerView?.type === 'world:room' ? observerView.items : null).toEqual([])

    // 줍는 사람에게는 방송하지 않는다(본인 이벤트는 반환으로만 나간다).
    expect(h.eventsFor(P)).toEqual([])
    expectAllSentWireValid(h)
  })

  it('첫 플레이어가 주운 뒤 두 번째 플레이어의 같은 명령은 not-found로 거부되고 그 gold는 불변이다', async () => {
    const h = await killGoldCarrier()
    pickUp(h, P, 'g1')

    const result = pickUp(h, Q, 'g2')

    expect(result.events).toEqual([
      { type: 'error', code: 'rule_rejected', message: NOT_FOUND, correlationId: 'g2' },
    ])
    expect(h.live(Q).gold).toBe(START_GOLD)
    expect(h.lastSaved(Q)).toBeUndefined()
  })
})
