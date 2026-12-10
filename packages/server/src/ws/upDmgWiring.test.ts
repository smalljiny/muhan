import { describe, it, expect, vi } from 'vitest'
import type { RoomNode, ServerEvent } from 'shared'
import { createCombatRegistry } from '../combat/combatRegistry.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { createLiveCharacterRegistry } from '../world/liveCharacterRegistry.js'
import type { MarkCharacterDirty } from '../world/markCharacterDirty.js'
import type { UpDmgExpiryHandler } from '../world/upDmgExpiryBinding.js'
import type { SendToRoom } from './roomBroadcast.js'
import type { UpDmgExpire } from './upDmgExpiry.js'
import {
  assembleUpDmg,
  createUpDmgDeps,
  type UpDmgAssemblyBundle,
  type UpDmgAssemblyParts,
  type UpDmgWiringParts,
} from './upDmgWiring.js'

/**
 * 잠력격발 조립(#249, 불변식 #3) — 굴림 seam만 새로 1회 만들고, 만료 정리 루틴은 만료 슬롯과 **같은 참조**
 * (`LiveWorldWiring.upDmgExpiry`)를, 나머지는 부품으로 받은 기존 인스턴스를 그대로 싣는다(D21).
 */

function makeParts(): UpDmgWiringParts {
  return {
    liveRegistry: createLiveCharacterRegistry(),
    combatRegistry: createCombatRegistry(),
    markCharacterDirty: vi.fn<MarkCharacterDirty>(),
    now: () => 500,
    resolveRoom: (_id: string): RoomNode | undefined => undefined,
    resolveCharacterName: (_id: string) => '가람',
    sendToRoom: vi.fn<SendToRoom>(),
    resolveActorFlags: (_id: string) => '',
    upDmgExpiry: vi.fn<UpDmgExpire>(() => 'none'),
    mrand: vi.fn((_a: number, _b: number) => 42),
    logger: { error: vi.fn() },
  }
}

describe('createUpDmgDeps', () => {
  it('부품의 기존 인스턴스와 만료 정리 루틴을 같은 참조로 싣는다', () => {
    const parts = makeParts()

    const deps = createUpDmgDeps(parts)

    expect(deps.upDmgExpiry).toBe(parts.upDmgExpiry)
    expect(deps.liveRegistry).toBe(parts.liveRegistry)
    expect(deps.combatRegistry).toBe(parts.combatRegistry)
    expect(deps.markCharacterDirty).toBe(parts.markCharacterDirty)
    expect(deps.now).toBe(parts.now)
    expect(deps.resolveRoom).toBe(parts.resolveRoom)
    expect(deps.resolveCharacterName).toBe(parts.resolveCharacterName)
    expect(deps.sendToRoom).toBe(parts.sendToRoom)
    expect(deps.resolveActorFlags).toBe(parts.resolveActorFlags)
    expect(deps.logger).toBe(parts.logger)
  })

  it('upDmgRng는 생성 시 굴리지 않고 호출마다 부품의 mrand(1, 100)를 1회 부른다', () => {
    const parts = makeParts()

    const deps = createUpDmgDeps(parts)

    expect(parts.mrand).not.toHaveBeenCalled()
    expect(deps.upDmgRng()).toBe(42)
    expect(parts.mrand).toHaveBeenCalledTimes(1)
    expect(parts.mrand).toHaveBeenCalledWith(1, 100)
  })
})

describe('assembleUpDmg', () => {
  const NOW = 2000

  function makeAssembly(bind?: (handler: UpDmgExpiryHandler) => void) {
    const liveRegistry = createLiveCharacterRegistry()
    const sendToCharacter = vi.fn<(characterId: string, event: ServerEvent) => void>()
    const bundle: UpDmgAssemblyBundle = {
      liveRegistry,
      now: () => NOW,
      logger: { warn: vi.fn(), error: vi.fn() },
      ...(bind !== undefined && { bindUpDmgExpiry: bind }),
    }
    const parts: UpDmgAssemblyParts = {
      combatRegistry: createCombatRegistry(),
      markCharacterDirty: vi.fn<MarkCharacterDirty>(),
      sendToCharacter,
      resolveRoom: (_id: string): RoomNode | undefined => undefined,
      resolveCharacterName: (_id: string) => '가람',
      sendToRoom: vi.fn<SendToRoom>(),
      resolveActorFlags: (_id: string) => '',
      mrand: vi.fn((_a: number, _b: number) => 42),
    }
    return { bundle, parts, liveRegistry, sendToCharacter }
  }

  it('만료 정리 루틴을 1회 만들어 명령 deps와 같은 참조로 싣는다(D21)', () => {
    const { bundle, parts } = makeAssembly()

    const assembly = assembleUpDmg(bundle, parts)

    expect(assembly.upDmgExpiry).toBeTypeOf('function')
    expect(assembly.upDmgDeps.upDmgExpiry).toBe(assembly.upDmgExpiry)
    expect(assembly.upDmgDeps.liveRegistry).toBe(bundle.liveRegistry)
    expect(assembly.upDmgDeps.combatRegistry).toBe(parts.combatRegistry)
    expect(assembly.upDmgDeps.now).toBe(bundle.now)
    expect(assembly.upDmgDeps.resolveActorFlags).toBe(parts.resolveActorFlags)
  })

  it('bindUpDmgExpiry에 만료 슬롯 처리기를 정확히 1회 꽂고, 처리기는 노출된 루틴과 같은 레지스트리·전송으로 정리한다', () => {
    const bind = vi.fn<(handler: UpDmgExpiryHandler) => void>()
    const { bundle, parts, liveRegistry, sendToCharacter } = makeAssembly(bind)
    liveRegistry.register({
      character: makeCharacter({ _id: 'char-1', upDmg: { until: NOW - 1, readyAt: NOW + 100 } }),
      inventory: [],
    })

    const assembly = assembleUpDmg(bundle, parts)
    const handler = bind.mock.calls[0]?.[0]
    if (handler === undefined) throw new Error('처리기가 꽂히지 않았다')
    handler(NOW)

    expect(bind).toHaveBeenCalledTimes(1)
    expect(liveRegistry.get('char-1')?.character.upDmg).toEqual({ until: null, readyAt: NOW + 100 })
    expect(sendToCharacter.mock.calls.map(([, event]) => event.type)).toEqual([
      'combat:upDmgExpired',
      'character:stats',
    ])
    expect(assembly.upDmgExpiry('char-1', NOW)).toBe('none')
  })

  it('bindUpDmgExpiry가 없어도 던지지 않는다', () => {
    const { bundle, parts } = makeAssembly()

    expect(() => assembleUpDmg(bundle, parts)).not.toThrow()
  })
})
