import { describe, it, expect } from 'vitest'
import type { RoomNode } from 'shared'
import { createLiveWorldWiring } from './liveWorldWiring.js'
import { makeBundle, makeCharacter, makeRoom, NOW_TICK } from './liveWorldWiring.testutil.js'
import { READ_COOLDOWN_SECONDS } from './readCooldowns.js'

/**
 * liveWorldWiring — 두루마리 읽기 대기(LT_READS, #205 D8)는 영속하지 않는다. 메모리에만 두어 세션 완전
 * 종결(`entry.release`)을 넘겨 만료 시각까지 이어진다(#426).
 */

const ROOM_ID = 3
const CHARACTER_ID = 'char-1'
const OTHER_ID = 'char-2'

describe('createLiveWorldWiring — 두루마리 읽기 대기', () => {
  it('entry.release 뒤 다시 들어와도 읽기 대기가 만료 시각까지 이어진다(#426)', async () => {
    const worldGraph = new Map<number, RoomNode>([[ROOM_ID, makeRoom(ROOM_ID)]])
    const { bundle } = makeBundle(worldGraph, makeCharacter(CHARACTER_ID, ROOM_ID))
    const wiring = createLiveWorldWiring(bundle)
    const { entry } = wiring.liveWorldBinding
    entry.place(await entry.hydrate(CHARACTER_ID))
    wiring.readCooldowns.consume(CHARACTER_ID, NOW_TICK, READ_COOLDOWN_SECONDS)
    const expiresAt = NOW_TICK + READ_COOLDOWN_SECONDS

    entry.release(CHARACTER_ID)
    expect(wiring.readCooldowns.remaining(CHARACTER_ID, NOW_TICK)).toBe(READ_COOLDOWN_SECONDS)

    entry.place(await entry.hydrate(CHARACTER_ID))
    expect(wiring.readCooldowns.remaining(CHARACTER_ID, NOW_TICK)).toBe(READ_COOLDOWN_SECONDS)
    expect(wiring.readCooldowns.remaining(CHARACTER_ID, expiresAt - 1)).toBe(1)
    expect(wiring.readCooldowns.remaining(CHARACTER_ID, expiresAt)).toBe(0)
    expect(wiring.readCooldowns.remaining(OTHER_ID, NOW_TICK)).toBe(0)
  })
})
