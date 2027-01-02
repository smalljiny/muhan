import { cleanup, fireEvent, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { alignClocks } from './test/alignedClock.testutil'
import { emit } from './test/appHarness.testutil'
import { commandTexts, input, renderWith, suggestionLabels } from './test/optionsTable.testutil'
import {
  button,
  openAndWrite,
  PHONE,
  queryButton,
  queryInput,
  tap,
  write,
} from './test/phoneKeyboard.testutil'
import { makeCreatures, makeRoom, roomEvent } from './test/roomFixtures.testutil'
import { stubViewport } from './test/viewport.testutil'
import type { RoomState } from './transport/roomState'

// 상점, 은행, 우체국, 게시판의 추천 버튼(docs/specs/transport-shell.md 「시설의 명령」)을 누르면 나가는 프레임과 로그에 남는 글.
// 우체국에서 이름을 쓴 때의 `편지보내기`도 본다. 터치 배치에서는 입력줄을 닫아야 추천 줄이 돌아온다.
// 추천의 차례와 이름의 수는 suggestions.test.ts가, 좁은 화면에서 보이는 자리는 e2e/roomServices.spec.ts가, 글쓰기 칸이
// 열린 뒤의 동작은 추천의 `써`를 거듭 누른 때를 빼고 App.board.test.tsx가 본다.

type Service = RoomState['services'][number]

const DESKTOP = 1440

const BUTTONS: readonly [string, Service, object][] = [
  ['품목', 'shop', { type: 'item:shop', action: 'list' }],
  ['잔액', 'bank', { type: 'item:bank', action: 'balance' }],
  ['보관물', 'bank', { type: 'item:bank', action: 'list' }],
  ['편지받기', 'post', { type: 'mail:read' }],
  ['게시판', 'board', { type: 'board:list' }],
  ['써', 'board', { type: 'board:compose' }],
]

const roomWith = (...services: readonly Service[]) =>
  roomEvent(makeRoom({ services: [...services] }))

afterEach(() => {
  vi.unstubAllGlobals()
})

describe.each([
  ['넓은 화면', DESKTOP, false],
  ['터치 배치', PHONE, true],
] as const)('App 시설의 명령 버튼 — %s', (_name, width, coarse) => {
  it.each(BUTTONS)(
    '%s: 누르면 그 명령이 나가고 로그에 글이 남는다',
    async (label, service, frame) => {
      stubViewport(width, { coarse })
      const { user, frames } = renderWith(roomWith(service))

      await user.click(button(label))

      expect(frames()).toEqual([frame])
      expect(commandTexts()).toEqual([label])
    },
  )

  it.each<[string, Service]>([
    ['품목', 'shop'],
    ['게시판', 'board'],
  ])('%s: 시설이 없는 방으로 옮기면 사라진다', (label, service) => {
    stubViewport(width, { coarse })
    const { socket } = renderWith(roomWith(service))
    expect(button(label)).toBeInTheDocument()

    emit(socket, roomWith())

    expect(queryButton(label)).toBeNull()
  })

  // 글이 없는 게시판에는 표가 없어 추천의 `써`가 글을 쓰는 길이다.
  it('글이 없는 게시판에서 써를 눌러 허락을 받으면 글쓰기 칸이 열린다', async () => {
    stubViewport(width, { coarse })
    const { user, socket, frames } = renderWith(roomWith('board'), {
      type: 'board:listing',
      entries: [],
    })

    await user.click(button('써'))
    expect(frames()).toEqual([{ type: 'board:compose' }])
    expect(screen.queryByRole('textbox', { name: '내용' })).toBeNull()
    emit(socket, { type: 'board:composing' })

    expect(screen.getByRole('textbox', { name: '내용' })).toBeInTheDocument()
  })

  // 휴대폰의 연속 탭은 탭마다 detail이 1이라 둘째도 나간다.
  it('써를 두 번 눌러 허락이 두 번 와도 쓰던 제목과 글이 남는다', async () => {
    stubViewport(width, { coarse })
    const { user, socket, frames } = renderWith(roomWith('board'))
    fireEvent.click(button('써'), { detail: 1 })
    fireEvent.click(button('써'), { detail: 1 })
    expect(frames()).toEqual([{ type: 'board:compose' }, { type: 'board:compose' }])
    emit(socket, { type: 'board:composing' })
    await user.type(screen.getByRole('textbox', { name: '제목' }), '공지')
    await user.type(screen.getByRole('textbox', { name: '내용' }), '쓰던 글')

    emit(socket, { type: 'board:composing' })

    expect(screen.getByRole('textbox', { name: '제목' })).toHaveValue('공지')
    expect(screen.getByRole('textbox', { name: '내용' })).toHaveValue('쓰던 글')
  })
})

describe('App 시설의 명령 버튼', () => {
  it.each(BUTTONS)(
    '%s: 넓은 화면에서 글을 친 것과 프레임과 명령 줄이 같다',
    async (label, service) => {
      stubViewport(DESKTOP)
      const traceOf = async (
        act: (user: ReturnType<typeof renderWith>['user']) => Promise<void>,
      ) => {
        const { user, frames } = renderWith(roomWith(service))
        await act(user)
        const trace = { frames: frames(), commands: commandTexts() }
        cleanup()
        return trace
      }

      const typed = await traceOf((user) => user.type(input(), `${label}{Enter}`))
      expect(typed.frames).toHaveLength(1)
      const pressed = await traceOf((user) => user.click(button(label)))

      expect(pressed).toEqual(typed)
    },
  )

  it('터치 배치의 상점에서 대상이 넷이면 이름 셋 뒤에 더 보기가 있다', () => {
    stubViewport(PHONE, { coarse: true })
    const creatures = makeCreatures(['들쥐', '늑대', '토끼', '여우'])
    renderWith(roomEvent(makeRoom({ creatures, occupants: [], items: [], services: ['shop'] })))

    expect(suggestionLabels()).toEqual([
      ...['도망', '봐', '소지품', '품목', '도움말'],
      ...['들쥐›', '늑대›', '토끼›', '더 보기›', '숨어'],
    ])
  })
})

const MAIL = '편지보내기'
const MAIL_TEXT = '철수 편지보내기'
const COMPOSE = { type: 'mail:compose', recipient: '철수' }

/** 터치 배치에서 글을 쓰고 입력줄을 닫아 추천 줄을 되돌린다. */
const writeAndClose = (text: string) => {
  openAndWrite(text)
  tap('닫기')
}

describe.each([
  ['넓은 화면', DESKTOP, false, write],
  ['터치 배치', PHONE, true, writeAndClose],
] as const)('App 우체국에서 이름을 쓴 편지보내기 — %s', (_name, width, coarse, writeName) => {
  it('누르면 그 이름으로 한 번 나가고, 글이 로그에 남으며, 입력줄이 빈다', async () => {
    stubViewport(width, { coarse })
    const { user, socket, frames } = renderWith(roomWith('post'))
    writeName('철수')

    await user.click(button(MAIL))

    expect(frames()).toEqual([COMPOSE])
    expect(commandTexts()).toEqual([MAIL_TEXT])
    if (queryInput() === null) tap('입력')
    expect(input()).toHaveValue('')

    emit(socket, { type: 'mail:composing', recipient: '철수' })
    expect(screen.getByText('철수에게 편지를 쓰는 중')).toBeInTheDocument()
  })
})

describe('App 우체국에서 이름을 쓴 편지보내기', () => {
  it('넓은 화면에서 글을 친 것과 프레임과 명령 줄이 같다', async () => {
    stubViewport(DESKTOP)
    const typed = renderWith(roomWith('post'))
    await typed.user.type(input(), `${MAIL_TEXT}{Enter}`)
    const typedTrace = { frames: typed.frames(), commands: commandTexts() }
    expect(typedTrace.frames).toHaveLength(1)
    cleanup()

    const pressed = renderWith(roomWith('post'))
    write('철수')
    await pressed.user.click(button(MAIL))

    expect({ frames: pressed.frames(), commands: commandTexts() }).toEqual(typedTrace)
  })
})

describe('App 터치 배치에서 이름을 쓴 채 우체국을 드나듦', () => {
  alignClocks(1_000_000)

  it('떠난 직후 편지보내기의 자리로 온 말은 나가지 않고, 쉬고 누르면 나간다', () => {
    stubViewport(PHONE, { coarse: true })
    const { socket, frames } = renderWith(roomWith('post'))
    writeAndClose('철수')
    expect(button(MAIL)).toBeInTheDocument()

    vi.setSystemTime(1_005_000)
    emit(socket, roomWith())
    expect(queryButton(MAIL)).toBeNull()
    vi.setSystemTime(1_005_699)
    tap('말')
    expect(frames()).toEqual([])
    expect(button('철수 지우기')).toBeInTheDocument()

    vi.setSystemTime(1_005_699 + 700)
    tap('말')
    expect(frames()).toEqual([{ type: 'chat:message', channel: 'say', text: '철수' }])
  })

  // 글쓰기 칸을 열 뿐이고 `그만두기`로 닫을 수 있다.
  it('들어온 직후 말의 자리로 온 편지보내기는 바로 나간다', () => {
    stubViewport(PHONE, { coarse: true })
    const { socket, frames } = renderWith(roomWith())
    writeAndClose('철수')
    expect(queryButton(MAIL)).toBeNull()

    vi.setSystemTime(1_005_000)
    emit(socket, roomWith('post'))
    tap(MAIL)

    expect(frames()).toEqual([COMPOSE])
  })
})
