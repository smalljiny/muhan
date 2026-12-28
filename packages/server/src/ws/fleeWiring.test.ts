import { describe, it, expect, vi } from 'vitest'
import { buildHarness, ARENA, player } from './creatureTickLiveWorld.testutil.js'
import { createCommandRegistry, dispatch } from './router.js'
import { createNoopChannelAdapter } from './noopChannelAdapter.js'
import { createPermissivePermissionAdapter } from './permissivePermissionAdapter.js'
import { createFleeDeps } from './fleeWiring.js'

/**
 * 도망 의존 조립(P11·불변식 #3) — `fleeDeps`는 이동·공격 의존의 인스턴스를 그대로 싣는다. 새 굴림·시계·
 * 레지스트리·마킹을 만들면 도망과 공격·이동이 서로 다른 라이브 상태를 보게 된다.
 */

const FLEE_DEPS_KEYS = [
  'combatRegistry',
  'currentHour',
  'liveRegistry',
  'markCharacterDirty',
  'now',
  'releaseStealth',
  'resolveActorFlags',
  'resolveCharacterName',
  'resolveKnownRoom',
  'resolveSightTraits',
  'rng',
  'tryMoveDeps',
]

describe('createFleeDeps', () => {
  it('키 집합이 정확히 도망 seam 12개다', () => {
    const { wiring } = buildHarness({ seeds: [player('char-a', '도망자', ARENA)] })

    expect(Object.keys(createFleeDeps(wiring.moveDeps, wiring.attackDeps)).sort()).toEqual(
      FLEE_DEPS_KEYS,
    )
  })

  it('각 필드가 이동·공격 의존의 같은 참조다(rng는 attackDeps, tryMoveDeps는 moveDeps)', () => {
    const { wiring } = buildHarness({ seeds: [player('char-a', '도망자', ARENA)] })
    const { moveDeps, attackDeps } = wiring
    const deps = createFleeDeps(moveDeps, attackDeps)

    expect(deps.liveRegistry).toBe(attackDeps.liveRegistry)
    expect(deps.combatRegistry).toBe(attackDeps.combatRegistry)
    expect(deps.combatRegistry).toBe(wiring.combatRegistry)
    expect(deps.tryMoveDeps).toBe(moveDeps.tryMoveDeps)
    expect(deps.rng).toBe(attackDeps.rng)
    expect(deps.now).toBe(moveDeps.now)
    expect(deps.markCharacterDirty).toBe(moveDeps.markCharacterDirty)
    expect(deps.markCharacterDirty).toBe(wiring.markCharacterDirty)
    expect(deps.resolveCharacterName).toBe(moveDeps.resolveCharacterName)
    expect(deps.resolveActorFlags).toBe(moveDeps.resolveActorFlags)
    expect(deps.releaseStealth).toBe(attackDeps.releaseStealth)
  })

  it('라이브 조립의 fleeDeps가 createFleeDeps 산출과 같은 참조 집합이다', () => {
    const { wiring } = buildHarness({ seeds: [player('char-a', '도망자', ARENA)] })
    const expected = createFleeDeps(wiring.moveDeps, wiring.attackDeps)

    expect(Object.keys(wiring.fleeDeps).sort()).toEqual(FLEE_DEPS_KEYS)
    for (const key of FLEE_DEPS_KEYS as Array<keyof typeof expected>) {
      expect(wiring.fleeDeps[key], key).toBe(expected[key])
    }
  })
})

describe('createCommandRegistry — combat:flee 조건부 등록', () => {
  const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() }

  it('flee deps를 주입하면 combat:flee가 레지스트리에 등록된다', () => {
    const { wiring } = buildHarness({ seeds: [] })
    const registry = createCommandRegistry(createNoopChannelAdapter(logger), {
      flee: wiring.fleeDeps,
    })

    expect(registry.has('combat:flee')).toBe(true)
  })

  it('flee deps 미주입이면 combat:flee는 unknown_type으로 떨어진다', () => {
    const registry = createCommandRegistry(createNoopChannelAdapter(logger))

    expect(registry.has('combat:flee')).toBe(false)
    const result = dispatch(
      registry,
      { type: 'combat:flee' },
      { accountId: 'acct-1', characterId: 'char-1' },
      createPermissivePermissionAdapter(),
    )
    expect(result.events[0]).toMatchObject({ type: 'error', code: 'unknown_type' })
  })
})
