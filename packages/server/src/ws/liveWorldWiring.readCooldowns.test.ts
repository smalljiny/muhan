import { describe, it, expect } from 'vitest'
import type { RoomNode } from 'shared'
import { createLiveWorldWiring } from './liveWorldWiring.js'
import { makeBundle, makeCharacter, makeRoom, NOW_TICK } from './liveWorldWiring.testutil.js'

/**
 * liveWorldWiring — 두루마리 읽기 대기(LT_READS, #205 D8)는 라이브 전용이다. 세션 완전 종결(`entry.release`)이 숨어
 * 대기와 같은 위치에서 지운다.
 */

const ROOM_ID = 3
const CHARACTER_ID = 'char-1'

describe('createLiveWorldWiring — 두루마리 읽기 대기 정리', () => {
  it('entry.release가 그 캐릭터의 읽기 대기를 지운다', async () => {
    const worldGraph = new Map<number, RoomNode>([[ROOM_ID, makeRoom(ROOM_ID)]])
    const { bundle } = makeBundle(worldGraph, makeCharacter(CHARACTER_ID, ROOM_ID))
    const wiring = createLiveWorldWiring(bundle)
    const { entry } = wiring.liveWorldBinding
    entry.place(await entry.hydrate(CHARACTER_ID))
    wiring.readCooldowns.consume(CHARACTER_ID, NOW_TICK, 3)

    entry.release(CHARACTER_ID)

    expect(wiring.readCooldowns.remaining(CHARACTER_ID, NOW_TICK)).toBe(0)
  })
})
