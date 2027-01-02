import { act, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { ConnectionStatus as ConnectionStatusValue } from '../transport/wsClient'
import { ConnectionPlug } from './ConnectionPlug'

const HINT = '길게 누르면 끊깁니다'
const CONNECTING_VALUES = ['connecting', 'connected', 'negotiating'] as const

/** 끊기와 다시 연결이 실제처럼 상태를 바꾸는 화면. 상태는 setStatus로도 바꾼다. */
function renderPlug(initial: ConnectionStatusValue) {
  const onReconnect = vi.fn()
  const onDisconnect = vi.fn()
  const onOutside = vi.fn()
  let change: (status: ConnectionStatusValue) => void = () => {}
  function Screen() {
    const [status, setStatus] = useState(initial)
    change = setStatus
    return (
      <>
        <ConnectionPlug
          status={status}
          onReconnect={() => {
            onReconnect()
            setStatus('connecting')
          }}
          onDisconnect={() => {
            onDisconnect()
            setStatus('disconnected')
          }}
        />
        <button type="button" onClick={onOutside}>
          칸 밖
        </button>
      </>
    )
  }
  const { container, unmount } = render(<Screen />)
  const setStatus = (status: ConnectionStatusValue) => act(() => change(status))
  return { onReconnect, onDisconnect, onOutside, setStatus, container, unmount }
}

// 이름이 바뀌므로 자리로 찾는다. 아이콘은 늘 첫 버튼이다.
const plug = (): HTMLElement => {
  const [first] = screen.getAllByRole('button')
  if (first === undefined) throw new Error('버튼이 없다')
  return first
}
const outside = () => screen.getByRole('button', { name: '칸 밖' })
const cutButton = () => screen.queryByRole('button', { name: '끊기' })
const ring = () => document.querySelector('[data-hold-ring]')
const shape = () => plug().querySelector('svg')?.getAttribute('data-shape')
/** 안내 칸의 글을 읽어 주는 이름 없는 라이브 영역. */
const live = () => document.querySelector('[role="status"]:not([aria-label])')

const PRIMARY = { isPrimary: true, button: 0, pointerId: 1 }
const press = (init = {}) => fireEvent.pointerDown(plug(), { ...PRIMARY, ...init })
const lift = () => fireEvent.pointerUp(plug(), PRIMARY)
const click = (detail = 1) => fireEvent.click(plug(), { detail })
/** 마우스나 손가락으로 짧게 누른다. */
const tap = () => {
  press()
  lift()
  click()
}
const wait = (ms: number) => {
  act(() => {
    vi.advanceTimersByTime(ms)
  })
}

describe('ConnectionPlug 상태', () => {
  it.each([
    ['disconnected', '끊김', '끊김, 눌러서 다시 연결', 'unplugged'],
    ['connecting', '연결 중', '연결 중, 길게 눌러 끊기', 'plugging'],
    ['connected', '연결 중', '연결 중, 길게 눌러 끊기', 'plugging'],
    ['negotiating', '연결 중', '연결 중, 길게 눌러 끊기', 'plugging'],
    ['ready', '연결됨', '연결됨, 길게 눌러 끊기', 'plugged'],
  ] as const)('%s이면 상태의 글이 `%s`, 버튼이 `%s`이다', (value, text, name, drawn) => {
    renderPlug(value)

    expect(plug()).toHaveAccessibleName(name)
    expect(shape()).toBe(drawn)
    expect(plug().querySelector('svg')).toHaveAttribute('aria-hidden', 'true')
    const status = screen.getByRole('status', { name: '연결 상태' })
    expect(status).toHaveTextContent(new RegExp(`^${text}$`))
    expect(status).toHaveAttribute('data-status', value)
  })

  it('상태가 바뀌어도 같은 버튼이고 초점이 남는다', () => {
    const { setStatus } = renderPlug('disconnected')
    const button = plug()
    act(() => button.focus())

    for (const [value, drawn] of [
      ['connecting', 'plugging'],
      ['ready', 'plugged'],
      ['disconnected', 'unplugged'],
    ] as const) {
      setStatus(value)
      expect(shape()).toBe(drawn)
      expect(plug()).toBe(button)
      expect(button).toHaveFocus()
    }
  })
})

describe('ConnectionPlug 짧게 누름', () => {
  it('끊긴 상태에서 누르면 다시 연결한다', async () => {
    const user = userEvent.setup()
    const { onReconnect } = renderPlug('disconnected')

    await user.click(plug())

    expect(onReconnect).toHaveBeenCalledTimes(1)
  })

  it('끊긴 상태에서 더블클릭해도 다시 연결은 한 번이고 안내 칸이 열리지 않는다', () => {
    const { onReconnect } = renderPlug('disconnected')

    tap()
    press()
    lift()
    click(2)

    expect(onReconnect).toHaveBeenCalledTimes(1)
    expect(cutButton()).not.toBeInTheDocument()
  })

  it.each(CONNECTING_VALUES)('%s일 때 거듭 눌러도 다시 연결하지 않는다', (value) => {
    const { onReconnect } = renderPlug(value)

    for (const opened of [true, false, true, false]) {
      tap()
      expect(cutButton() !== null).toBe(opened)
    }

    expect(onReconnect).not.toHaveBeenCalled()
  })
})

describe('ConnectionPlug 길게 누르기', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it.each(['ready', ...CONNECTING_VALUES] as const)(
    '%s일 때 1초를 채우면 끊고, 그 전에는 고리만 보인다',
    (value) => {
      const { onDisconnect } = renderPlug(value)
      expect(ring()).toBeNull()

      press()
      wait(999)
      expect(onDisconnect).not.toHaveBeenCalled()
      expect(ring()).not.toBeNull()

      wait(1)
      expect(onDisconnect).toHaveBeenCalledTimes(1)
      expect(ring()).toBeNull()
    },
  )

  it('끊긴 상태에서는 오래 눌러도 고리가 없고, 떼면 다시 연결한다', () => {
    const { onDisconnect, onReconnect } = renderPlug('disconnected')

    press()
    expect(ring()).toBeNull()
    wait(1000)
    expect(onDisconnect).not.toHaveBeenCalled()
    expect(onReconnect).not.toHaveBeenCalled()

    lift()
    click()
    expect(onReconnect).toHaveBeenCalledTimes(1)
  })

  // 휴대폰의 브라우저는 길게 누르기로 본 터치에 click을 내지 않을 수 있다.
  it('끊긴 상태에서 오래 눌렀다 떼면 click이 오지 않아도 다시 연결한다', () => {
    const { onReconnect } = renderPlug('disconnected')

    press()
    wait(600)
    expect(fireEvent.contextMenu(plug())).toBe(false)
    expect(onReconnect).not.toHaveBeenCalled()
    lift()

    expect(onReconnect).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['오지 않아도', () => {}],
    ['와도', () => click()],
  ])('1초를 채우지 않고 오래 눌렀다 떼면 click이 %s 안내 칸이 열린다', (_name, afterLift) => {
    const { onDisconnect } = renderPlug('ready')

    press()
    wait(600)
    lift()
    afterLift()

    expect(cutButton()).toBeInTheDocument()
    expect(onDisconnect).not.toHaveBeenCalled()
  })

  // 휴대폰이 길게 누르기로 보는 시간은 짧으면 0.4초이고, 바쁘면 누른 시간을 그보다 짧게 잰다.
  it.each([
    [299, 0],
    [300, 1],
  ])('끊긴 상태에서 %dms 누르고 떼면 click 없이 %d번 연결한다', (held, times) => {
    const { onReconnect } = renderPlug('disconnected')

    press()
    wait(held)
    lift()

    expect(onReconnect).toHaveBeenCalledTimes(times)
  })

  it.each([
    ['벗어났으면', () => fireEvent.pointerLeave(plug(), PRIMARY)],
    ['취소됐으면', () => fireEvent.pointerCancel(plug(), PRIMARY)],
  ])('끊긴 상태에서 오래 누르다 %s 떼도 다시 연결하지 않는다', (_name, abandon) => {
    const { onReconnect } = renderPlug('disconnected')

    press()
    wait(600)
    abandon()
    lift()
    expect(onReconnect).not.toHaveBeenCalled()

    press()
    wait(600)
    lift()
    expect(onReconnect).toHaveBeenCalledTimes(1)
  })

  it('둘째 손가락을 떼어도 첫 손가락의 누르기는 이어진다', () => {
    const { onDisconnect } = renderPlug('ready')
    const second = { isPrimary: false, button: 0, pointerId: 2 }

    press()
    wait(500)
    press(second)
    fireEvent.pointerUp(plug(), second)
    fireEvent.pointerLeave(plug(), second)
    expect(ring()).not.toBeNull()
    wait(500)

    expect(onDisconnect).toHaveBeenCalledTimes(1)
  })

  it('다 차서 끊긴 뒤 손을 떼도 다시 연결하지 않고, 다음 누름은 다시 연결한다', () => {
    const { onDisconnect, onReconnect } = renderPlug('ready')

    press()
    wait(1000)
    expect(onDisconnect).toHaveBeenCalledTimes(1)
    lift()
    click()
    expect(onReconnect).not.toHaveBeenCalled()

    tap()
    expect(onReconnect).toHaveBeenCalledTimes(1)
  })

  it('다 찬 뒤 버튼 밖에서 떼어 click이 없었어도 다음 키보드 누름은 다시 연결한다', () => {
    const { onDisconnect, onReconnect } = renderPlug('ready')

    press()
    wait(1000)
    expect(onDisconnect).toHaveBeenCalledTimes(1)
    fireEvent.pointerLeave(plug(), PRIMARY)

    click(0)
    expect(onReconnect).toHaveBeenCalledTimes(1)
  })

  it.each<readonly [string, (setStatus: (status: ConnectionStatusValue) => void) => void]>([
    ['뗌', lift],
    ['버튼을 벗어남', () => fireEvent.pointerLeave(plug(), PRIMARY)],
    ['포인터 취소', () => fireEvent.pointerCancel(plug(), PRIMARY)],
    ['창이 초점을 잃음', () => fireEvent.blur(window)],
    ['문서가 가려짐', () => fireEvent(document, new Event('visibilitychange'))],
    ['보이는 상태가 바뀜', (setStatus) => setStatus('connecting')],
  ])('%s: 끊지 않는다', (_name, cancel) => {
    const { onDisconnect, setStatus } = renderPlug('ready')

    press()
    wait(500)
    expect(ring()).not.toBeNull()
    cancel(setStatus)
    expect(ring()).toBeNull()
    wait(2000)

    expect(onDisconnect).not.toHaveBeenCalled()
  })

  it('연결 중 안에서 바뀌는 동안에는 누르기가 이어진다', () => {
    const { onDisconnect, setStatus } = renderPlug('connecting')

    press()
    wait(400)
    setStatus('connected')
    wait(300)
    setStatus('negotiating')
    wait(299)
    expect(onDisconnect).not.toHaveBeenCalled()

    wait(1)
    expect(onDisconnect).toHaveBeenCalledTimes(1)
  })

  it('누르는 사이 서버가 끊었으면 손을 떼도 다시 연결하지 않는다', () => {
    const { onReconnect, setStatus } = renderPlug('ready')

    press()
    wait(500)
    expect(ring()).not.toBeNull()
    setStatus('disconnected')
    lift()
    click()

    expect(onReconnect).not.toHaveBeenCalled()
  })

  it.each([
    ['주 버튼이 아니면', { button: 2 }],
    ['둘째 손가락이면', { isPrimary: false, pointerId: 2 }],
  ])('%s 시작하지 않는다', (_name, init) => {
    const { onDisconnect } = renderPlug('ready')

    press(init)
    expect(ring()).toBeNull()
    wait(1000)
    expect(onDisconnect).not.toHaveBeenCalled()

    press()
    expect(ring()).not.toBeNull()
  })

  it('누르는 중에 사라지면 타이머가 남지 않고 끊지 않는다', () => {
    const { onDisconnect, unmount } = renderPlug('ready')
    press()
    expect(vi.getTimerCount()).toBe(1)

    unmount()
    expect(vi.getTimerCount()).toBe(0)
    wait(1000)

    expect(onDisconnect).not.toHaveBeenCalled()
  })

  describe.each<readonly [string, () => void]>([
    ['창이 초점을 잃은', () => fireEvent.blur(window)],
    ['문서가 가려진', () => fireEvent(document, new Event('visibilitychange'))],
  ])('%s 뒤', (_name, interrupt) => {
    it.each([
      ['ready', 100],
      ['ready', 500],
      ['connecting', 500],
      ['disconnected', 100],
      ['disconnected', 500],
    ] as const)('%s에서 %dms 누르던 손을 떼도 아무 일도 하지 않는다', (status, held) => {
      const { onReconnect, onDisconnect } = renderPlug(status)

      press()
      wait(held)
      interrupt()
      wait(500)
      lift()
      click()

      expect(cutButton()).not.toBeInTheDocument()
      expect(onReconnect).not.toHaveBeenCalled()
      expect(onDisconnect).not.toHaveBeenCalled()
    })

    it.each(['ready', 'disconnected'] as const)(
      '%s에서 길게 누르기 메뉴를 막지 않는다',
      (status) => {
        renderPlug(status)

        press()
        interrupt()

        expect(fireEvent.contextMenu(plug())).toBe(true)
      },
    )

    it('새로 누르면 다시 듣는다', () => {
      const { onReconnect } = renderPlug('disconnected')

      press()
      interrupt()
      lift()
      tap()

      expect(onReconnect).toHaveBeenCalledTimes(1)
    })
  })

  it('누르는 동안에만 길게 누르기 메뉴를 막는다', () => {
    renderPlug('ready')
    // 기본 동작을 막으면 fireEvent가 거짓을 준다.
    expect(fireEvent.contextMenu(plug())).toBe(true)

    press()
    expect(fireEvent.contextMenu(plug())).toBe(false)
  })
})

describe('ConnectionPlug 안내 칸', () => {
  it.each([
    ['ready', HINT],
    ['connecting', `연결하는 중입니다. ${HINT}`],
  ] as const)('%s일 때 짧게 누르면 끊지 않고 알린다', (value, text) => {
    const { onDisconnect } = renderPlug(value)
    const region = live()
    expect(region).toBeInTheDocument()
    expect(region).toBeEmptyDOMElement()

    tap()

    expect(live()).toBe(region)
    expect(region).toHaveTextContent(new RegExp(`^${text}$`))
    expect(cutButton()).toBeInTheDocument()
    expect(onDisconnect).not.toHaveBeenCalled()
  })

  it('열면 초점은 아이콘에 있고 Tab 한 번이면 `끊기`다', async () => {
    const user = userEvent.setup()
    renderPlug('ready')

    await user.click(plug())
    expect(plug()).toHaveFocus()
    await user.tab()

    expect(cutButton()).toHaveFocus()
  })

  it.each([
    ['Enter', '{Enter}'],
    ['Space', ' '],
  ])('%s로 열어 `끊기`를 누르면 끊고 초점이 아이콘으로 돌아온다', async (_name, key) => {
    const user = userEvent.setup()
    const { onDisconnect } = renderPlug('ready')

    await user.tab()
    await user.keyboard(key)
    await user.tab()
    expect(cutButton()).toHaveFocus()
    await user.keyboard(key)

    expect(onDisconnect).toHaveBeenCalledTimes(1)
    expect(cutButton()).not.toBeInTheDocument()
    expect(plug()).toHaveFocus()
  })

  it('`끊기`를 누른 Enter를 떼지 않아도 다시 연결하지 않는다', async () => {
    const user = userEvent.setup()
    const { onDisconnect, onReconnect } = renderPlug('ready')

    await user.tab()
    await user.keyboard('{Enter>5/}')
    // 누르고 있어도 한 번만 눌려, 칸이 열린 채다.
    await user.tab()
    expect(cutButton()).toHaveFocus()
    await user.keyboard('{Enter>5/}')

    expect(onDisconnect).toHaveBeenCalledTimes(1)
    expect(onReconnect).not.toHaveBeenCalled()
  })

  it.each<readonly [string, (setStatus: (status: ConnectionStatusValue) => void) => void]>([
    ['아이콘을 다시 누름', tap],
    ['칸 밖을 누름', () => fireEvent.pointerDown(document.body, PRIMARY)],
    ['Esc', () => fireEvent.keyDown(plug(), { key: 'Escape' })],
    ['초점이 밖으로 나감', () => act(() => outside().focus())],
    ['보이는 상태가 바뀜', (setStatus) => setStatus('disconnected')],
  ])('%s: 닫힌다', (_name, close) => {
    const { onDisconnect, setStatus } = renderPlug('ready')
    tap()
    expect(cutButton()).toBeInTheDocument()

    close(setStatus)

    expect(cutButton()).not.toBeInTheDocument()
    expect(live()).toBeEmptyDOMElement()
    expect(onDisconnect).not.toHaveBeenCalled()
  })

  it('상태가 바뀌어 닫힌 칸은 그 상태로 돌아와도 다시 열리지 않는다', () => {
    const { setStatus } = renderPlug('ready')
    tap()
    expect(cutButton()).toBeInTheDocument()

    setStatus('disconnected')
    setStatus('ready')

    expect(cutButton()).not.toBeInTheDocument()
  })

  it('아이콘이나 `끊기`를 누르는 순간 초점이 빠지지 않게 기본 동작을 막는다', () => {
    renderPlug('ready')
    tap()

    for (const target of [plug(), cutButton()!]) {
      expect(fireEvent.mouseDown(target)).toBe(false)
    }
  })

  it('창만 초점을 잃은 것으로는 닫히지 않는다', () => {
    renderPlug('ready')
    tap()

    // 창이 초점을 잃으면 blur가 오지만 document.activeElement는 그대로다.
    fireEvent.blur(plug())

    expect(cutButton()).toBeInTheDocument()
  })

  it('칸 밖의 버튼을 누르면 칸이 닫히고 그 버튼도 눌린다', async () => {
    const user = userEvent.setup()
    const { onOutside } = renderPlug('ready')
    await user.click(plug())
    expect(cutButton()).toBeInTheDocument()

    await user.click(outside())

    expect(cutButton()).not.toBeInTheDocument()
    expect(onOutside).toHaveBeenCalledTimes(1)
    expect(outside()).toHaveFocus()
  })

  it.each<readonly [string, (setStatus: (status: ConnectionStatusValue) => void) => void]>([
    ['Esc', () => fireEvent.keyDown(cutButton() ?? plug(), { key: 'Escape' })],
    ['상태 변화', (setStatus) => setStatus('disconnected')],
  ])('`끊기`에 초점이 있는 채로 %s로 닫히면 초점이 아이콘으로 간다', (_name, close) => {
    const { setStatus } = renderPlug('ready')
    tap()
    act(() => cutButton()?.focus())
    expect(cutButton()).toHaveFocus()

    close(setStatus)

    expect(cutButton()).not.toBeInTheDocument()
    expect(plug()).toHaveFocus()
  })

  it('칸을 닫은 Esc는 누르고 있어도 문서의 다른 청자까지 가지 않는다', () => {
    const onKeyDown = vi.fn()
    document.addEventListener('keydown', onKeyDown)
    try {
      renderPlug('ready')
      tap()
      expect(cutButton()).toBeInTheDocument()

      fireEvent.keyDown(plug(), { key: 'Escape' })
      fireEvent.keyDown(plug(), { key: 'Escape', repeat: true })
      expect(cutButton()).not.toBeInTheDocument()
      expect(onKeyDown).not.toHaveBeenCalled()

      // 떼고 새로 누른 Esc는 간다.
      fireEvent.keyUp(plug(), { key: 'Escape' })
      fireEvent.keyDown(plug(), { key: 'Escape' })
      expect(onKeyDown).toHaveBeenCalledTimes(1)
    } finally {
      document.removeEventListener('keydown', onKeyDown)
    }
  })
})
