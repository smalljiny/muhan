import { describe, it, expect } from 'vitest'
import type { ClientCommand } from 'shared'
import { BANK_LANE_MAX_QUEUED } from '../../bank/bankLane.js'
import { F_SET, PDINVI, PINVIS } from '../../world/hexFlags.js'
import { makeRoom } from '../../world/roomFixtures.testutil.js'
import { BOARD_INTERNAL_MESSAGE, startBoardListing } from './board.js'
import {
  CHAR_ID,
  FAR_ID,
  OTHER_ID,
  SEER_ID,
  boardItem,
  observed,
  ruleError,
  settle,
  setupBoard,
  storedPost,
} from './board.testutil.js'

/**
 * 게시판 명령 핸들러 — 관찰자 통지·직렬 레인·저장소 오류·`startBoardListing`(계획 Story 5, 스펙과 다르게
 * 판단한 점 4·5·11).
 */

const list = (id = 'b1'): ClientCommand => ({ type: 'board:list', id })
const compose = (id = 'b1'): ClientCommand => ({ type: 'board:compose', id })
const post = (id = 'b1'): ClientCommand => ({ type: 'board:post', title: 't', lines: [], id })
const read = (number: number, id = 'b1'): ClientCommand => ({ type: 'board:read', number, id })

describe('관찰자 통지', () => {
  it('행위자를 뺀 같은 방 점유자에게만 보낸다', () => {
    const h = setupBoard()

    h.run(compose())

    expect(h.sentTo(OTHER_ID)).toEqual([observed('write')])
    expect(h.sentTo(SEER_ID)).toEqual([observed('write')])
    expect(h.sentTo(FAR_ID)).toEqual([])
    expect(h.sentTo(CHAR_ID)).toEqual([])
  })

  it('투명(PINVIS) 행위자는 PDINVI 없는 관찰자에게 보내지 않는다', () => {
    const h = setupBoard({
      flags: { [CHAR_ID]: F_SET('', PINVIS), [SEER_ID]: F_SET('', PDINVI) },
    })

    h.run(compose())

    expect(h.sentTo(OTHER_ID)).toEqual([])
    expect(h.sentTo(SEER_ID)).toEqual([observed('write')])
  })

  it('행위자 이름은 이름 금지 문자를 지운 값이다', () => {
    const h = setupBoard({ names: { [CHAR_ID]: '철\u200B수\u200D' } })

    h.run(compose())

    expect(h.sentTo(OTHER_ID)).toEqual([observed('write', '철수')])
  })

  it.each([
    { label: '지운 뒤 빈 이름', name: '\u200B\u0007' },
    { label: '해석 안 되는 이름', name: undefined },
  ])('$label이면 통지를 생략하고 본인 응답은 그대로다', ({ name }) => {
    const h = setupBoard({ names: { [CHAR_ID]: name } })

    expect(h.run(compose())).toEqual({ type: 'board:composing' })
    expect(h.sentTo(OTHER_ID)).toEqual([])
  })

  it('송신이 던지면 로그만 남기고 본인 응답을 막지 않는다', async () => {
    const h = setupBoard({ roomThrows: true, posts: [storedPost()] })

    expect(h.run(compose())).toEqual({ type: 'board:composing' })
    h.run(read(2, 'b2'))
    await settle()

    expect(h.logger.error).toHaveBeenCalledTimes(2)
    expect(h.sentTo()).toEqual([expect.objectContaining({ type: 'board:article' })])
  })
  it('읽기 조회 사이에 방을 옮겼으면 read 통지를 생략한다', async () => {
    const h = setupBoard({ posts: [storedPost()] })
    const release = h.hold('findPost')

    h.run(read(2))
    h.moveActor(makeRoom({ roomId: 2000 }))
    release()
    await settle()

    expect(h.sentTo(OTHER_ID)).toEqual([])
    expect(h.sentTo()).toEqual([expect.objectContaining({ type: 'board:article' })])
  })
})

describe('직렬 레인', () => {
  it('레인이 바쁘면 동기 단계째 대기열에 넣고 차례에 다시 판정한다', async () => {
    const h = setupBoard()
    const release = h.hold('listPosts')

    expect(h.run(list())).toBeUndefined()
    expect(h.run(list('b2'))).toBeUndefined()
    expect(h.sentTo(OTHER_ID)).toEqual([observed('list')])
    h.setBoard(null)
    release()
    await settle()

    expect(h.sentTo()).toEqual([
      { type: 'board:listing', entries: [] },
      ruleError('이곳에는 게시판이 없습니다.', 'b2'),
    ])
  })

  it('확정 직후의 목록은 등록된 글을 본다', async () => {
    const h = setupBoard()
    const release = h.hold('insertPost')

    h.run(post())
    h.run(list('b2'))
    release()
    await settle()

    expect(h.sentTo()[1]).toMatchObject({ type: 'board:listing', entries: [{ number: 2 }] })
  })

  it('레인이 바빠도 쓰기 시작은 동기로 board:composing을 답한다', () => {
    const h = setupBoard()
    h.hold('listPosts')

    h.run(list())

    expect(h.run(compose('b2'))).toEqual({ type: 'board:composing' })
  })

  it('차례에 라이브가 없으면 아무것도 하지 않는다', async () => {
    const h = setupBoard()
    const release = h.hold('listPosts')

    h.run(list())
    h.run(list('b2'))
    h.registry.remove(CHAR_ID)
    release()
    await settle()

    expect(h.store.listPosts).toHaveBeenCalledTimes(1)
    expect(h.sentTo()).toHaveLength(1)
  })

  it('대기열이 차면 busy 문구를 동기로 돌려준다', () => {
    const h = setupBoard()
    h.hold('listPosts')

    h.run(list())
    for (let i = 0; i < BANK_LANE_MAX_QUEUED; i++) h.run(list(`q${i}`))

    expect(h.run(list('full'))).toEqual(
      ruleError('게시판 일을 보고 있습니다. 잠시 후 다시 하세요.', 'full'),
    )
  })

  it('라이브가 없으면 internal', () => {
    const h = setupBoard({ live: false })

    expect(h.run(list())).toEqual({
      type: 'error',
      code: 'internal',
      message: BOARD_INTERNAL_MESSAGE,
      correlationId: 'b1',
    })
  })
})

describe('저장소 오류', () => {
  it('error{internal} + error 로그, 로그 필드에 title·lines가 없다', async () => {
    const h = setupBoard()
    h.failFrom('insertPost')

    h.run({ type: 'board:post', title: '비밀 제목', lines: ['비밀 본문'], id: 'b1' })
    await settle()

    expect(h.sentTo()).toEqual([
      { type: 'error', code: 'internal', message: BOARD_INTERNAL_MESSAGE, correlationId: 'b1' },
    ])
    expect(h.logger.error).toHaveBeenCalledTimes(1)
    const [fields] = h.logger.error.mock.calls[0] as [Record<string, unknown>]
    expect(fields).toMatchObject({ characterId: CHAR_ID, type: 'board:post' })
    expect(Object.keys(fields)).not.toContain('title')
    expect(Object.keys(fields)).not.toContain('lines')
    expect(JSON.stringify(h.logger.error.mock.calls[0]?.[1])).not.toContain('비밀')
  })
})

describe('startBoardListing — 봐 분기 재사용 경로', () => {
  const scene = (h: ReturnType<typeof setupBoard>) => ({ characterId: CHAR_ID, room: h.room })

  it('레인에 넣으면 빈 배열을 돌려주고 목록은 본인에게, 통지는 관찰자에게 간다', async () => {
    const h = setupBoard()

    expect(startBoardListing(h.deps, scene(h), boardItem({}), 'l1')).toEqual([])
    await settle()

    expect(h.sentTo()).toEqual([{ type: 'board:listing', entries: [] }])
    expect(h.sentTo(OTHER_ID)).toEqual([observed('list')])
  })

  it('라이브가 없으면 internal을 반환하고 통지하지 않는다', () => {
    const h = setupBoard({ live: false })

    expect(startBoardListing(h.deps, scene(h), boardItem({}), 'l1')).toMatchObject({
      type: 'error',
      code: 'internal',
      correlationId: 'l1',
    })
    expect(h.sentTo(OTHER_ID)).toEqual([])
  })

  it('레인이 바쁘면 동기 단계째 대기열에 넣고 차례에 같은 물건으로 판정한다(순서 보존)', async () => {
    const h = setupBoard({ posts: [storedPost()] })
    const release = h.hold('findPost')

    h.run(read(2))
    expect(startBoardListing(h.deps, scene(h), boardItem({ type: 99 }), 'l1')).toEqual([])
    expect(h.sentTo(OTHER_ID)).toEqual([])
    release()
    await settle()

    expect(h.sentTo()).toEqual([
      expect.objectContaining({ type: 'board:article' }),
      ruleError('잘못된 게시판입니다.', 'l1'),
    ])
    expect(h.sentTo(OTHER_ID)).toEqual([observed('read'), observed('list')])
  })

  it('레인이 바쁘고 차례에 라이브가 없으면 아무것도 하지 않는다', async () => {
    const h = setupBoard()
    const release = h.hold('listPosts')

    h.run(list())
    expect(startBoardListing(h.deps, scene(h), boardItem({}), 'l1')).toEqual([])
    h.registry.remove(CHAR_ID)
    release()
    await settle()

    expect(h.store.listPosts).toHaveBeenCalledTimes(1)
    expect(h.sentTo()).toHaveLength(1)
    expect(h.sentTo(OTHER_ID)).toEqual([observed('list')])
  })

  it('type 표 밖이면 통지 뒤 invalidBoard를 반환값으로 준다', () => {
    const h = setupBoard()

    expect(startBoardListing(h.deps, scene(h), boardItem({ type: 99 }), 'l1')).toEqual(
      ruleError('잘못된 게시판입니다.', 'l1'),
    )
    expect(h.sentTo(OTHER_ID)).toEqual([observed('list')])
  })
})
