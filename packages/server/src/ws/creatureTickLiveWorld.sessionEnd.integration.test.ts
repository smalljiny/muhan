import { describe, it, expect, vi } from 'vitest'

// 굴림 결정성 — `creatureTickLiveWorld.integration.test.ts`와 같은 문서화된 예외(defaultCombatRng export만 교체).
// 이 파일은 tick을 돌리지 않지만 하네스(`useTrackedHarness`)가 굴림 큐를 비우는 관례를 그대로 따른다.
vi.mock('../combat/dice.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../combat/dice.js')>()
  const { combatRngScript } = await import('./scriptedCombatRng.testutil.js')
  return { ...actual, defaultCombatRng: combatRngScript.rng }
})

import type { CreatureInstance } from 'shared'
import {
  ARENA,
  REVIVE,
  monster,
  player,
  useTrackedHarness,
  type LiveWorldHarness,
} from './creatureTickLiveWorld.testutil.js'
import { accumulateDamage, registerEnemy } from '../combat/enmity.js'
import { createConnectionContext } from './connection.js'
import { createResolveDisconnect } from './resolveDisconnect.js'
import {
  createSessionRegistry,
  type SessionRegistry,
  type TerminateCallback,
} from './sessionRegistry.js'

/**
 * 세션 종결(`release`) 시 모든 방의 몬스터에서 캐릭터의 적 항목·원장 항목이 지워진다 — 프로덕션 조립 경로(스펙 G2c).
 *
 * `buildHarness` → `createLiveWorldWiring`이 만든 `lifecyclePort`와 공격 핸들러의 원장 라우터
 * (`wiring.attackDeps.ledgers`)를 그대로 쓴다. 정리 규칙 자체는 `combat/clearCharacterEnmity.test.ts`가 고정한다.
 *
 * 범위: (b) 축출·(c) grace 재접속은 테스트가 직접 만든 세션 레지스트리와 `createResolveDisconnect`로 `release`
 * 도달 여부를 재현한다 — `plugin.ts` 소켓 경로 전체(인증·프레임·teardown)는 지나지 않는다. 실제 소켓 경로의
 * 축출 → 정리는 `ws/pluginLiveWorld.test.ts`가 적 목록 기준으로 1건 확인한다.
 */

const P = 'char-p'
const ACCOUNT = `acct-${P}`
/** 두 몬스터 원장에 누적한 피해 — 정리되지 않았으면 그대로 보인다. */
const DAMAGE_X = 10
const DAMAGE_Y = 6

const harness = useTrackedHarness()

interface Scene {
  readonly h: LiveWorldHarness
  readonly x: CreatureInstance
  readonly y: CreatureInstance
}

/** ARENA 몬스터 X, REVIVE 방 몬스터 Y. p가 진입한 뒤 두 몬스터 모두 p를 적으로 기억하고 원장에 피해가 있다. */
async function setupScene(): Promise<Scene> {
  const x = monster(`${ARENA}:c0`, '오크')
  const y = monster(`${REVIVE}:c0`, '들쥐')
  const h = harness({
    arenaCreatures: [x],
    reviveCreatures: [y],
    seeds: [player(P, '갑돌', ARENA)],
  })
  await h.enter(P)
  const ledgers = h.wiring.attackDeps.ledgers
  registerEnemy(x, P)
  registerEnemy(y, P)
  accumulateDamage(ledgers.for(x.instanceId), P, DAMAGE_X)
  accumulateDamage(ledgers.for(y.instanceId), P, DAMAGE_Y)
  return { h, x, y }
}

/** 두 몬스터에서 p가 적 목록·원장 모두에서 빠졌다(p만 기여했으므로 원장 자체가 라우터에서 지워진다). */
function expectCleared({ h, x, y }: Scene): void {
  const ledgers = h.wiring.attackDeps.ledgers
  expect(x.enemies).not.toContain(P)
  expect(y.enemies).not.toContain(P)
  expect(ledgers.has(x.instanceId)).toBe(false)
  expect(ledgers.has(y.instanceId)).toBe(false)
}

/** 테스트가 직접 만든 세션 레지스트리 — 종결 콜백은 plugin.ts와 같은 `createResolveDisconnect`로 수명 포트에 잇는다. */
function sessionRegistryFor(h: LiveWorldHarness): {
  registry: SessionRegistry
  terminate: ReturnType<typeof vi.fn<TerminateCallback>>
} {
  const registry = createSessionRegistry({ clearTimeoutFn: () => {} })
  const resolve = createResolveDisconnect({
    registry,
    port: h.wiring.lifecyclePort,
    teardown: () => {},
    logPortFailure: (err) => {
      throw err
    },
    clearTimeoutFn: () => {},
  })
  return { registry, terminate: vi.fn<TerminateCallback>(resolve) }
}

describe('세션 종결 시 전 방 몬스터의 적대 정리 — 프로덕션 조립 경로(G2c)', () => {
  it('grace 만료로 세션이 끝나면 두 방 몬스터의 적 목록과 원장에서 그 캐릭터가 빠진다', async () => {
    const scene = await setupScene()

    scene.h.wiring.lifecyclePort.onSessionEnd({
      accountId: ACCOUNT,
      characterId: P,
      reason: 'graceExpired',
    })

    expectCleared(scene)
    expect(scene.h.logger.error).not.toHaveBeenCalled()
  })

  it('같은 캐릭터의 새 로그인이 기존 세션을 축출해도 정리된다(테스트 세션 레지스트리로 재현 — 소켓 경로 밖)', async () => {
    const scene = await setupScene()
    const { registry, terminate } = sessionRegistryFor(scene.h)
    registry.register(P, ACCOUNT, createConnectionContext(), terminate)

    registry.register(P, ACCOUNT, createConnectionContext(), terminate)

    expect(terminate).toHaveBeenCalledTimes(1)
    expect(terminate.mock.calls[0]?.[1]).toBe('evictedByNewLogin')
    expectCleared(scene)
  })

  it('grace 안에 재접속하면 release에 닿지 않아 적 목록과 원장이 유지된다(테스트 세션 레지스트리로 재현 — 소켓 경로 밖)', async () => {
    const { h, x, y } = await setupScene()
    const { registry, terminate } = sessionRegistryFor(h)
    const live = registry.register(P, ACCOUNT, createConnectionContext(), terminate)
    const dead = registry.markLinkDead(live, () => 0 as unknown as NodeJS.Timeout)
    if (dead === null) throw new Error('link-dead 전이 실패')

    expect(registry.rebind(dead, createConnectionContext())).not.toBeNull()
    await h.enter(P) // 멱등 place — 재접속 진입

    expect(terminate).not.toHaveBeenCalled()
    expect(x.enemies).toContain(P)
    expect(y.enemies).toContain(P)
    const ledgers = h.wiring.attackDeps.ledgers
    expect(ledgers.for(x.instanceId).get(P)).toBe(DAMAGE_X)
    expect(ledgers.for(y.instanceId).get(P)).toBe(DAMAGE_Y)
  })

  it('정리가 던져도 점유 해제·라이브 엔트리 제거·전투상태 제거는 실행되고 로그 1건이 남는다', async () => {
    const { h, x, y } = await setupScene()
    const broken = new Error('손상된 enemies')
    Object.defineProperty(x, 'enemies', {
      get() {
        throw broken
      },
    })

    h.wiring.lifecyclePort.onSessionEnd({
      accountId: ACCOUNT,
      characterId: P,
      reason: 'graceExpired',
    })

    expect(h.arena.occupants.has(P)).toBe(false)
    expect(() => h.live(P)).toThrow('라이브 엔트리 없음')
    expect(h.wiring.combatRegistry.get(P)).toBeUndefined()
    expect(h.logger.error).toHaveBeenCalledTimes(1)
    expect(h.logger.error).toHaveBeenCalledWith(
      expect.objectContaining({ err: broken, step: 'clearCharacterEnmity', characterId: P }),
      expect.any(String),
    )
    // 방 하나에 속하지 않는 정리라 roomId를 싣지 않는다.
    expect(h.logger.error.mock.calls[0]?.[0]).not.toHaveProperty('roomId')
    // 격리 단위는 정리 함수 호출 전체다 — 손상 몬스터(ARENA) 뒤에 순회하는 방은 이번 종결에서 정리되지 않는다.
    expect(y.enemies).toContain(P)
  })
})
