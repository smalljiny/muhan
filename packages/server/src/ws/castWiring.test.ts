import { afterEach, describe, it, expect, vi } from 'vitest'
import { buildHarness, ARENA, player } from './creatureTickLiveWorld.testutil.js'
import { assembleItemUseDeps } from './itemUseDeps.js'
import { createLiveWorldWiring } from './liveWorldWiring.js'
import { makeBundle, makeRoom } from './liveWorldWiring.testutil.js'
import { createCommandRegistry, dispatch } from './router.js'
import { createNoopChannelAdapter } from './noopChannelAdapter.js'
import { createPermissivePermissionAdapter } from './permissivePermissionAdapter.js'

/**
 * 시전 의존 조립(스펙 §3.3 조립·불변식 #3) — `castDeps`는 `attackDeps`의 seam 인스턴스를 그대로 공유한다.
 * 새 사망 seam·원장·오프너 수집기·전투 레지스트리를 만들면 근접과 주문의 처치 보상·적대 누적이 갈린다.
 * 신규 원재료는 일일 판정용 벽시계 `wallClockSec`(#232 D8)와 주문 월드 묶음 `spellWorld`다.
 */

describe('createLiveWorldWiring — castDeps 파생(createCastDeps)', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('castDeps의 모든 seam이 attackDeps와 같은 참조다(더하는 필드는 wallClockSec·spellWorld뿐)', () => {
    const { wiring } = buildHarness({ seeds: [player('char-a', '시전자', ARENA)] })
    const { castDeps, attackDeps } = wiring

    expect(Object.keys(castDeps).sort()).toEqual(
      [...Object.keys(attackDeps), 'spellWorld', 'wallClockSec'].sort(),
    )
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

  it('spellWorld의 이동·물건 저장 표시는 이동 묶음·아이템 묶음과 같은 참조다(#3)', () => {
    const { wiring } = buildHarness({ seeds: [player('char-a', '시전자', ARENA)] })
    const { castDeps, itemDeps, moveDeps, readCooldowns } = wiring
    const itemUse = assembleItemUseDeps(castDeps, itemDeps, moveDeps.tryMoveDeps, readCooldowns)

    expect(castDeps.spellWorld.markObjectDirty).toBeTypeOf('function')
    expect(castDeps.spellWorld.markObjectDirty).toBe(itemDeps.markObjectDirty)
    expect(castDeps.spellWorld.relocate).toBe(moveDeps.tryMoveDeps)
    expect(itemUse.spellWorld).toBe(castDeps.spellWorld)
    expect(itemUse.relocate).toBe(castDeps.spellWorld.relocate)
    expect(itemUse.markObjectDirty).toBe(castDeps.spellWorld.markObjectDirty)
  })

  it('spellWorld.rooms()는 부를 때마다 월드 그래프의 방 전부를 돌려준다', () => {
    const first = makeRoom(7)
    const second = makeRoom(8)
    const worldGraph = new Map([first, second].map((room) => [room.roomId, room]))
    const { rooms } = createLiveWorldWiring(makeBundle(worldGraph).bundle).castDeps.spellWorld

    for (let call = 0; call < 2; call++) {
      const listed = [...rooms()]
      expect(listed).toHaveLength(2)
      expect(listed[0]).toBe(first)
      expect(listed[1]).toBe(second)
    }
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
