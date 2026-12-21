import { describe, it, expect } from 'vitest'
import type { RoomNode } from 'shared'
import { makeBundle, makeCharacter, makeRoom } from './combatWiring.testutil.js'
import { createLiveWorldWiring } from './liveWorldWiring.js'
import { createMemoryBoardStore } from '../board/boardStore.memory.testutil.js'

/**
 * 라이브 월드 묶음의 게시판 저장소(room-bulletin-boards D11) — boot가 넘긴 인스턴스를 wiring 출력에 참조
 * 그대로 싣고, 미지정이면 없다(게시판 명령 미등록). `liveWorldWiring.mailStore.test.ts` 모양.
 */

function bundleOf() {
  const world = new Map<number, RoomNode>([[7, makeRoom(7)]])
  return makeBundle(world, makeCharacter('char-1', 7)).bundle
}

describe('createLiveWorldWiring — boardStore', () => {
  it('묶음의 게시판 저장소를 참조 그대로 싣는다', () => {
    const { store } = createMemoryBoardStore([])

    const wiring = createLiveWorldWiring({ ...bundleOf(), boardStore: store })

    expect(wiring.boardStore).toBe(store)
  })

  it('미지정이면 undefined다', () => {
    expect(createLiveWorldWiring(bundleOf()).boardStore).toBeUndefined()
  })
})
