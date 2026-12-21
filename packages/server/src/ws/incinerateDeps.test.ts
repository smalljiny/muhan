import { describe, it, expect } from 'vitest'
import type { RoomNode } from 'shared'
import { makeBundle, makeCharacter, makeRoom } from './combatWiring.testutil.js'
import { createLiveWorldWiring } from './liveWorldWiring.js'
import { assembleIncinerateDeps } from './incinerateDeps.js'

/**
 * 태워 명령 의존 묶음 — 시전 deps와 아이템 명령 묶음의 인스턴스를 참조 그대로 싣고(liveWorldWiring 불변식 #3),
 * 대기 저장소만 조립마다 새로 만든다(스펙 §3.3·D7).
 */

function makeWiring() {
  const world = new Map<number, RoomNode>([[7, makeRoom(7)]])
  const h = makeBundle(world, makeCharacter('char-1', 7))
  return createLiveWorldWiring(h.bundle)
}

describe('assembleIncinerateDeps', () => {
  it('시전 deps의 굴림·벽시계를 참조 그대로 싣는다', () => {
    const { castDeps, itemDeps } = makeWiring()

    const deps = assembleIncinerateDeps(castDeps, itemDeps)

    expect(deps.rng).toBe(castDeps.rng)
    expect(deps.wallClockSec).toBe(castDeps.wallClockSec)
  })

  it('아이템 명령 묶음의 레지스트리·시계·리졸버·송신기·마킹을 참조 그대로 싣는다', () => {
    const { castDeps, itemDeps } = makeWiring()

    const deps = assembleIncinerateDeps(castDeps, itemDeps)

    expect(deps.liveRegistry).toBe(itemDeps.liveRegistry)
    expect(deps.resolveRoom).toBe(itemDeps.resolveRoom)
    expect(deps.now).toBe(itemDeps.now)
    expect(deps.logger).toBe(itemDeps.logger)
    expect(deps.resolveCharacterName).toBe(itemDeps.resolveCharacterName)
    expect(deps.resolveActorFlags).toBe(itemDeps.resolveActorFlags)
    expect(deps.sendToRoom).toBe(itemDeps.sendToRoom)
    expect(deps.releaseStealth).toBe(itemDeps.releaseStealth)
    expect(deps.markCharacterDirty).toBe(itemDeps.markCharacterDirty)
    expect(deps.markObjectDeleted).toBe(itemDeps.markObjectDeleted)
  })

  it('은신 해제는 시전 deps와도 같은 인스턴스다', () => {
    const { castDeps, itemDeps } = makeWiring()

    const deps = assembleIncinerateDeps(castDeps, itemDeps)

    expect(deps.releaseStealth).toBe(castDeps.releaseStealth)
  })

  it('대기 저장소는 조립마다 새 인스턴스이고 서로 기록을 나누지 않는다', () => {
    const { castDeps, itemDeps } = makeWiring()

    const first = assembleIncinerateDeps(castDeps, itemDeps)
    const second = assembleIncinerateDeps(castDeps, itemDeps)
    first.cooldowns.consume('char-1', 100, 2)

    expect(first.cooldowns).not.toBe(second.cooldowns)
    expect(first.cooldowns.remaining('char-1', 100)).toBe(2)
    expect(second.cooldowns.remaining('char-1', 100)).toBe(0)
  })

  it('정해진 필드만 싣는다', () => {
    const { castDeps, itemDeps } = makeWiring()

    const deps = assembleIncinerateDeps(castDeps, itemDeps)

    expect(Object.keys(deps).sort()).toEqual(
      [
        'rng',
        'wallClockSec',
        'liveRegistry',
        'resolveRoom',
        'now',
        'logger',
        'resolveCharacterName',
        'resolveActorFlags',
        'sendToRoom',
        'releaseStealth',
        'markCharacterDirty',
        'markObjectDeleted',
        'cooldowns',
      ].sort(),
    )
  })
})
