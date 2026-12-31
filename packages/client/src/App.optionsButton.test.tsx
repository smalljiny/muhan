import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { App } from './App'
import { driveToEntered, driveToSelecting, emit, makeFakeSocket } from './test/appHarness.testutil'
import { openExtraInputs } from './test/extraInputs.testutil'
import {
  commandTexts,
  disconnect,
  gameLog,
  input,
  OPTIONS,
  renderWith,
  tables,
} from './test/optionsTable.testutil'
import { openSettings } from './test/settingsPanel.testutil'
import { stubViewport, type FakeViewport } from './test/viewport.testutil'

// `설정` 버튼(web-client-options-table 스펙 §3.4)과 폼이 빠진 추가 입력(§3.5). 좁은 화면에서는 `설정` 패널의 `캐릭터 설정`이
// 같은 일을 한다(mobile-menu 스펙 §3.4).

const PHONE = 390
const DESKTOP = 1440
const WIDTHS = [
  ['넓은 화면', DESKTOP],
  ['좁은 화면', PHONE],
] as const
const SENT = [{ type: 'character:setOption' }]
const ROW_HEIGHT = 100

let viewport: FakeViewport

beforeEach(() => {
  viewport = stubViewport(DESKTOP)
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

const findButtons = () => screen.queryAllByRole('button', { name: '설정' })
const optionsButton = () => screen.getByRole('button', { name: '설정' })
/** 좁은 화면의 `캐릭터 설정`. 패널이 닫혀 있으면 먼저 연다. 글쓰기 칸이 막아 열리지 않아도 찾는다. */
const sheetOptionsButton = () => {
  openSettings()
  return screen.getByRole('button', { name: '캐릭터 설정', hidden: true })
}
const opener = (name: '방' | '나 · 소지품' | '설정') => screen.getByRole('button', { name })
const tab = (name: string) =>
  within(screen.getByRole('group', { name: '보기' })).getByRole('button', { name })

/** 줄과 표 하나를 100px로 친다. 탭을 바꾸면 로그가 새 요소가 되므로 요소마다 두지 않는다. */
function contentHeight(element: Element): number {
  return element.querySelectorAll('[data-event-type], [data-command]').length * ROW_HEIGHT
}
function installScrollModel(): void {
  vi.spyOn(Element.prototype, 'scrollHeight', 'get').mockImplementation(function (this: Element) {
    return contentHeight(this)
  })
  vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(ROW_HEIGHT / 2)
}

describe('App 설정 버튼의 자리', () => {
  it('넓은 화면에는 머리글의 연결 상태 옆에 하나만 있다', () => {
    renderWith()

    expect(findButtons()).toHaveLength(1)
    const status = screen.getByRole('status', { name: '연결 상태' })
    const button = within(screen.getByRole('banner')).getByRole('button', { name: '설정' })
    expect(status.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('좁은 화면의 설정은 패널을 여는 것 하나뿐이고 머리글에는 없다', () => {
    viewport.resize(PHONE)
    renderWith()

    expect(findButtons()).toEqual([opener('설정')])
    expect(screen.getByRole('banner')).not.toContainElement(opener('설정'))
    expect(opener('설정')).toHaveAttribute('aria-controls', 'settings-panel')
  })

  it.each(WIDTHS)('%s: 진입하기 전에는 없다', (_name, width) => {
    viewport.resize(width)
    const socket = makeFakeSocket()
    render(<App socketFactory={() => socket} />)
    expect(screen.getByText('연결 중…')).toBeInTheDocument()
    expect(findButtons()).toEqual([])

    driveToSelecting(socket)
    expect(screen.getByRole('button', { name: /^용사 Lv/ })).toBeInTheDocument()
    expect(findButtons()).toEqual([])

    emit(socket, { type: 'session:entered', characterId: 'c1' })
    expect(findButtons()).toHaveLength(1)
  })
})

describe.each([
  ['넓은 화면', DESKTOP, optionsButton],
  ['좁은 화면', PHONE, sheetOptionsButton],
] as const)('App 설정 버튼 누르기: %s', (_name, width, optionsButton) => {
  beforeEach(() => {
    viewport.resize(width)
  })

  it('친 것과 같은 프레임, 명령 줄, 기억이 남고 쓰던 글을 지우지 않는다', async () => {
    const { user, socket, frames } = renderWith()
    await user.type(input(), '쓰던 글')

    await user.click(optionsButton())

    expect(frames()).toEqual(SENT)
    expect(commandTexts()).toEqual(['설정'])
    expect(input()).toHaveValue('쓰던 글')
    emit(socket, OPTIONS)
    expect(tables()).toHaveLength(1)

    await user.clear(input())
    await user.keyboard('{ArrowUp}')
    expect(input()).toHaveValue('설정')
  })

  it.each(['전투', '대화'])('%s 탭에서 누르면 전체 탭의 바닥에 표가 보인다', async (from) => {
    installScrollModel()
    const { user, socket } = renderWith(OPTIONS, OPTIONS)
    await user.click(tab(from))
    expect(tables()).toEqual([])

    await user.click(optionsButton())

    expect(tab('전체')).toHaveAttribute('aria-pressed', 'true')
    expect(tab(from)).toHaveAttribute('aria-pressed', 'false')
    expect(commandTexts()).toEqual(['설정'])
    expect(gameLog().scrollTop).toBe(contentHeight(gameLog()))

    emit(socket, OPTIONS)
    expect(tables()).toHaveLength(3)
    expect(gameLog().scrollTop).toBe(contentHeight(gameLog()))
  })

  it('전체 탭에서 위를 보던 중에 눌러도 바닥으로 내린다', async () => {
    installScrollModel()
    const { user, socket } = renderWith(OPTIONS, OPTIONS)
    const log = gameLog()
    log.scrollTop = 20

    await user.click(optionsButton())
    expect(gameLog()).toBe(log)
    expect(log.scrollTop).toBe(contentHeight(log))

    emit(socket, OPTIONS)
    expect(tables()).toHaveLength(3)
    expect(log.scrollTop).toBe(contentHeight(log))
  })

  it('미연결이면 못 쓰고, 다시 이어지면 쓴다', async () => {
    const { user, socket, frames } = renderWith()
    expect(optionsButton()).toBeEnabled()

    disconnect(socket)
    expect(optionsButton()).toBeDisabled()
    fireEvent.click(optionsButton())
    expect(frames()).toEqual([])
    expect(commandTexts()).toEqual([])

    const reconnect = width === PHONE ? '끊김, 눌러서 다시 연결' : '재연결'
    await user.click(screen.getByRole('button', { name: reconnect }))
    driveToEntered(socket)
    expect(optionsButton()).toBeEnabled()
  })

  it('글을 쓰는 동안에는 못 쓰고, 다 쓰면 다시 쓴다', async () => {
    const { user, socket, frames } = renderWith()

    emit(socket, { type: 'board:composing' })
    expect(optionsButton()).toBeDisabled()
    fireEvent.click(optionsButton())
    expect(frames()).toEqual([])

    await user.click(screen.getByRole('button', { name: '그만두기' }))
    expect(optionsButton()).toBeEnabled()
  })
})

describe('App 설정 버튼을 이어서 누르기', () => {
  it('이어서 누른 클릭과 누르고 있는 Enter는 한 번만 보낸다', async () => {
    const { user, frames } = renderWith()

    await user.dblClick(optionsButton())
    expect(frames()).toEqual(SENT)
    expect(commandTexts()).toEqual(['설정'])

    expect(optionsButton()).toHaveFocus()
    await user.keyboard('{Enter>3/}')
    expect(frames()).toEqual([...SENT, ...SENT])
    expect(commandTexts()).toEqual(['설정', '설정'])
  })

  it('좁은 화면의 캐릭터 설정도 한 번만 보낸다', async () => {
    viewport.resize(PHONE)
    const { user, frames } = renderWith()

    await user.dblClick(sheetOptionsButton())
    expect(frames()).toEqual(SENT)

    const button = sheetOptionsButton()
    act(() => button.focus())
    await user.keyboard('{Enter>3/}')
    expect(frames()).toEqual([...SENT, ...SENT])
    // 첫 Enter에 패널이 닫혀 이어지는 Enter는 여는 버튼에 간다. 그것이 패널을 다시 열지 않는다.
    expect(opener('설정')).toHaveAttribute('aria-expanded', 'false')
    expect(opener('설정')).toHaveFocus()
    expect(commandTexts()).toEqual(['설정', '설정'])
  })
})

describe('App 좁은 화면의 설정 버튼과 패널', () => {
  it.each(['방', '나 · 소지품'] as const)('연 %s 패널을 닫는다', (name) => {
    viewport.resize(PHONE)
    const { frames } = renderWith()
    fireEvent.click(opener(name))
    expect(opener(name)).toHaveAttribute('aria-expanded', 'true')

    // 누른 버튼에 초점을 주지 않는 브라우저처럼 초점을 옮기지 않고 누른다.
    fireEvent.click(optionsButton())
    expect(opener(name)).toHaveAttribute('aria-expanded', 'false')
    expect(frames()).toEqual([])

    fireEvent.click(sheetOptionsButton())
    expect(opener(name)).toHaveAttribute('aria-expanded', 'false')
    expect(opener('설정')).toHaveAttribute('aria-expanded', 'false')
    expect(frames()).toEqual(SENT)
  })
})

describe('App 화면 폭이 바뀔 때의 설정 버튼', () => {
  it('초점이 있었으면 새로 생긴 설정 버튼으로 옮긴다', () => {
    renderWith()
    act(() => optionsButton().focus())

    for (const width of [PHONE, DESKTOP, PHONE]) {
      const before = optionsButton()
      viewport.resize(width)

      expect(before).not.toBeInTheDocument()
      expect(findButtons()).toHaveLength(1)
      expect(optionsButton()).toHaveFocus()
    }
  })

  it('초점이 다른 곳으로 갔으면 옮기지 않는다', () => {
    renderWith()
    act(() => optionsButton().focus())
    act(() => input().focus())

    for (const width of [PHONE, DESKTOP]) {
      viewport.resize(width)
      expect(input()).toHaveFocus()
    }
  })

  it('초점이 있는 채로 끊겼다가 다시 들어왔으면 가져오지 않는다', () => {
    const { socket } = renderWith()
    act(() => optionsButton().focus())
    disconnect(socket)
    fireEvent.click(screen.getByRole('button', { name: '재연결' }))
    driveToEntered(socket)
    expect(document.body).toHaveFocus()

    viewport.resize(PHONE)

    expect(document.body).toHaveFocus()
  })

  it('초점이 있던 적이 없으면 가져오지 않는다', () => {
    renderWith()

    for (const width of [PHONE, DESKTOP]) {
      viewport.resize(width)
      expect(document.body).toHaveFocus()
    }
  })
})

describe('App 추가 입력', () => {
  it('도망수치 폼이 없고 채널 표시, 글자 크기, 이야기 소리만 남는다', async () => {
    const { user } = renderWith()
    openExtraInputs()

    const extra = within(screen.getByText('추가 입력').closest('details')!)
    for (const role of ['textbox', 'combobox', 'button'] as const) {
      expect(extra.queryAllByRole(role)).toEqual([])
    }
    const channelGroup = extra.getByRole('group', { name: '채널 표시' })
    const channels = within(channelGroup).getAllByRole('checkbox')
    expect(channels).toHaveLength(11)
    expect(extra.getAllByRole('checkbox')).toHaveLength(12)
    await user.click(channels[0]!)
    expect(channels[0]).not.toBeChecked()
    expect(extra.getByRole('group', { name: '글자 크기' })).toBeVisible()
    expect(extra.getByRole('checkbox', { name: '이야기가 오면 소리 내기' })).toBeVisible()
  })
})
