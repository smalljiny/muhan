import { cleanup, fireEvent, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { emit } from './test/appHarness.testutil'
import { commandTexts, input, renderWith, suggestionLabels } from './test/optionsTable.testutil'
import { button, PHONE, queryButton } from './test/phoneKeyboard.testutil'
import { makeCreatures, makeRoom, roomEvent } from './test/roomFixtures.testutil'
import { stubViewport } from './test/viewport.testutil'
import type { RoomState } from './transport/roomState'

// 상점, 은행, 우체국, 게시판의 추천 버튼(docs/specs/transport-shell.md 「시설의 명령」)을 누르면 나가는 프레임과 로그에 남는 글.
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
