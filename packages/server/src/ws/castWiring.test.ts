import { afterEach, describe, it, expect, vi } from 'vitest'
import { buildHarness, ARENA, player } from './creatureTickLiveWorld.testutil.js'
import { createCommandRegistry, dispatch } from './router.js'
import { createNoopChannelAdapter } from './noopChannelAdapter.js'
import { createPermissivePermissionAdapter } from './permissivePermissionAdapter.js'

/**
 * 시전 의존 조립(스펙 §3.3 조립·불변식 #3) — `castDeps`는 `attackDeps`의 seam 인스턴스를 그대로 공유한다.
 * 새 사망 seam·원장·오프너 수집기·전투 레지스트리를 만들면 근접과 주문의 처치 보상·적대 누적이 갈린다.
 * 신규 원재료는 일일 판정용 벽시계 `wallClockSec` 하나다(#232 D8).
 */

describe('createLiveWorldWiring — castDeps 파생(createCastDeps)', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('castDeps의 모든 seam이 attackDeps와 같은 참조다(새 인스턴스는 wallClockSec뿐)', () => {
    const { wiring } = buildHarness({ seeds: [player('char-a', '시전자', ARENA)] })
    const { castDeps, attackDeps } = wiring

    expect(Object.keys(castDeps).sort()).toEqual([...Object.keys(attackDeps), 'wallClockSec'].sort())
    for (const key of Object.keys(attackDeps) as Array<keyof typeof attackDeps>) {
      expect(castDeps[key], key).toBe(attackDeps[key])
    }
    expect(castDeps.combatRegistry).toBe(wiring.combatRegistry)
    expect(castDeps.markCharacterDirty).toBe(wiring.markCharacterDirty)
  })

  it('wallClockSec는 프로덕션 벽시계의 epoch 초(내림)다 — 단조 틱 now와 별개다', () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const ms = Date.UTC(2026, 11, 6, 14, 59, 59, 999)
    vi.setSystemTime(ms)
    const { wiring } = buildHarness({ seeds: [player('char-a', '시전자', ARENA)] })

    expect(wiring.castDeps.wallClockSec()).toBe(Math.floor(ms / 1000))
  })

  it('castDeps의 플레이어 id 리졸버는 wiring이 1회 만든 인스턴스다(#3)', () => {
    const { wiring } = buildHarness({ seeds: [player('char-a', '시전자', ARENA)] })

    expect(wiring.castDeps.resolveRoomPlayerById).toBeTypeOf('function')
    expect(wiring.castDeps.resolveRoomPlayerById).toBe(wiring.resolveRoomPlayerById)
    expect(wiring.castDeps.resolveRoomPlayerById).toBe(wiring.attackDeps.resolveRoomPlayerById)
  })
})

describe('createCommandRegistry — progress:cast 조건부 등록', () => {
  const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() }

  it('cast deps를 주입하면 progress:cast가 레지스트리에 등록된다', () => {
    const { wiring } = buildHarness({ seeds: [] })
    const registry = createCommandRegistry(createNoopChannelAdapter(logger), {
      cast: wiring.castDeps,
    })

    expect(registry.has('progress:cast')).toBe(true)
  })

  it('cast deps 미주입이면 progress:cast는 unknown_type으로 떨어진다', () => {
    const registry = createCommandRegistry(createNoopChannelAdapter(logger))

    const result = dispatch(
      registry,
      { type: 'progress:cast', spell: '삭풍' },
      { accountId: 'acct-1', characterId: 'char-1' },
      createPermissivePermissionAdapter(),
    )

    expect(result.outcome).toBe('rejected')
    expect(result.events[0]).toMatchObject({ type: 'error', code: 'unknown_type' })
  })
})
