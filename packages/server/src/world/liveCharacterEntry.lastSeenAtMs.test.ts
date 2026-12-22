import { describe, it, expect, vi } from 'vitest'
import type { Character } from 'shared'
import { shiftCharacterTimers } from '../character/timerShift.js'
import { makeCharacter } from './characterFixtures.testutil.js'
import { createLiveCharacterEntry } from './liveCharacterEntry.js'
import { createLiveCharacterRegistry } from './liveCharacterRegistry.js'
import { makeRoom } from './roomFixtures.testutil.js'

/**
 * hydrate는 직전 세션의 `lastSeenAtMs`를 라이브에 그대로 남긴다(user-finger-lookup D3·D8). `lastSeenTick`처럼
 * 현재 시각으로 맞추면 투명 SUB_DM 위장이 직전 접속 시각 대신 이번 로그인 시각을 보인다.
 */
const NOW_TICK = 1_797_000_000
const STORED_AT = 1_796_000_000_123

async function hydrate(stored: Character, pending?: unknown): Promise<Character | undefined> {
  const entry = createLiveCharacterEntry({
    characterRepo: {
      findById: () => Promise.resolve(stored),
      hydrateInventory: () => Promise.resolve([]),
    },
    liveRegistry: createLiveCharacterRegistry(),
    resolveRoom: (roomId) => makeRoom({ roomId }),
    onRoomEntered: vi.fn(),
    onRoomLeft: vi.fn(),
    broadcastJoin: vi.fn(),
    broadcastLeave: vi.fn(),
    peekPendingCharacter: () => pending,
    peekPendingObjects: () => [],
    whenUnfenced: () => Promise.resolve(),
    now: () => NOW_TICK,
    shiftTimers: shiftCharacterTimers,
    logger: { warn: vi.fn(), error: vi.fn() },
  })
  return (await entry.hydrate(stored._id))?.character
}

describe('hydrate의 lastSeenAtMs', () => {
  it('저장된 직전 접속 시각을 그대로 두고 lastSeenTick만 현재 틱으로 맞춘다', async () => {
    const live = await hydrate(
      makeCharacter({ lastSeenAtMs: STORED_AT, lastSeenTick: NOW_TICK - 1000 }),
    )

    expect(live?.lastSeenAtMs).toBe(STORED_AT)
    expect(live?.lastSeenTick).toBe(NOW_TICK)
  })

  it('저장 전 보류 스냅샷이 있으면 그 시각이 이긴다', async () => {
    const live = await hydrate(makeCharacter({ lastSeenAtMs: STORED_AT }), {
      lastSeenAtMs: STORED_AT + 5000,
    })

    expect(live?.lastSeenAtMs).toBe(STORED_AT + 5000)
  })

  it('값이 없는 옛 문서에는 키를 만들지 않는다', async () => {
    const live = await hydrate(makeCharacter())

    expect(live).toBeDefined()
    expect(live).not.toHaveProperty('lastSeenAtMs')
  })
})
