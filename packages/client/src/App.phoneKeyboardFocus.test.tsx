import { act, fireEvent, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { emit } from './test/appHarness.testutil'
import { menuButton, pickMenu } from './test/gameMenu.testutil'
import { disconnect, gameLog, input } from './test/optionsTable.testutil'
import {
  button,
  expectButtonState,
  expectDialogButtonState,
  expectTypingState,
  openAndWrite,
  PHONE,
  queryButton,
  renderRoom,
  roomOf,
  tap,
  TELL,
  write,
} from './test/phoneKeyboard.testutil'
import { closeButton, map, mapButton, openMap, renderGame } from './test/regionMapApp.testutil'
import { stubViewport, type FakeViewport } from './test/viewport.testutil'
import { stubVisualViewport } from './test/visualViewport.testutil'

// 터치 화면에서 입력줄이나 `입력`이 사라지고 나타날 때 초점이 문서 처음으로 돌아가지 않는지 본다. 되찾은 초점이
// 입력란으로 가면 화면 키보드가 뜨므로, 버튼 상태에서는 늘 버튼에 있어야 한다.

const DESKTOP = 1440
const SCREEN_HEIGHT = 664
const DIALOG = { type: 'family:composing', step: 'leave' }

let viewport: FakeViewport

beforeEach(() => {
  viewport = stubViewport(PHONE, { coarse: true })
})

afterEach(() => {
  vi.unstubAllGlobals()
})

const focus = (element: HTMLElement) => act(() => element.focus())
const writeAndClose = (text: string) => {
  openAndWrite(text)
  tap('닫기')
}

describe('App 터치 배치에서 벗어나거나 들어갈 때의 초점', () => {
  const leaving = [
    ['1440으로 넓히면', () => viewport.resize(DESKTOP)],
    ['주된 입력이 마우스로 바뀌면', () => viewport.setCoarse(false)],
  ] as const
  const places = [
    ['입력란', () => openAndWrite('안녕'), input],
    ['닫기', () => openAndWrite('안녕'), () => button('닫기')],
    ['입력', () => writeAndClose('안녕'), () => button('입력')],
    ['고른 말', () => writeAndClose('안녕'), () => button('안녕 지우기')],
  ] as const
  const cases = leaving.flatMap(([how, leave]) =>
    places.map(([name, prepare, place]) => ({ how, leave, name, prepare, place })),
  )

  it.each(cases)(
    '$name에 초점을 둔 채 $how 입력란에 있고 글이 남는다',
    ({ leave, prepare, place }) => {
      renderRoom()
      prepare()
      focus(place())

      leave()

      expect(input()).toHaveFocus()
      expect(input()).toHaveValue('안녕')
      expect(queryButton('입력')).toBeNull()
    },
  )

  it.each(leaving)('%s 늘 있는 보내기의 초점은 그대로다', (_how, leave) => {
    renderRoom()
    openAndWrite('안녕')
    focus(button('보내기'))
    leave()
    expect(button('보내기')).toHaveFocus()
  })

  it('이야기 버튼에 초점을 둔 채 넓히면 입력란에 있다', () => {
    renderRoom()
    openAndWrite('타이 안녕')
    focus(button(TELL))
    viewport.resize(DESKTOP)
    expect(input()).toHaveFocus()
  })

  it.each([
    ['입력란', input],
    ['보내기', () => button('보내기')],
  ])('넓은 화면의 %s에서 손가락으로 쓰는 390이 되면 입력에 있다', (_name, place) => {
    viewport.resize(DESKTOP)
    renderRoom()
    write('안녕')
    focus(place())

    viewport.resize(PHONE)

    expectButtonState()
    expect(button('입력')).toHaveFocus()
    expect(button('안녕 지우기')).toBeInTheDocument()
  })

  it.each([
    ['입력란', input],
    ['보내기', () => button('보내기')],
  ])('한 줄 대화 중이면 %s의 초점을 메뉴로 옮겨, 다시 두드리면 열린다', (_name, place) => {
    viewport.resize(DESKTOP)
    renderRoom(DIALOG)
    write('예')
    focus(place())

    viewport.resize(PHONE)

    expectDialogButtonState()
    expect(menuButton()).toHaveFocus()
    expect(input()).toHaveValue('예')
    focus(input())
    expectTypingState()
  })

  it('폭은 그대로이고 주된 입력만 손가락으로 바뀌어도 같다', () => {
    viewport.setCoarse(false)
    renderRoom()
    focus(input())
    viewport.setCoarse(true)
    expectButtonState()
    expect(button('입력')).toHaveFocus()
  })

  it('메뉴와 지도의 짝은 그대로다', () => {
    renderRoom()
    focus(menuButton())
    viewport.resize(DESKTOP)
    expect(mapButton()).toHaveFocus()
    viewport.resize(PHONE)
    expect(menuButton()).toHaveFocus()
  })

  it('로그에 있던 초점은 오가도 그대로다', () => {
    renderRoom()
    openAndWrite('안녕')
    focus(gameLog())
    for (const width of [DESKTOP, PHONE]) {
      viewport.resize(width)
      expect(gameLog()).toHaveFocus()
    }
  })
})

describe('App 터치 화면에서 지도를 닫은 뒤의 초점', () => {
  const closings = [
    ['닫기로', () => tapElement(closeButton())],
    ['Esc로', () => fireEvent.keyDown(document.activeElement!, { key: 'Escape' })],
  ] as const
  const tapElement = (element: HTMLElement) => fireEvent.click(element, { detail: 1 })

  /** 입력줄을 열어 `지도`를 친다. 답은 오지 않았다. */
  async function askByCommand() {
    const game = renderGame()
    tap('입력')
    await game.byCommand()
    return game
  }

  it.each(closings)('버튼 상태에서 %s 닫으면 입력에 있다', async (_name, close) => {
    const { answer } = await askByCommand()
    tap('닫기')
    answer()
    expect(openMap()).toHaveFocus()

    close()

    expect(map()).toBeNull()
    expectButtonState()
    expect(button('입력')).toHaveFocus()
  })

  it.each(closings)('입력 상태에서 %s 닫으면 입력란에 있다', async (_name, close) => {
    const { answer } = await askByCommand()
    answer()
    expect(openMap()).toHaveFocus()

    close()

    expectTypingState()
    expect(input()).toHaveFocus()
  })

  it('키보드가 내려가도 초점이 지도에 있고, 닫으면 입력에 있다', async () => {
    const visible = stubVisualViewport(SCREEN_HEIGHT)
    const { answer } = await askByCommand()
    visible.change({ height: 450 })
    answer()

    visible.change({ height: SCREEN_HEIGHT })
    expect(openMap()).toHaveFocus()

    closings[0][1]()
    expectButtonState()
    expect(button('입력')).toHaveFocus()
  })

  it('버튼 상태의 한 줄 대화 중이면 입력란이 아니라 메뉴에 있다', async () => {
    const { socket, answer } = await askByCommand()
    tap('닫기')
    emit(socket, DIALOG)
    answer()

    closings[0][1]()

    expectDialogButtonState()
    expect(menuButton()).toHaveFocus()
  })

  describe('방 패널이 메뉴를 덮은 한 줄 대화 중', () => {
    /** 명령으로 청한 답이 방 패널을 연 뒤에 온다. */
    async function openOverRoomPanel() {
      const game = await askByCommand()
      tap('닫기')
      emit(game.socket, DIALOG)
      pickMenu('방')
      game.answer()
      expect(openMap()).toHaveFocus()
      return game
    }

    it('닫으면 방 패널의 지도에 있다', async () => {
      await openOverRoomPanel()
      closings[0][1]()
      expect(mapButton()).toHaveFocus()
    })

    it('소켓이 끊겨 그 지도도 못 쓰면 방 패널에 있다', async () => {
      const { socket } = await openOverRoomPanel()
      disconnect(socket)
      expect(map()).toBeNull()
      expect(document.getElementById('room-panel')).toHaveFocus()
    })
  })

  it('명령으로 청하고 방 패널을 연 뒤 답이 왔으면, 닫을 때 입력에 있다', async () => {
    const { answer } = await askByCommand()
    tap('닫기')
    pickMenu('방')
    answer()
    closings[0][1]()
    expect(button('입력')).toHaveFocus()
  })

  it('입력 상태의 한 줄 대화 중이면 입력란에 있다', async () => {
    const { socket, answer } = await askByCommand()
    emit(socket, DIALOG)
    answer()

    closings[0][1]()

    expectTypingState()
    expect(input()).toHaveFocus()
  })

  it('메뉴로 청하고 입력줄을 연 사이 답이 왔으면, 닫을 때 입력란에 있다', async () => {
    const { byButton, answer } = renderGame()
    await byButton()
    tap('입력')
    answer()
    expect(openMap()).toHaveFocus()

    closings[0][1]()

    expectTypingState()
    expect(input()).toHaveFocus()
  })

  it.each([
    ['버튼 상태면 입력', () => tap('닫기'), () => button('입력')],
    ['입력 상태면 입력란', () => {}, input],
  ])('소켓이 끊겨 닫히면, %s에 있다', async (_name, prepare, target) => {
    const { socket, answer } = await askByCommand()
    prepare()
    answer()

    disconnect(socket)

    expect(map()).toBeNull()
    expect(target()).toHaveFocus()
  })
})

describe('App 터치 화면에서 누르거나 보던 것이 사라질 때의 초점', () => {
  it('입력 상태에서 소켓이 끊겨도 입력 상태, 글, 초점이 남는다', () => {
    const { socket } = renderRoom()
    openAndWrite('안녕')
    const before = input()

    disconnect(socket)

    expectTypingState()
    expect(input()).toBe(before)
    expect(before).toHaveValue('안녕')
    expect(before).toHaveFocus()
  })

  it.each([
    ['보내기', () => button('보내기')],
    ['이야기 버튼', () => button(TELL)],
  ])('소켓이 끊겨 못 쓰게 된 %s의 초점은 입력란으로 간다', (_name, place) => {
    const { socket } = renderRoom()
    openAndWrite('타이 안녕')
    focus(place())
    disconnect(socket)
    expect(input()).toHaveFocus()
  })

  it.each([
    ['입력란', input],
    ['닫기', () => button('닫기')],
  ])('%s에 초점을 둔 채 글쓰기 칸이 열리면 칸에 있다', (_name, place) => {
    const { socket } = renderRoom()
    tap('입력')
    focus(place())
    emit(socket, { type: 'mail:composing', recipient: '나래' })
    expect(screen.getByRole('textbox', { name: '내용' })).toHaveFocus()
  })

  it('이야기 버튼을 키보드로 누르면 입력란에 있다', async () => {
    const { user } = renderRoom()
    openAndWrite('타이 안녕')
    focus(button(TELL))
    await user.keyboard('{Enter}')
    expectTypingState()
    expect(input()).toHaveFocus()
  })

  it('이야기할 사람이 나가 버튼이 사라지면 입력란에 있다', () => {
    const { socket } = renderRoom()
    openAndWrite('타이 안녕')
    focus(button(TELL))
    emit(socket, roomOf())
    expect(queryButton(TELL)).toBeNull()
    expect(input()).toHaveFocus()
  })

  it.each([
    ['입력', () => {}, () => button('입력')],
    ['고른 말', () => writeAndClose('안녕'), () => button('안녕 지우기')],
  ])('%s에 초점을 둔 채 한 줄 대화가 열리면 메뉴에 있다', (_name, prepare, place) => {
    const { socket } = renderRoom()
    prepare()
    focus(place())

    emit(socket, DIALOG)

    expectDialogButtonState()
    expect(menuButton()).toHaveFocus()
  })

  it('버튼 상태에서 보내기로 답해 대화가 끝나면 입력에 있다', async () => {
    const { user, frames } = renderRoom(DIALOG)
    write('예')
    focus(button('보내기'))

    await user.keyboard('{Enter}')

    expect(frames()).toEqual([{ type: 'family:leave' }])
    expectButtonState()
    expect(button('입력')).toHaveFocus()
  })

  it('이름 버튼을 키보드로 누르면 입력에 있다', async () => {
    const { user } = renderRoom()
    focus(button('들쥐'))
    await user.keyboard('{Enter}')
    expectButtonState()
    expect(button('입력')).toHaveFocus()
  })

  it('로그에 있던 초점은 대화가 열리고 끝나도 그대로다', () => {
    const { socket } = renderRoom()
    focus(gameLog())
    emit(socket, DIALOG)
    expect(gameLog()).toHaveFocus()
    emit(socket, { type: 'session:entered', characterId: 'c2' })
    expect(gameLog()).toHaveFocus()
  })

  it('마우스로 쓰는 좁은 화면에서는 못 쓰게 된 보내기의 초점을 옮기지 않는다', () => {
    viewport.setCoarse(false)
    const { socket } = renderRoom()
    focus(button('보내기'))
    disconnect(socket)
    expect(input()).not.toHaveFocus()
  })
})
