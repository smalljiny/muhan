import { describe, it, expect, vi } from 'vitest'
import type { RoomNode } from 'shared'
import { createCombatRegistry } from '../combat/combatRegistry.js'
import { createLiveCharacterRegistry } from '../world/liveCharacterRegistry.js'
import type { MarkCharacterDirty } from '../world/markCharacterDirty.js'
import type { SendToRoom } from './roomBroadcast.js'
import type { UpDmgExpire } from './upDmgExpiry.js'
import { createUpDmgDeps, type UpDmgWiringParts } from './upDmgWiring.js'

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
