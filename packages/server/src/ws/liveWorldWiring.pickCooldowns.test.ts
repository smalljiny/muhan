import { describe, it, expect } from 'vitest'
import type { RoomNode } from 'shared'
import { buildGameCommandDeps } from './commandRegistryDeps.js'
import { createLiveWorldWiring } from './liveWorldWiring.js'
import { makeBundle, makeCharacter, makeRoom, NOW_TICK } from './liveWorldWiring.testutil.js'
import { PICK_COOLDOWN_SECONDS } from './pickCooldowns.js'

/**
 * liveWorldWiring — 자물쇠 따기 대기(LT_PICKL, #272 D5)는 영속하지 않는다. 1회 만들어 문 명령 deps와 같은 참조를
 * 쓰고, 메모리에만 두어 세션 완전 종결(`entry.release`)을 넘겨 만료 시각까지 이어진다(#426).
 */

const ROOM_ID = 3
const CHARACTER_ID = 'char-1'
const OTHER_ID = 'char-2'

function setup() {
  const worldGraph = new Map<number, RoomNode>([[ROOM_ID, makeRoom(ROOM_ID)]])
  const { bundle } = makeBundle(worldGraph, makeCharacter(CHARACTER_ID, ROOM_ID))
  return createLiveWorldWiring(bundle)
}

describe('createLiveWorldWiring — 자물쇠 따기 대기', () => {
  it('entry.release 뒤 다시 들어와도 따기 대기가 만료 시각까지 이어진다(#426)', async () => {
    const wiring = setup()
    const { entry } = wiring.liveWorldBinding
    entry.place(await entry.hydrate(CHARACTER_ID))
    wiring.pickCooldowns.consume(CHARACTER_ID, NOW_TICK, PICK_COOLDOWN_SECONDS)
    const expiresAt = NOW_TICK + PICK_COOLDOWN_SECONDS

    entry.release(CHARACTER_ID)
    expect(wiring.pickCooldowns.remaining(CHARACTER_ID, NOW_TICK)).toBe(PICK_COOLDOWN_SECONDS)

    entry.place(await entry.hydrate(CHARACTER_ID))
    expect(wiring.pickCooldowns.remaining(CHARACTER_ID, NOW_TICK)).toBe(PICK_COOLDOWN_SECONDS)
    expect(wiring.pickCooldowns.remaining(CHARACTER_ID, expiresAt - 1)).toBe(1)
    expect(wiring.pickCooldowns.remaining(CHARACTER_ID, expiresAt)).toBe(0)
    expect(wiring.pickCooldowns.remaining(OTHER_ID, NOW_TICK)).toBe(0)
  })

  it('문 명령 deps의 따기 대기는 묶음과 같은 인스턴스다', () => {
    const wiring = setup()

    const deps = buildGameCommandDeps(wiring, undefined)

    expect(deps?.door?.pickCooldowns).toBe(wiring.pickCooldowns)
  })
})
