import { act, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { App } from './App'
import { alignClocks } from './test/alignedClock.testutil'
import { driveToEntered, emit, makeFakeSocket } from './test/appHarness.testutil'
import { disconnect, input } from './test/optionsTable.testutil'
import { PHONE, queryInput, tap, write } from './test/phoneKeyboard.testutil'
import { makeRoom, roomEvent } from './test/roomFixtures.testutil'
import { openSettings } from './test/settingsPanel.testutil'
import { stubViewport, type FakeViewport } from './test/viewport.testutil'
import type { SocketLike } from './transport/wsClient'

// 터치 배치의 `설정` 패널에서 자주 쓰는 명령을 넣고 빼는 구역(favorite-command-buttons 스펙 §3.3). 후보를 고르는 조건은
// favoriteCommands.test.ts가, 저장값의 모양은 favoriteCommandsStorage.test.ts가 본다.

const DESKTOP = 1440
const STORAGE_KEY = 'muhan:favoriteCommands:c1:v1'
const FULL = '다섯 개까지 넣을 수 있습니다'
const NO_FAVORITES = '아래에서 골라 넣으면 버튼으로 나옵니다'
const NO_RECENT = '명령을 한 번 쓰면 여기서 고를 수 있습니다'
const DIALOG = { type: 'family:composing', step: 'leave' }
const FOUR = ['하나 주워', '둘 주워', '셋 주워', '넷 주워']

let viewport: FakeViewport

beforeEach(() => {
  localStorage.removeItem(STORAGE_KEY)
  viewport = stubViewport(PHONE, { coarse: true })
})

afterEach(() => {
  vi.unstubAllGlobals()
})

const store = (...commands: readonly string[]) =>
  localStorage.setItem(STORAGE_KEY, JSON.stringify({ commands }))
const stored = () => JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null') as unknown

/** 입력줄을 열어 명령을 차례로 보내고 닫는다. */
function run(...lines: readonly string[]): void {
  if (queryInput() === null) tap('입력')
  for (const line of lines) {
    write(line)
    const { form } = input()
    if (form === null) throw new Error('입력줄의 폼이 없다')
    fireEvent.submit(form)
  }
  tap('닫기')
}

/** 진입해 명령을 쓴 뒤 `설정` 패널을 연 화면. */
function renderSettings(history: readonly string[] = [], ...events: readonly unknown[]) {
  const send = vi.fn<(data: string) => void>()
  const socket: SocketLike = { ...makeFakeSocket(), send }
  render(<App socketFactory={() => socket} onLogout={() => Promise.resolve(false)} />)
  driveToEntered(socket)
  emit(socket, roomEvent(makeRoom()))
  for (const event of events) emit(socket, event)
  if (history.length > 0) run(...history)
  openSettings()
  return { user: userEvent.setup(), socket, send }
}

const settingsPanel = () => {
  const panel = document.getElementById('settings-panel')
  if (panel === null) throw new Error('설정 패널이 없다')
  return panel
}
const querySection = () => screen.queryByRole('region', { name: '자주 쓰는 명령' })
const section = () => screen.getByRole('region', { name: '자주 쓰는 명령' })
const button = (name: string) => within(section()).getByRole<HTMLButtonElement>('button', { name })
/** 목록의 행에 보이는 명령의 글. 목록이 없으면 비어 있다. */
const rowsOf = (list: string) => {
  const found = within(section()).queryByRole('list', { name: list })
  if (found === null) return []
  return within(found)
    .getAllByRole('listitem')
    .map((row) => row.firstElementChild?.textContent)
}
const favorites = () => rowsOf('자주 쓰는 명령')
const recent = () => rowsOf('최근에 쓴 명령')
/** 휴대폰의 연속 탭은 탭마다 detail이 1이다. */
const press = (name: string) => fireEvent.click(button(name), { detail: 1 })

describe('App 설정 패널의 자주 쓰는 명령', () => {
  it('이야기 소리의 뒤, 로그아웃의 앞에 있다', () => {
    renderSettings()

    const controls = [
      within(settingsPanel()).getByRole('checkbox', { name: '이야기가 오면 소리 내기' }),
      section(),
      within(settingsPanel()).getByRole('button', { name: '로그아웃' }),
    ]

    const inOrder = [...settingsPanel().querySelectorAll('*')].filter((it) =>
      controls.some((control) => control === it),
    )
    expect(inOrder).toEqual(controls)
  })

  it('넣은 것도 쓴 명령도 없으면 두 안내만 보인다', () => {
    renderSettings()

    expect(section()).toHaveTextContent(NO_FAVORITES)
    expect(section()).toHaveTextContent(NO_RECENT)
    expect(section()).not.toHaveTextContent(FULL)
    expect(within(section()).queryAllByRole('button')).toEqual([])
  })

  it('넣기를 누르면 목록의 끝에 가고 후보에서 빠지며, 보내는 것은 없다', () => {
    store('회복수 마셔')
    const { send } = renderSettings(['도움말', '모두 주워'])
    const before = send.mock.calls.length
    expect(recent()).toEqual(['모두 주워', '도움말'])
    expect(button('모두 주워 넣기')).toHaveTextContent(/^넣기$/)

    press('모두 주워 넣기')

    expect(favorites()).toEqual(['회복수 마셔', '모두 주워'])
    expect(recent()).toEqual(['도움말'])
    expect(stored()).toEqual({ commands: ['회복수 마셔', '모두 주워'] })
    expect(section()).not.toHaveTextContent(NO_FAVORITES)
    expect(send).toHaveBeenCalledTimes(before)
  })

  it('빼기를 누르면 그 명령만 빠지고, 쓴 적이 있으면 후보로 돌아간다', () => {
    store('회복수 마셔', '모두 주워', '도움말')
    const { send } = renderSettings(['모두 주워'])
    const before = send.mock.calls.length
    expect(recent()).toEqual([])
    expect(button('모두 주워 빼기')).toHaveTextContent(/^빼기$/)

    press('모두 주워 빼기')

    expect(favorites()).toEqual(['회복수 마셔', '도움말'])
    expect(recent()).toEqual(['모두 주워'])
    expect(stored()).toEqual({ commands: ['회복수 마셔', '도움말'] })
    expect(send).toHaveBeenCalledTimes(before)
  })

  it('다섯 개가 차면 안내를 보이고 넣기를 모두 못 쓰며, 하나 빼면 다시 쓴다', () => {
    store(...FOUR)
    renderSettings(['도움말', '모두 주워', '회복수 마셔'])
    expect(section()).not.toHaveTextContent(FULL)
    expect(button('도움말 넣기')).toBeEnabled()

    fireEvent.click(button('회복수 마셔 넣기'))

    expect(favorites()).toEqual([...FOUR, '회복수 마셔'])
    expect(section()).toHaveTextContent(FULL)
    expect(button('모두 주워 넣기')).toBeDisabled()
    expect(button('도움말 넣기')).toBeDisabled()

    fireEvent.click(button('둘 주워 빼기'))

    expect(section()).not.toHaveTextContent(FULL)
    expect(button('모두 주워 넣기')).toBeEnabled()
    expect(button('도움말 넣기')).toBeEnabled()
  })

  it.each([
    ['좁지만 주된 입력이 마우스인 화면', () => viewport.setCoarse(false)],
    ['넓은 화면', () => viewport.resize(DESKTOP)],
  ])('%s에는 없다', (_name, change) => {
    store('모두 주워')
    renderSettings(['도움말'])
    expect(favorites()).toEqual(['모두 주워'])
    expect(recent()).toEqual(['도움말'])

    change()

    expect(querySection()).toBeNull()
    expect(screen.queryByText('최근에 쓴 명령')).toBeNull()
  })

  it('미연결이어도 넣고 뺀다', () => {
    store('회복수 마셔')
    const { socket } = renderSettings(['모두 주워'])

    disconnect(socket)
    fireEvent.click(button('모두 주워 넣기'))
    fireEvent.click(button('회복수 마셔 빼기'))

    expect(favorites()).toEqual(['모두 주워'])
    expect(stored()).toEqual({ commands: ['모두 주워'] })
  })

  it('한 줄 대화 중에도 후보가 그대로다', () => {
    const { socket } = renderSettings(['도움말', '모두 주워'])

    emit(socket, DIALOG)

    // 대화가 열렸다. 열리지 않았으면 터치 배치의 버튼 상태에는 입력줄이 없다.
    expect(input()).toBeInTheDocument()
    expect(recent()).toEqual(['모두 주워', '도움말'])
  })

  it('암호를 적은 줄은 후보에도 저장소에도 없다', () => {
    const aliases = {
      type: 'alias:table',
      reason: 'sync',
      entries: [
        { name: '바꿈', body: '$* 암호' },
        { name: '줍기', body: '모두 주워' },
      ],
    }
    renderSettings(['모두 주워', '비밀 암호', '암호 비밀', '비밀 바꿈', '줍기'], aliases)
    // `줍기`는 줄임말 표가 닿아야 후보다.
    expect(recent()).toEqual(['줍기', '모두 주워'])

    press('모두 주워 넣기')

    expect(stored()).toEqual({ commands: ['모두 주워'] })
    expect(Object.values({ ...localStorage }).join('\n')).not.toContain('비밀')
  })
})

describe('App 자주 쓰는 명령을 누른 뒤의 초점', () => {
  const expectFocusInOpenPanel = () => {
    expect(settingsPanel()).toBeVisible()
    expect(settingsPanel()).toContainElement(document.activeElement as HTMLElement | null)
  }

  it.each([
    ['넣기', '모두 주워 넣기', ['회복수 마셔', '모두 주워']],
    ['빼기', '회복수 마셔 빼기', []],
  ])('%s를 키보드로 누르면 버튼은 사라지고 초점은 패널 안에 남는다', async (_name, name, after) => {
    store('회복수 마셔')
    const { user } = renderSettings(['모두 주워'])
    const pressed = button(name)
    act(() => pressed.focus())

    await user.keyboard('{Enter}')

    expect(favorites()).toEqual(after)
    expect(pressed).not.toBeInTheDocument()
    expectFocusInOpenPanel()
  })

  it('다섯째를 넣어 남은 넣기를 모두 못 쓰게 되어도 초점은 패널 안에 남는다', async () => {
    store(...FOUR)
    const { user } = renderSettings(['도움말', '모두 주워'])
    act(() => button('모두 주워 넣기').focus())

    await user.keyboard('{Enter}')

    expect(button('도움말 넣기')).toBeDisabled()
    expectFocusInOpenPanel()
  })

  it('초점이 있던 넣기를 못 쓰게 되면 초점을 패널로 옮긴다', () => {
    store(...FOUR)
    renderSettings(['도움말', '모두 주워'])
    act(() => button('도움말 넣기').focus())

    press('모두 주워 넣기')

    expect(button('도움말 넣기')).toBeDisabled()
    expect(settingsPanel()).toHaveFocus()
  })
})

describe('App 자주 쓰는 명령을 두드리던 손가락', () => {
  alignClocks(1_000_000)

  const wait = (ms: number) => vi.setSystemTime(Date.now() + ms)
  const HISTORY = ['검 주워', '방패 주워', '활 주워']

  it('넣기를 누른 자리로 온 다른 넣기와 빼기는 버리고, 막은 누름부터 700ms를 쉬면 듣는다', () => {
    store('회복수 마셔')
    renderSettings(HISTORY)
    press('활 주워 넣기')
    const after = ['회복수 마셔', '활 주워']
    expect(favorites()).toEqual(after)

    for (let i = 0; i < 5; i += 1) {
      wait(100)
      press('방패 주워 넣기')
      wait(100)
      press('회복수 마셔 빼기')
    }
    wait(699)
    press('방패 주워 넣기')
    expect(favorites()).toEqual(after)
    expect(stored()).toEqual({ commands: after })

    wait(700)
    press('방패 주워 넣기')
    expect(favorites()).toEqual([...after, '방패 주워'])
  })

  it('빼기를 누른 자리로 온 다른 빼기와 넣기도 버린다', () => {
    store('회복수 마셔', '모두 주워')
    renderSettings(HISTORY)
    press('회복수 마셔 빼기')

    wait(100)
    press('모두 주워 빼기')
    wait(100)
    press('활 주워 넣기')
    expect(favorites()).toEqual(['모두 주워'])

    wait(700)
    press('모두 주워 빼기')
    expect(favorites()).toEqual([])
  })

  it('키보드로 누른 것은 막지 않는다', () => {
    renderSettings(HISTORY)
    press('활 주워 넣기')

    wait(100)
    fireEvent.click(button('방패 주워 넣기'), { detail: 0 })

    expect(favorites()).toEqual(['활 주워', '방패 주워'])
  })
})
