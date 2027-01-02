import { describe, it, expect } from 'vitest'
import type { RoomNode } from 'shared'
import { makeBundle, makeCharacter, makeRoom } from './combatWiring.testutil.js'
import { createLiveWorldWiring } from './liveWorldWiring.js'
import { assembleGiveDeps } from './giveDeps.js'

/**
 * 줘 명령 의존 묶음 — 시전 deps와 아이템 명령 묶음의 인스턴스를 참조 그대로 싣는다(스펙 §3.3·D11,
 * liveWorldWiring 불변식 #3). 금화 핸들러(Story 4)가 쓸 seam도 같은 묶음에 있다.
 */

function makeWiring() {
  const world = new Map<number, RoomNode>([[7, makeRoom(7)]])
  const h = makeBundle(world, makeCharacter('char-1', 7))
  return createLiveWorldWiring(h.bundle)
}

describe('assembleGiveDeps', () => {
  it('시전 deps의 리졸버·송신기를 참조 그대로 싣는다', () => {
    const { castDeps, itemDeps } = makeWiring()

    const deps = assembleGiveDeps(castDeps, itemDeps)

    expect(deps.resolveRoomPlayer).toBe(castDeps.resolveRoomPlayer)
    expect(deps.resolveRoomCreature).toBe(castDeps.resolveRoomCreature)
    expect(deps.sendToCharacter).toBe(castDeps.sendToCharacter)
  })

  it('아이템 명령 묶음의 레지스트리·시계·마킹·방 뷰 입력을 참조 그대로 싣는다', () => {
    const { castDeps, itemDeps } = makeWiring()

    const deps = assembleGiveDeps(castDeps, itemDeps)

    expect(deps.liveRegistry).toBe(itemDeps.liveRegistry)
    expect(deps.resolveRoom).toBe(itemDeps.resolveRoom)
    expect(deps.now).toBe(itemDeps.now)
    expect(deps.logger).toBe(itemDeps.logger)
    expect(deps.resolveCharacterName).toBe(itemDeps.resolveCharacterName)
    expect(deps.resolveActorFlags).toBe(itemDeps.resolveActorFlags)
    expect(deps.resolveSightTraits).toBe(itemDeps.resolveSightTraits)
    expect(deps.currentHour).toBe(itemDeps.currentHour)
    expect(deps.sendToRoom).toBe(itemDeps.sendToRoom)
    expect(deps.releaseStealth).toBe(itemDeps.releaseStealth)
    expect(deps.markObjectDirty).toBe(itemDeps.markObjectDirty)
    // 금화(Story 4) — 더하는 쪽 일반 seam과 빠지는 쪽 꼬리 이동 seam(D8).
    expect(deps.markCharacterDirty).toBe(itemDeps.markCharacterDirty)
    expect(deps.markCharacterDirtyRelocating).toBe(itemDeps.markCharacterDirtyRelocating)
  })

  it('이름·flags 리졸버와 은신 해제는 시전 deps와도 같은 인스턴스다', () => {
    const { castDeps, itemDeps } = makeWiring()

    const deps = assembleGiveDeps(castDeps, itemDeps)

    expect(deps.resolveCharacterName).toBe(castDeps.resolveCharacterName)
    expect(deps.resolveActorFlags).toBe(castDeps.resolveActorFlags)
    expect(deps.releaseStealth).toBe(castDeps.releaseStealth)
  })

  it('정해진 필드만 싣는다', () => {
    const { castDeps, itemDeps } = makeWiring()

    const deps = assembleGiveDeps(castDeps, itemDeps)

    expect(Object.keys(deps).sort()).toEqual(
      [
        'resolveRoomPlayer',
        'resolveRoomCreature',
        'sendToCharacter',
        'liveRegistry',
        'resolveRoom',
        'now',
        'logger',
        'resolveCharacterName',
        'resolveActorFlags',
        'resolveSightTraits',
        'resolveKnownRoom',
        'currentHour',
        'sendToRoom',
        'releaseStealth',
        'markObjectDirty',
        'markCharacterDirty',
        'markCharacterDirtyRelocating',
      ].sort(),
    )
  })
})
