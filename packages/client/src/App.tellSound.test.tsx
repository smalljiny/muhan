import { act, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { App } from './App'
import { driveToEntered, driveToResumed, emit, makeFakeSocket } from './test/appHarness.testutil'
import { stubAudioContext } from './test/audioContext.testutil'
import { openExtraInputs } from './test/extraInputs.testutil'
import { disconnect } from './test/optionsTable.testutil'
import type { SocketLike } from './transport/wsClient'

// App 이야기 소리 연결 테스트(tell-sound 스펙 §3.1·§3.3) — `추가 입력`의 체크박스, 저장, 안 보는 사이에 온 이야기의 소리를
// 잇는다. 알리는 때의 자세한 규칙은 GameLog.tellSound.test.tsx가, 소리의 모양은 tellSound.test.ts가 본다.

const STORAGE_KEY = 'muhan:tellSound:v1'
const TOLD = { type: 'chat:told', speakerName: '나래', text: '어디야?' }

const checkbox = () => screen.getByRole('checkbox', { name: '이야기가 오면 소리 내기' })
const tabButton = (label: string) => screen.getByRole('button', { name: new RegExp(`^${label}`) })

function renderApp() {
  const sockets: SocketLike[] = []
  const view = render(
    <App
      socketFactory={() => {
        const socket = makeFakeSocket()
        sockets.push(socket)
        return socket
      }}
    />,
  )
  const latest = () => {
    const socket = sockets.at(-1)
    if (socket === undefined) throw new Error('소켓이 없다')
    return socket
  }
  return { user: userEvent.setup(), latest, unmount: view.unmount }
}

function renderEntered() {
  const app = renderApp()
  driveToEntered(app.latest())
  openExtraInputs()
  return app
}

/** 넘치는 로그의 바닥에서 위로 올린다. */
function scrollUp(): void {
  scrollTop = 100
  fireEvent.scroll(screen.getByRole('log', { name: '기록' }))
}

function hideDocument(): void {
  vi.spyOn(Document.prototype, 'visibilityState', 'get').mockReturnValue('hidden')
  act(() => {
    document.dispatchEvent(new Event('visibilitychange'))
  })
}

const UNSEEN_CASES: readonly [string, () => void][] = [
  ['`전투` 탭을 보는 동안', () => fireEvent.click(tabButton('전투'))],
  ['올려 읽는 동안', scrollUp],
  ['문서가 가려진 동안', hideDocument],
]

let scrollTop = 0
let contexts: ReturnType<typeof stubAudioContext> = []
/** 지금까지 난 소리의 수. */
const sounds = () => contexts.reduce((sum, context) => sum + context.sounds, 0)

beforeEach(() => {
  contexts = stubAudioContext()
  // jsdom에는 레이아웃이 없어 늘 넘치는 로그를 흉내 낸다. 스크롤 칸은 마운트할 때 크기를 적어 두므로 먼저 바꾼다.
  scrollTop = 400
  vi.spyOn(Element.prototype, 'scrollHeight', 'get').mockReturnValue(800)
  vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(400)
  vi.spyOn(Element.prototype, 'scrollTop', 'get').mockImplementation(() => scrollTop)
  vi.spyOn(Element.prototype, 'scrollTop', 'set').mockImplementation((value) => {
    scrollTop = Math.min(value, 400)
  })
})

// 전역 셋업의 localStorage.clear()보다 먼저 돌아, 바꿔 둔 localStorage를 되돌린다.
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('이야기 소리 설정', () => {
  it('추가 입력 안, 글자 크기 아래에 있고 꺼진 채로 시작한다', () => {
    renderEntered()

    const sizes = screen.getByRole('group', { name: '글자 크기' })
    expect(sizes.nextElementSibling).toBe(checkbox().closest('label'))
    expect(checkbox().closest('details')).toContainElement(screen.getByText('추가 입력'))
    expect(checkbox()).not.toBeChecked()
    expect(localStorage.getItem(STORAGE_KEY)).toBeNull()
  })

  it('켜면 바로 한 번 나고, 끄면 나지 않는다. 고를 때마다 저장한다', async () => {
    const { user } = renderEntered()

    await user.click(checkbox())
    expect(checkbox()).toBeChecked()
    expect(sounds()).toBe(1)
    expect(localStorage.getItem(STORAGE_KEY)).toBe('on')

    await user.click(checkbox())
    expect(checkbox()).not.toBeChecked()
    expect(sounds()).toBe(1)
    expect(localStorage.getItem(STORAGE_KEY)).toBe('off')
  })

  it('새로 고친 뒤에도 고른 값이 남는다', async () => {
    const first = renderEntered()
    await first.user.click(checkbox())
    first.unmount()

    const second = renderEntered()
    expect(checkbox()).toBeChecked()
    await second.user.click(checkbox())
    second.unmount()

    renderEntered()
    expect(checkbox()).not.toBeChecked()
  })

  it('연결이 끊겨도 바꿀 수 있다', async () => {
    const { user, latest } = renderEntered()
    disconnect(latest())
    expect(screen.getByRole('button', { name: '도망' })).toBeDisabled()

    expect(checkbox()).toBeEnabled()
    await user.click(checkbox())
    expect(checkbox()).toBeChecked()
  })

  it('저장소를 못 써도 고른 값은 재접속한 뒤에 남는다', async () => {
    vi.spyOn(window, 'localStorage', 'get').mockImplementation(() => {
      throw new DOMException('denied', 'SecurityError')
    })
    const { user, latest } = renderEntered()
    await user.click(checkbox())
    const before = checkbox()
    const closed = latest()

    disconnect(closed)
    await user.click(screen.getByRole('button', { name: '재연결' }))
    expect(latest()).not.toBe(closed)
    driveToResumed(latest())
    openExtraInputs()

    expect(checkbox()).not.toBe(before)
    expect(checkbox()).toBeChecked()
  })
})

describe('이야기가 올 때의 소리', () => {
  it.each(UNSEEN_CASES)('켜 두면 %s 온 이야기에 한 번 난다', (_name, leave) => {
    localStorage.setItem(STORAGE_KEY, 'on')
    const { latest } = renderEntered()
    leave()
    expect(sounds()).toBe(0)

    emit(latest(), TOLD)
    expect(sounds()).toBe(1)
  })

  it.each(UNSEEN_CASES)('꺼져 있으면 %s 온 이야기에 나지 않는다', (_name, leave) => {
    const { latest } = renderEntered()
    leave()

    emit(latest(), TOLD)
    expect(tabButton('대화')).toHaveAccessibleName('대화, 안 본 이야기 1개')
    expect(contexts).toHaveLength(0)
  })

  it('켜고 나서 바로 온 이야기에도 나고, 그 뒤로는 5초에 한 번만 난다', async () => {
    const realNow = performance.now.bind(performance)
    let skipped = 0
    // 흐르는 시계 위에서 건너뛰므로 5초의 양쪽에 여유를 둔다. 경계는 tellSound.test.ts가 본다.
    vi.spyOn(performance, 'now').mockImplementation(() => realNow() + skipped)
    const { user, latest } = renderEntered()
    await user.click(checkbox())
    fireEvent.click(tabButton('전투'))
    expect(sounds()).toBe(1)

    emit(latest(), TOLD)
    expect(sounds()).toBe(2)
    emit(latest(), TOLD)
    skipped = 3000
    emit(latest(), TOLD)
    expect(sounds()).toBe(2)

    skipped = 6000
    emit(latest(), TOLD)
    expect(sounds()).toBe(3)
    expect(contexts).toHaveLength(1)
  })

  it.each([
    ['누름', () => fireEvent.pointerDown(document.body)],
    ['키', () => fireEvent.keyDown(document.body, { key: 'a' })],
  ])('켜진 채로 새로 연 페이지에서는 첫 %s에 소리를 풀고 내지는 않는다', (_name, press) => {
    contexts = stubAudioContext({ state: 'suspended' })
    localStorage.setItem(STORAGE_KEY, 'on')
    const { latest } = renderApp()
    driveToEntered(latest())
    expect(contexts).toHaveLength(0)

    press()
    expect(contexts).toHaveLength(1)
    expect(contexts[0]?.resume).toHaveBeenCalledTimes(1)
    expect(sounds()).toBe(0)
  })
})
