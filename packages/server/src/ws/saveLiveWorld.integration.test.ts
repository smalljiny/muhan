import { afterEach, describe, it, expect, vi } from 'vitest'
import type { Character } from 'shared'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { buildLiveWorld, drainSentEvents } from './movementLiveWorld.testutil.js'

/**
 * 저장 라이브 월드 통합 테스트(account-environment-commands 스펙 §3.4, D4) — 실제 `data/world` 그래프와 plugin과 같은
 * `buildGameCommandDeps` 조립을 소켓 없이 관통한다. 저장 대기열은 `movementLiveWorld.testutil.ts`의 흉내(묶음
 * `markDirty`의 마지막 characters 스냅샷)로 본다 — 동기 저장 없이 write-behind 대기열에 실리는지가 관심사다.
 */

const ROOM = 1001
const NOW = 500
const A = 'char-save-a'

function seed(): Character {
  return makeCharacter({
    _id: A,
    name: '저장이',
    currentRoom: ROOM,
    accountId: `acct-${A}`,
    hpCurrent: 40,
    mpCurrent: 20,
  })
}

afterEach(() => {
  drainSentEvents()
  vi.clearAllMocks()
})

describe('저장 실제 월드', () => {
  it('전투상태 hp·mp를 바꾼 뒤 저장하면 대기열 문서와 라이브 엔트리가 전투상태 값이다', async () => {
    const w = buildLiveWorld([seed()], { now: () => NOW })
    await w.enter(A)
    const combat = w.wiring.attackDeps.combatRegistry.get(A)
    if (combat === undefined) throw new Error('입장 뒤 전투상태가 없다')
    combat.hpCurrent = 17
    combat.mpCurrent = 9

    const events = w.run(A, { type: 'character:save', id: 'sv' })

    expect(events).toEqual([{ type: 'character:saved' }])
    expect(w.pending(A)).toMatchObject({ _id: A, hpCurrent: 17, mpCurrent: 9, currentRoom: ROOM })
    expect(w.liveRegistry.get(A)?.character).toMatchObject({ hpCurrent: 17, mpCurrent: 9 })
  })
})
