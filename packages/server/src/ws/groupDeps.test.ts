import { describe, expect, it } from 'vitest'
import type { RoomNode } from 'shared'
import { createFollowRegistry } from '../group/followRegistry.js'
import { noConnection } from './chatSessionState.js'
import { makeBundle, makeCharacter, makeRoom } from './combatWiring.testutil.js'
import { assembleGroupDeps } from './groupDeps.js'
import { createLiveWorldWiring } from './liveWorldWiring.js'

/** 추종·그룹 명령 의존 묶음 — 받은 인스턴스를 참조 그대로 싣고, 추종 저장소가 없으면 만들지 않는다(D2). */

function makeWiring() {
  const world = new Map<number, RoomNode>([[7, makeRoom(7)]])
  return createLiveWorldWiring(makeBundle(world, makeCharacter('char-1', 7)).bundle)
}

const CAST_KEYS = [
  'liveRegistry',
  'resolveRoom',
  'resolveRoomPlayer',
  'resolveActorFlags',
  'resolveCharacterName',
  'sendToRoom',
  'sendToCharacter',
  'releaseStealth',
  'now',
  'logger',
] as const

describe('assembleGroupDeps', () => {
  it('정해진 필드만 받은 참조 그대로 싣는다', () => {
    const { castDeps, combatRegistry } = makeWiring()
    const followRegistry = createFollowRegistry()

    const deps = assembleGroupDeps(castDeps, combatRegistry, followRegistry, noConnection)

    for (const key of CAST_KEYS) expect(deps?.[key], key).toBe(castDeps[key])
    expect(deps?.combatRegistry).toBe(combatRegistry)
    expect(deps?.followRegistry).toBe(followRegistry)
    expect(deps?.resolveConnection).toBe(noConnection)
    expect(Object.keys(deps ?? {}).sort()).toEqual(
      [...CAST_KEYS, 'combatRegistry', 'followRegistry', 'resolveConnection'].sort(),
    )
  })

  it('추종 저장소가 없으면 undefined다', () => {
    const { castDeps, combatRegistry } = makeWiring()

    expect(assembleGroupDeps(castDeps, combatRegistry, undefined, noConnection)).toBeUndefined()
  })
})
