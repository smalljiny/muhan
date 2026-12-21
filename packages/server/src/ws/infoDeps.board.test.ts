import { describe, it, expect } from 'vitest'
import type { RoomNode } from 'shared'
import { createMemoryBoardStore } from '../board/boardStore.memory.testutil.js'
import { assembleBoardDeps } from './boardDeps.js'
import { makeBundle, makeCharacter, makeRoom } from './combatWiring.testutil.js'
import { buildGameCommandDeps } from './commandRegistryDeps.js'
import { assembleInfoDeps } from './infoDeps.js'
import { createLiveWorldWiring } from './liveWorldWiring.js'

/**
 * 정보 명령 묶음의 게시판 묶음(room-bulletin-boards 계획 Story 7, "스펙과 다르게 판단한 점" 6) — 봐 게시판 분기는
 * 게시판 명령 경로와 같은 deps(같은 레인 인스턴스)를 쓴다. 저장소가 없는 조립에서는 싣지 않는다.
 */

function makeWiring(withStore: boolean) {
  const world = new Map<number, RoomNode>([[7, makeRoom(7)]])
  const h = makeBundle(world, makeCharacter('char-1', 7))
  const boardStore = withStore ? createMemoryBoardStore().store : undefined
  const wiring = createLiveWorldWiring({ ...h.bundle, boardStore })
  return { wiring, resolveRoomById: (roomId: number) => world.get(roomId) }
}

describe('assembleInfoDeps — 게시판 묶음', () => {
  it('다섯째 인자로 받은 게시판 묶음을 참조 그대로 싣는다', () => {
    const { wiring, resolveRoomById } = makeWiring(true)
    const board = assembleBoardDeps(wiring.castDeps, wiring.boardStore)

    const deps = assembleInfoDeps(wiring.castDeps, () => 0, resolveRoomById, undefined, board)

    expect(deps.board).toBe(board)
  })

  it('게시판 묶음이 없으면 board 키 자체가 없다', () => {
    const { wiring, resolveRoomById } = makeWiring(false)

    const deps = assembleInfoDeps(wiring.castDeps, () => 0, resolveRoomById, undefined, undefined)

    expect('board' in deps).toBe(false)
  })
})

describe('buildGameCommandDeps — 봐와 게시판 명령이 같은 게시판 묶음을 쓴다', () => {
  it('저장소가 있으면 info.board가 board와 같은 인스턴스(같은 레인)다', () => {
    const { wiring } = makeWiring(true)

    const deps = buildGameCommandDeps(wiring, undefined)

    expect(deps?.info?.board).toBe(deps?.board)
    expect(deps?.info?.board?.lane).toBe(deps?.board?.lane)
  })

  it('저장소가 없으면 info에 board가 없다(일반 묘사, L-D3)', () => {
    const { wiring } = makeWiring(false)

    const deps = buildGameCommandDeps(wiring, undefined)

    expect(deps?.board).toBeUndefined()
    expect(deps?.info?.board).toBeUndefined()
  })
})
