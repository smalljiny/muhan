import { describe, it, expect, vi } from 'vitest'
import { serverEventSchema, type RoomNode, type ServerEvent } from 'shared'
import { createBankLane } from '../../bank/bankLane.js'
import type { StoredBoardPost } from '../../board/boardStore.js'
import { createMemoryBoardStore } from '../../board/boardStore.memory.testutil.js'
import { makeObjectInstance } from '../../items/objectFixtures.testutil.js'
import { makeCharacter } from '../../world/characterFixtures.testutil.js'
import { makeCreature, makeItem, makeRoom, NO_FLAGS } from '../../world/roomFixtures.testutil.js'
import type { BoardHandlerDeps } from '../boardDeps.js'
import type { InfoHandlerDeps } from '../infoDeps.js'
import { callsOfType } from './attack.testutil.js'
import { createInfoHandler } from './infoCommand.js'
import { actor, setupInfo, type InfoSetupOptions } from './infoCommand.testutil.js'
import { storedPost } from './board.testutil.js'
import { eventsOf } from './itemUse.testutil.js'
import { settle } from './mail.testutil.js'

/**
 * 봐 게시판 분기(room-bulletin-boards 계획 Story 7, "스펙과 다르게 판단한 점" 5·6) — 원본 `look`이 찾은 물건이
 * `special == SP_BOARD`면 아이템 묘사 대신 그 물건으로 `list_board`를 부른다(command2.c:110-114).
 * 게시판 deps가 없는 조립은 일반 아이템 묘사 그대로다(L-D3).
 */

vi.mock('../../character/flags.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../character/flags.js')>()
  return { ...actual, composeCharacterFlags: vi.fn(actual.composeCharacterFlags) }
})

const OTHER = makeCharacter({ _id: 'char-2', name: '홍길동' })
const POSTED_AT = new Date('2026-12-21T06:00:00.000Z')

function makeBoardItem(id: string, name: string, keys: string[], type: number, special: number) {
  return makeItem(id, name, NO_FLAGS, [], { type, special, keys, description: `${name} 묘사` })
}

// mtype.h:556 SP_BOARD 4, board.c:38 info(type 100)
const OLD_BOARD = makeBoardItem('i-old', '낡은 게시판', ['낡은', '게시판'], 100, 4)
// special 7(SP_BOARD 아님), type 107(board.c:45 family7)
const CLAN_BOARD = makeBoardItem('i-clan', '은영단 게시판', ['은영단', '게시판'], 107, 7)

interface LookBoardOptions extends InfoSetupOptions {
  /** false면 게시판 deps 없이 조립한다. */
  readonly withBoard?: boolean
  readonly posts?: readonly StoredBoardPost[]
}

function setupLookBoard(options: LookBoardOptions = {}) {
  const h = setupInfo({ others: [OTHER], ...options })
  const memory = createMemoryBoardStore(options.posts ?? [])
  // 게시판 deps가 보는 행위자 방 — `moveActor`로 바꾼다(대기열 차례의 방 재확인).
  let movedTo: RoomNode | undefined
  const boardDeps: BoardHandlerDeps = {
    liveRegistry: h.infoDeps.liveRegistry,
    resolveRoom: (id) => movedTo ?? h.infoDeps.resolveRoom(id),
    resolveActorFlags: h.infoDeps.resolveActorFlags,
    resolveCharacterName: h.infoDeps.resolveCharacterName,
    sendToRoom: h.infoDeps.sendToRoom,
    sendToCharacter: h.sendToCharacter,
    logger: h.logger,
    store: memory.store,
    lane: createBankLane({
      onTaskError: (err) => {
        h.logger.error({ err }, 'lane')
      },
    }),
    nowDate: () => POSTED_AT,
  }
  const deps: InfoHandlerDeps =
    options.withBoard === false ? h.infoDeps : { ...h.infoDeps, board: boardDeps }
  const handler = createInfoHandler(deps)
  const look = (target: string) =>
    handler({ type: 'info:query', id: 'q1', action: 'look', target }, actor)
  /** 한 캐릭터에게 보낸 이벤트(스키마 검증 포함). */
  const sentTo = (characterId: string): ServerEvent[] => {
    const events = h.sendToCharacter.mock.calls
      .filter(([id]) => id === characterId)
      .map(([, event]) => event)
    for (const event of events) expect(serverEventSchema.safeParse(event).success).toBe(true)
    return events
  }
  const actorName = h.infoDeps.resolveCharacterName(actor.characterId)
  const moveActor = (room: RoomNode) => {
    movedTo = room
  }
  return { h, memory, look, sentTo, actorName, moveActor }
}

function listOf(events: readonly ServerEvent[]) {
  return events.filter((e) => e.type === 'board:listing')
}

describe('봐 — 게시판 분기(command2.c:110-114)', () => {
  it('방 바닥 SP_BOARD 게시판이면 [] 응답 뒤 본인에게 목록, 관찰자에게 목록 통지를 보낸다', async () => {
    const t = setupLookBoard({
      items: [OLD_BOARD],
      posts: [storedPost({ board: 100, number: 2, title: '공지' })],
    })

    const result = t.look('게시판')

    expect(result).toEqual([])
    await settle()
    expect(listOf(t.sentTo(actor.characterId))).toEqual([
      { type: 'board:listing', entries: [expect.objectContaining({ number: 2, title: '공지' })] },
    ])
    expect(t.sentTo('char-2')).toEqual([
      { type: 'board:observed', actor: t.actorName, action: 'list' },
    ])
    expect(callsOfType(t.h.sendToCharacter, 'info:result')).toEqual([])
    expect(t.memory.store.listPosts).toHaveBeenCalledWith(100, expect.anything())
  })

  it('행위자 본인은 관찰자 통지를 받지 않는다', async () => {
    const t = setupLookBoard({ items: [OLD_BOARD] })

    t.look('게시판')
    await settle()

    expect(callsOfType(t.h.sendToCharacter, 'board:observed').map(([id]) => id)).toEqual(['char-2'])
  })

  it('봐가 찾은 물건을 쓴다 — 은영단 봐는 일반 묘사(special 7), 낡은 봐는 type 100 목록', async () => {
    const t = setupLookBoard({
      items: [CLAN_BOARD, OLD_BOARD],
      posts: [
        storedPost({ board: 100, number: 2, title: '마을 공지' }),
        storedPost({ board: 107, number: 2, title: '은영단 공지' }),
      ],
    })

    const clan = eventsOf(t.look('은영단'))
    expect(clan).toEqual([
      expect.objectContaining({ type: 'info:result', kind: 'item', name: '은영단 게시판' }),
    ])
    await settle()
    expect(t.memory.store.listPosts).not.toHaveBeenCalled()

    expect(t.look('낡은')).toEqual([])
    await settle()
    // 키워드 "게시판" 첫 일치(은영단 게시판)가 아니라 봐가 찾은 낡은 게시판(type 100)이다(command2.c:111).
    expect(t.memory.store.listPosts).toHaveBeenCalledTimes(1)
    expect(t.memory.store.listPosts).toHaveBeenCalledWith(100, expect.anything())
    expect(listOf(t.sentTo(actor.characterId))).toEqual([
      { type: 'board:listing', entries: [expect.objectContaining({ title: '마을 공지' })] },
    ])
  })

  it('SP_BOARD지만 type이 게시판 표 밖이면 통지 뒤 잘못된 게시판 거부다(board.c:105-117)', async () => {
    const t = setupLookBoard({ items: [makeBoardItem('i-bad', '낡은 게시판', ['게시판'], 99, 4)] })

    const result = t.look('게시판')

    expect(result).toEqual({
      type: 'error',
      code: 'rule_rejected',
      message: '잘못된 게시판입니다.', // board.c:115
      correlationId: 'q1',
    })
    expect(t.sentTo('char-2')).toEqual([
      { type: 'board:observed', actor: t.actorName, action: 'list' },
    ])
    await settle()
    expect(t.memory.store.listPosts).not.toHaveBeenCalled()
  })

  it('소지품이 SP_BOARD 물건이어도 목록 경로다(소지품이 방 바닥보다 먼저, command2.c:88-114)', async () => {
    const carried = makeObjectInstance({
      _id: 'o-board',
      name: '휴대 게시판',
      keys: ['휴대'],
      type: 100,
      special: 4,
    })
    const t = setupLookBoard({
      inventory: [carried],
      posts: [storedPost({ board: 100, number: 2, title: '공지' })],
    })

    expect(t.look('휴대')).toEqual([])
    await settle()
    expect(listOf(t.sentTo(actor.characterId))).toHaveLength(1)
  })

  it('게시판 deps가 없는 조립은 기존 아이템 묘사다(L-D3)', () => {
    const t = setupLookBoard({ items: [OLD_BOARD], withBoard: false })

    expect(eventsOf(t.look('게시판'))).toEqual([
      expect.objectContaining({
        type: 'info:result',
        action: 'look',
        kind: 'item',
        name: '낡은 게시판',
        description: '낡은 게시판 묘사',
      }),
    ])
    expect(callsOfType(t.h.sendToCharacter, 'board:observed')).toEqual([])
  })

  it('SP_BOARD가 아닌 물건은 게시판 deps가 있어도 일반 묘사다', () => {
    const plain = makeItem('i-apple', '사과', NO_FLAGS, [], { keys: ['사과'], type: 100 })
    const t = setupLookBoard({ items: [plain] })

    expect(eventsOf(t.look('사과'))).toEqual([
      expect.objectContaining({ type: 'info:result', kind: 'item', name: '사과' }),
    ])
  })

  it('출구·생물 판정은 그대로다 — 게시판 없는 대상은 기존 결과', () => {
    const t = setupLookBoard({ items: [OLD_BOARD], creatures: [makeCreature('crt-1', '오크')] })

    expect(eventsOf(t.look('오크'))).toEqual([
      expect.objectContaining({ type: 'info:result', kind: 'creature', name: '오크' }),
    ])
    expect(callsOfType(t.h.sendToCharacter, 'board:observed')).toEqual([])
  })

  it('레인이 바쁘면 대기열에 넣고 [] 응답, 차례에 목록을 보낸다', async () => {
    const t = setupLookBoard({
      items: [OLD_BOARD],
      posts: [storedPost({ board: 100, number: 2, title: '공지' })],
    })
    const release = t.memory.hold('listPosts')

    expect(t.look('게시판')).toEqual([])
    expect(t.look('게시판')).toEqual([])
    release()
    await settle()
    await settle()

    expect(listOf(t.sentTo(actor.characterId))).toHaveLength(2)
  })

  it('대기열 차례에 방이 바뀌었으면 관찰자 통지만 생략하고 목록은 보낸다', async () => {
    const t = setupLookBoard({ items: [OLD_BOARD], posts: [storedPost({ title: '공지' })] })
    const release = t.memory.hold('listPosts')
    t.look('게시판')
    expect(t.look('게시판')).toEqual([])

    t.moveActor(makeRoom({ roomId: 2, occupants: new Set([actor.characterId]) }))
    release()
    await settle()
    await settle()

    expect(callsOfType(t.h.sendToCharacter, 'board:observed')).toHaveLength(1)
    expect(listOf(t.sentTo(actor.characterId))).toHaveLength(2)
  })
})
