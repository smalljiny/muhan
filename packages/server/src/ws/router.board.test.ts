import { describe, it, expect } from 'vitest'
import type { ClientCommand } from 'shared'
import { dispatch, createCommandRegistry } from './router.js'
import { buildGameCommandDeps, type CommandDepsWiring } from './commandRegistryDeps.js'
import type { ChannelPort } from './channelPort.js'
import type { PermissionPort } from './permissionPort.js'
import type { BoardStore } from '../board/boardStore.js'
import { createMemoryBoardStore } from '../board/boardStore.memory.testutil.js'
import { actor, ruleError, setupBoard } from './handlers/board.testutil.js'

/**
 * 라우터 등록 — 게시판 명령 묶음(`deps.board`)이 주입되면 다섯 게시판 명령이 게시판 핸들러로 디스패치되고,
 * 없으면 미등록(unknown_type)이다. `buildGameCommandDeps`는 묶음에 `boardStore`가 있을 때만 `board`를 싣는다
 * (room-bulletin-boards D11). 핸들러 동작은 `handlers/board.test.ts`가 고정한다.
 */

const channelPort: ChannelPort = { deliver: () => {} }
const permission: PermissionPort = { check: () => true }

const commands: readonly ClientCommand[] = [
  { type: 'board:list', id: 'b1' },
  { type: 'board:compose', id: 'b1' },
  { type: 'board:post', title: '제목', lines: ['본문'], id: 'b1' },
  { type: 'board:read', number: 2, id: 'b1' },
  { type: 'board:delete', number: 2, id: 'b1' },
]

describe('createCommandRegistry — board:*', () => {
  it.each(commands)('board deps가 없으면 $type은 unknown_type이다', (command) => {
    const result = dispatch(createCommandRegistry(channelPort), command, actor, permission)

    expect(result.outcome).toBe('rejected')
    expect(result.events[0]).toMatchObject({ type: 'error', code: 'unknown_type' })
  })

  it.each(commands)('board deps가 있으면 $type을 게시판 핸들러로 디스패치한다', (command) => {
    const registry = createCommandRegistry(channelPort, { board: setupBoard({ board: null }).deps })

    const result = dispatch(registry, command, actor, permission)

    expect(result.outcome).toBe('handled')
    expect(result.events).toHaveLength(1)
    expect(result.events[0]).toMatchObject({
      type: 'error',
      code: 'rule_rejected',
      correlationId: 'b1',
    })
  })

  it('게시판 없는 방의 board:list는 원문 거부를 반환한다', () => {
    const registry = createCommandRegistry(channelPort, { board: setupBoard({ board: null }).deps })

    const result = dispatch(registry, { type: 'board:list', id: 'b1' }, actor, permission)

    expect(result.events).toEqual([ruleError('이곳에는 게시판이 없습니다.')])
  })

  it('41바이트 제목의 board:post는 bad_payload다', () => {
    const registry = createCommandRegistry(channelPort, { board: setupBoard().deps })

    const result = dispatch(
      registry,
      { type: 'board:post', title: 'a'.repeat(41), lines: [], id: 'x' },
      actor,
      permission,
    )

    expect(result.outcome).toBe('rejected')
    expect(result.events[0]).toMatchObject({
      type: 'error',
      code: 'bad_payload',
      correlationId: 'x',
    })
  })
})

// 핸들러 deps는 조립 함수가 참조만 옮기므로 식별 가능한 표지 객체로 충분하다(router.mail.test.ts 선례).
function wiringOf(boardStore?: BoardStore): CommandDepsWiring {
  return {
    liveWorldBinding: { resolveCharacterName: () => '이름' },
    moveDeps: {
      tag: 'move',
      tryMoveDeps: { tag: 'tryMove', resolveRoom: () => undefined, currentHour: () => 13 },
    },
    trainDeps: { tag: 'train' },
    studyDeps: { tag: 'study' },
    attackDeps: { tag: 'attack' },
    castDeps: {
      tag: 'cast',
      liveRegistry: { tag: 'live' },
      resolveRoom: () => undefined,
      sendToCharacter: () => {},
      sendToRoom: () => {},
      logger: { error: () => {} },
      resolveRoomCreature: () => undefined,
      resolveActorFlags: () => '',
    },
    getDeps: { tag: 'get' },
    itemDeps: {
      tag: 'item',
      markObjectDirty: () => {},
      markObjectDeleted: () => {},
      markCharacterDirty: () => {},
      markCharacterDirtyRelocating: () => {},
      newObjectId: () => 'new-id',
    },
    inventoryDeps: { tag: 'inventory' },
    fleeDeps: { tag: 'flee' },
    hideDeps: { tag: 'hide' },
    upDmgDeps: { tag: 'upDmg' },
    optionsDeps: { tag: 'options' },
    releaseStealth: () => undefined,
    readCooldowns: { tag: 'readCooldowns' },
    pickCooldowns: { tag: 'pickCooldowns' },
    resolveRoomById: () => undefined,
    objectTemplates: new Map(),
    ...(boardStore === undefined ? {} : { boardStore }),
  } as unknown as CommandDepsWiring
}

describe('buildGameCommandDeps — board', () => {
  it('묶음에 boardStore가 없으면 board가 undefined다', () => {
    const deps = buildGameCommandDeps(wiringOf(), undefined)

    expect(deps?.board).toBeUndefined()
  })

  it('묶음에 boardStore가 있으면 그 저장소와 시전 deps로 board를 싣는다', () => {
    const { store } = createMemoryBoardStore([])
    const wiring = wiringOf(store)

    const deps = buildGameCommandDeps(wiring, undefined)

    expect(deps?.board).toBeDefined()
    expect(deps?.board?.store).toBe(store)
    expect(deps?.board?.liveRegistry).toBe(wiring.castDeps.liveRegistry)
    expect(deps?.board?.sendToCharacter).toBe(wiring.castDeps.sendToCharacter)
    expect(deps?.board?.sendToRoom).toBe(wiring.castDeps.sendToRoom)
    expect(deps?.board?.nowDate()).toBeInstanceOf(Date)
  })
})
