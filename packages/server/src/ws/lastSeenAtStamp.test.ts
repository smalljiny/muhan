import { describe, it, expect, vi } from 'vitest'
import type { RoomNode } from 'shared'
import { makeBundle, makeCharacter, makeRoom } from './combatWiring.testutil.js'
import { assembleItemCommandDeps } from './itemCommandDeps.js'
import { createLiveWorldWiring } from './liveWorldWiring.js'

/**
 * 마지막 접속 벽시계 스탬프의 프로덕션 연결(user-finger-lookup 스펙 §3.2·D3).
 * characters 마킹 조립 두 곳이 모두 실제 벽시계(`systemWallClockMs`)를 넘기는지 고정한다. 부팅(`index.ts`)이
 * 소속 점검용으로 만드는 조립은 여기서 보지 않는다.
 */
function setup() {
  const world = new Map<number, RoomNode>([[7, makeRoom(7)]])
  const markDirtyRelocating = vi.fn()
  const h = makeBundle(world, makeCharacter('char-1', 7), { markDirtyRelocating })
  return { ...h, markDirtyRelocating, wiring: createLiveWorldWiring(h.bundle) }
}

/** 마킹을 실행하고 스냅샷의 lastSeenAtMs가 호출 전후 벽시계 사이(경계 포함)인지 본다. */
function expectWallClockStamp(markSeam: ReturnType<typeof vi.fn>, act: () => void): void {
  const before = Date.now()
  act()
  const after = Date.now()

  const calls = markSeam.mock.calls.filter((call) => call[0] === 'characters')
  expect(calls).toHaveLength(1)
  const { lastSeenAtMs } = calls[0]?.[2] as { lastSeenAtMs?: number }
  expect(lastSeenAtMs).toBeGreaterThanOrEqual(before)
  expect(lastSeenAtMs).toBeLessThanOrEqual(after)
}

describe('lastSeenAtMs 프로덕션 스탬프', () => {
  it('wiring.markCharacterDirty 스냅샷에 벽시계를 찍는다', () => {
    const { wiring, markDirty } = setup()

    expectWallClockStamp(markDirty, () =>
      wiring.markCharacterDirty('char-1', makeCharacter('char-1', 7)),
    )
  })

  it('세션 종료 스냅샷에 라이브의 직전 값이 아니라 종료 시점 벽시계를 찍는다', () => {
    const { wiring, markDirty } = setup()
    const character = makeCharacter('char-1', 7, { lastSeenAtMs: 1 })
    wiring.liveWorldBinding.entry.place({ character, inventory: [] })
    markDirty.mockClear()

    expectWallClockStamp(markDirty, () =>
      wiring.lifecyclePort.onSessionEnd({
        accountId: 'acct-1',
        characterId: 'char-1',
        reason: 'shutdown',
      }),
    )
    expect(character.lastSeenAtMs).toBe(1)
  })

  it('assembleItemCommandDeps의 꼬리 이동 캐릭터 마킹에도 벽시계를 찍는다', () => {
    const { bundle, wiring, markDirtyRelocating } = setup()
    const deps = assembleItemCommandDeps(bundle, wiring.itemDeps)

    expectWallClockStamp(markDirtyRelocating, () =>
      deps.markCharacterDirtyRelocating('char-1', makeCharacter('char-1', 7)),
    )
  })
})
