import { expect, vi, type Mock } from 'vitest'
import { serverEventSchema, type ClientCommand, type RoomNode, type ServerEvent } from 'shared'
import { createBankLane } from '../../bank/bankLane.js'
import type { StoredBoardPost } from '../../board/boardStore.js'
import {
  createMemoryBoardStore,
  type BoardStoreMethod,
  type BoardStoreMocks,
} from '../../board/boardStore.memory.testutil.js'
import { makeCharacter } from '../../world/characterFixtures.testutil.js'
import {
  createLiveCharacterRegistry,
  type LiveCharacterRegistry,
} from '../../world/liveCharacterRegistry.js'
import { makeItem, makeRoom, NO_FLAGS } from '../../world/roomFixtures.testutil.js'
import type { ActorContext } from '../actorContext.js'
import type { BoardHandlerDeps } from '../boardDeps.js'
import { createRoomBroadcast } from '../roomBroadcast.js'
import { createBoardHandler } from './board.js'
import { settle } from './mail.testutil.js'

/**
 * 게시판 명령 핸들러 테스트 공용 하네스(test-only, `mail.testutil.ts` 모양).
 *
 * 실 라이브 레지스트리·실 직렬 레인·실 방 송신기(`createRoomBroadcast`)에 기록 송신기를 물린다. 행위자(`CHAR_ID`)와
 * 관찰자 둘(`OTHER_ID`·`SEER_ID`)이 게시판 방에 있고, `FAR_ID`는 방 밖이다. 저장소는 메모리 `BoardStore`
 * (`boardStore.memory.testutil.ts`)이고 `hold(method)`로 메서드 하나의 정착을 붙잡아 레인 대기를 만든다.
 */

export { settle }

export const CHAR_ID = 'char-1'
export const OTHER_ID = 'char-2'
export const SEER_ID = 'char-3'
export const FAR_ID = 'char-4'
export const NOW = new Date('2026-12-21T06:00:00.000Z')

export const actor: ActorContext = { accountId: 'acc-1', characterId: CHAR_ID }
export const otherActor: ActorContext = { accountId: 'acc-2', characterId: OTHER_ID }

/** 방 바닥 게시판 물건 모양 — `null`이면 게시판이 없다. */
export interface BoardItemShape {
  readonly type?: number
  readonly special?: number
}

/** 기본: 게시판 `{type: 100, special: 4}`, class 1(비-DM), 글 없음, 라이브 등록, 이름 `{CHAR_ID: '철수'}`. */
export interface BoardSetupOptions {
  readonly board?: BoardItemShape | null
  readonly actorClass?: number
  readonly posts?: readonly StoredBoardPost[]
  readonly live?: boolean
  readonly flags?: Readonly<Record<string, string>>
  readonly names?: Readonly<Record<string, string | undefined>>
  /** true면 방 송신기가 통째로 던진다. */
  readonly roomThrows?: boolean
}

export interface BoardHarness {
  readonly deps: BoardHandlerDeps
  readonly room: RoomNode
  readonly store: BoardStoreMocks
  readonly sendToCharacter: Mock<BoardHandlerDeps['sendToCharacter']>
  readonly logger: { readonly error: Mock }
  readonly registry: LiveCharacterRegistry
  /** 행위자 방의 게시판을 바꾼다(`null`이면 치운다). */
  readonly setBoard: (shape: BoardItemShape | null) => void
  /** 행위자가 있는 방을 바꾼다(`undefined`면 방이 없다). 기본은 게시판 방. */
  readonly moveActor: (next: RoomNode | undefined) => void
  readonly postsOf: (board: number) => readonly StoredBoardPost[]
  /** 저장소 메서드 하나의 다음 호출부터 정착을 붙잡는다 — 돌려받은 함수를 부르면 놓아준다. */
  readonly hold: (method: BoardStoreMethod) => () => void
  /** 이 호출부터 저장소 메서드가 계속 reject한다. */
  readonly failFrom: (method: BoardStoreMethod) => void
  readonly run: (command: ClientCommand, who?: ActorContext) => unknown
  /** 한 캐릭터에게 보낸 이벤트(스키마 검증 포함). */
  readonly sentTo: (characterId?: string) => ServerEvent[]
}

export function boardItem(shape: BoardItemShape) {
  const overrides = { type: shape.type ?? 100, special: shape.special ?? 4, keys: ['게시판'] }
  return makeItem('i-board', '낡은 게시판', NO_FLAGS, [], overrides)
}

export function storedPost(overrides: Partial<StoredBoardPost> = {}): StoredBoardPost {
  const key = `${overrides.board ?? 100}:${overrides.number ?? 2}`
  const base = { _id: key, board: 100, number: 2, authorId: OTHER_ID, authorName: '영희' }
  return {
    ...base,
    postedAt: NOW,
    lineCount: 1,
    readnum: 0,
    title: '제목',
    lines: ['본문'],
    ...overrides,
  }
}

export function setupBoard(options: BoardSetupOptions = {}): BoardHarness {
  const registry = createLiveCharacterRegistry()
  if (options.live !== false) {
    const character = makeCharacter({ _id: CHAR_ID, name: '철수', class: options.actorClass ?? 1 })
    registry.register({ character, inventory: [] })
  }
  registry.register({ character: makeCharacter({ _id: OTHER_ID, name: '영희' }), inventory: [] })
  const initial = options.board === undefined ? {} : options.board
  // FAR_ID는 이 방 점유자가 아니다 — 방 송신 대상에서 빠지는지만 본다.
  const room = makeRoom({
    roomId: 1027,
    items: initial === null ? [] : [boardItem(initial)],
    occupants: new Set([CHAR_ID, OTHER_ID, SEER_ID]),
  })

  let current: RoomNode | undefined = room
  const memory = createMemoryBoardStore(options.posts ?? [])
  const { store } = memory

  const logger = { error: vi.fn() }
  const lane = createBankLane({
    onTaskError: (err) => {
      logger.error({ err }, 'lane')
    },
  })
  const sendToCharacter = vi.fn<BoardHandlerDeps['sendToCharacter']>()
  const broadcast = createRoomBroadcast({ sendToCharacter, logger })
  const names = options.names ?? { [CHAR_ID]: '철수' }
  const deps: BoardHandlerDeps = {
    liveRegistry: registry,
    resolveRoom: () => current,
    resolveActorFlags: (id) => options.flags?.[id] ?? '',
    resolveCharacterName: (id) => names[id],
    sendToRoom: (target, event, exclude) => {
      if (options.roomThrows === true) throw new Error('방 송신 실패')
      broadcast(target, event, exclude)
    },
    sendToCharacter,
    logger,
    store,
    lane,
    nowDate: () => NOW,
  }
  const handler = createBoardHandler(deps)

  return {
    deps,
    room,
    store,
    sendToCharacter,
    logger,
    registry,
    moveActor: (next) => {
      current = next
    },
    setBoard: (shape) => {
      room.items = shape === null ? [] : [boardItem(shape)]
    },
    postsOf: memory.postsOf,
    hold: memory.hold,
    failFrom: memory.failFrom,
    run: (command, who = actor) => handler(command, who),
    sentTo: (characterId = CHAR_ID) => {
      const events = sendToCharacter.mock.calls
        .filter(([id]) => id === characterId)
        .map(([, event]) => event)
      for (const event of events) expect(serverEventSchema.safeParse(event).success).toBe(true)
      return events
    },
  }
}

/** 규칙 거부 이벤트. */
export function ruleError(message: string, correlationId = 'b1'): ServerEvent {
  return { type: 'error', code: 'rule_rejected', message, correlationId }
}

/** 관찰자 통지 이벤트. */
export function observed(action: 'list' | 'write' | 'read', name = '철수'): ServerEvent {
  return { type: 'board:observed', actor: name, action }
}
