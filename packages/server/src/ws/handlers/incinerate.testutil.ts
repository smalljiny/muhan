import { vi } from 'vitest'
import type { Character } from 'shared'
import type { CombatRng } from '../../combat/dice.js'
import type { LiveCharacterRegistry } from '../../world/liveCharacterRegistry.js'
import type { MarkCharacterDirty } from '../../world/markCharacterDirty.js'
import { createHideCooldowns } from '../hideCooldowns.js'
import type { IncinerateHandlerDeps } from '../incinerateDeps.js'
import { NOW, setupItemHandler, type ItemHandlerSetupOptions } from './itemHandler.testutil.js'

/**
 * 태워 핸들러 테스트 공용 픽스처 — `setupItemHandler`(행위자·관찰자·감지 관찰자 방, 마킹 기록, 은신 해제 mock) 위에
 * 굴림·벽시계 seam과 새 대기 저장소를 더한다.
 *
 * - `calls`는 핸들러 register·캐릭터 마킹·툼스톤을 한 배열에 시간순으로 남긴다(마킹 순서 단언).
 * - `liveRegistry.register`는 핸들러의 교체만 센다 — 은신 해제 mock은 실 레지스트리를 직접 쓴다.
 * - 시계(`now`)는 `setNow`로 옮긴다. 기본 굴림·벽시계(1·0)는 행운이 걸리지 않는다((0 + 1) % 250 = 1).
 */

export interface IncinerateSetupOptions extends ItemHandlerSetupOptions {
  readonly rng?: CombatRng
  readonly wallClockSec?: number
}

export function setupIncinerate(options: IncinerateSetupOptions = {}) {
  const base = setupItemHandler(options)
  const { registry } = base
  const calls: string[] = []
  let now = NOW

  const register = vi.fn<LiveCharacterRegistry['register']>((entry) => {
    calls.push(`register:${entry.character._id}`)
    registry.register(entry)
  })
  const markCharacterDirty = vi.fn<MarkCharacterDirty>((id: string, character: Character) => {
    calls.push(`character:${id}`)
    base.deps.markCharacterDirty(id, character)
  })
  const markObjectDeleted = vi.fn((id: string) => {
    calls.push(`objectDeleted:${id}`)
    base.deps.markObjectDeleted(id)
  })
  const rng = vi.fn<CombatRng>(options.rng ?? (() => 1))
  const wallClockSec = vi.fn(() => options.wallClockSec ?? 0)

  const deps: IncinerateHandlerDeps = {
    liveRegistry: { get: (id) => registry.get(id), register },
    resolveRoom: base.deps.resolveRoom,
    now: () => now,
    logger: base.deps.logger,
    resolveCharacterName: base.deps.resolveCharacterName,
    resolveActorFlags: base.deps.resolveActorFlags,
    sendToRoom: base.deps.sendToRoom,
    releaseStealth: base.deps.releaseStealth,
    markCharacterDirty,
    markObjectDeleted,
    rng,
    wallClockSec,
    cooldowns: createHideCooldowns(),
  }
  const setNow = (value: number): void => {
    now = value
  }
  return {
    ...base,
    deps,
    calls,
    register,
    markCharacterDirty,
    markObjectDeleted,
    rng,
    wallClockSec,
    setNow,
  }
}
