import { fireEvent, render } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useRef } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { alignClocks } from '../test/alignedClock.testutil'
import { button, enterAt, tapAt } from '../test/suggestionBar.testutil'
import { SidePanel } from './SidePanel'
import { usePanelSheet } from './usePanelSheet'

// 눌러 연 방 패널은 누른 버튼의 자리를 덮는다. 이어 두드린 손가락이 패널의 버튼에 떨어지지 않는지 본다. 휴대폰의
// 연속 탭은 탭마다 detail이 1이다.

/** `더 보기`를 누른 때. */
const PRESSED_AT = 10_000

const onAttack = vi.fn()
const onMute = vi.fn()

/** `더 보기`는 누른 때를 넘겨 방 패널을 열고, `방`과 `설정`은 메뉴의 길로 연다. */
function Screen({ narrow = true }: { narrow?: boolean }) {
  const menuRef = useRef<HTMLButtonElement>(null)
  const { open, openRoomAt, sheet } = usePanelSheet({
    narrow,
    blocked: false,
    covered: false,
    menuRef,
  })
  return (
    <>
      <button type="button" ref={menuRef}>
        메뉴
      </button>
      <button type="button" onClick={(event) => openRoomAt(event.timeStamp)}>
        더 보기
      </button>
      <button type="button" onClick={() => open('room')}>
        방
      </button>
      <button type="button" onClick={() => open('settings')}>
        설정
      </button>
      <SidePanel sheet={sheet('room')} side="right">
        <button type="button" onClick={onAttack}>
          공격
        </button>
      </SidePanel>
      <SidePanel sheet={sheet('settings')} side="right">
        <button type="button" onClick={onMute}>
          소리 끄기
        </button>
      </SidePanel>
    </>
  )
}

const roomPanel = () => {
  const panel = document.getElementById('room-panel')
  if (panel === null) throw new Error('방 패널이 없다')
  return panel
}

/** 화면을 그리고 `더 보기`를 눌러 방 패널을 연다. */
const renderPressedOpen = () => {
  const view = render(<Screen />)
  tapAt(PRESSED_AT, '더 보기')
  expect(roomPanel()).toBeVisible()
  return view
}

describe('usePanelSheet: 눌러 연 방 패널', () => {
  alignClocks(PRESSED_AT)

  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('누른 때부터 699ms까지는 안의 버튼을 막고 700ms에는 받는다', () => {
    const { unmount } = renderPressedOpen()
    tapAt(PRESSED_AT + 699, '공격')
    expect(onAttack).not.toHaveBeenCalled()
    unmount()

    renderPressedOpen()
    tapAt(PRESSED_AT + 700, '공격')
    expect(onAttack).toHaveBeenCalledOnce()
  })

  it('닫기도 699ms까지는 막고 700ms에는 받는다', () => {
    const { unmount } = renderPressedOpen()
    tapAt(PRESSED_AT + 699, '닫기')
    expect(roomPanel()).toBeVisible()
    unmount()

    renderPressedOpen()
    tapAt(PRESSED_AT + 700, '닫기')
    expect(roomPanel()).not.toBeVisible()
  })

  it('막은 누름부터 다시 700ms를 잰다', () => {
    renderPressedOpen()

    tapAt(PRESSED_AT + 400, '공격')
    tapAt(PRESSED_AT + 1_099, '닫기')
    tapAt(PRESSED_AT + 1_798, '공격')
    expect(roomPanel()).toBeVisible()
    expect(onAttack).not.toHaveBeenCalled()

    tapAt(PRESSED_AT + 2_498, '공격')
    expect(onAttack).toHaveBeenCalledOnce()
  })

  it('빈자리를 누른 것도 막은 누름으로 센다', () => {
    renderPressedOpen()

    vi.setSystemTime(PRESSED_AT + 600)
    fireEvent.click(roomPanel(), { detail: 1 })
    tapAt(PRESSED_AT + 1_299, '공격')

    expect(onAttack).not.toHaveBeenCalled()
  })

  it('막은 누름은 브라우저의 기본 동작도 하지 않는다', () => {
    renderPressedOpen()

    vi.setSystemTime(PRESSED_AT + 100)

    // 기본 동작을 막으면 fireEvent가 false를 돌려준다.
    expect(fireEvent.click(button('공격'), { detail: 1 })).toBe(false)
  })

  it('다시 눌러 열면 그 누름부터 새로 막는다', async () => {
    renderPressedOpen()
    await userEvent.keyboard('{Escape}')

    tapAt(PRESSED_AT + 5_000, '더 보기')
    tapAt(PRESSED_AT + 5_699, '공격')

    expect(onAttack).not.toHaveBeenCalled()
  })

  it('키보드와 보조 기술로 누른 것은 막지 않는다', async () => {
    renderPressedOpen()

    await enterAt(PRESSED_AT + 100, '공격')
    expect(onAttack).toHaveBeenCalledOnce()

    tapAt(PRESSED_AT + 200, '공격', 0)
    expect(onAttack).toHaveBeenCalledTimes(2)

    await enterAt(PRESSED_AT + 300, '닫기')
    expect(roomPanel()).not.toBeVisible()
  })

  it('Esc는 막지 않는다', async () => {
    renderPressedOpen()

    vi.setSystemTime(PRESSED_AT + 100)
    await userEvent.keyboard('{Escape}')

    expect(roomPanel()).not.toBeVisible()
    expect(button('메뉴')).toHaveFocus()
  })

  it('메뉴의 길로 연 패널은 바로 눌린다', () => {
    render(<Screen />)

    tapAt(PRESSED_AT, '방')
    tapAt(PRESSED_AT + 1, '공격')
    tapAt(PRESSED_AT + 2, '닫기')

    expect(onAttack).toHaveBeenCalledOnce()
    expect(roomPanel()).not.toBeVisible()
  })

  it('눌러 연 패널을 닫고 메뉴의 길로 다시 열면 바로 눌린다', async () => {
    renderPressedOpen()
    await enterAt(PRESSED_AT + 100, '닫기')

    tapAt(PRESSED_AT + 200, '방')
    tapAt(PRESSED_AT + 300, '공격')

    expect(onAttack).toHaveBeenCalledOnce()
  })

  it('다른 패널로 바꿔 열면 바로 눌린다', () => {
    renderPressedOpen()

    tapAt(PRESSED_AT + 100, '설정')
    tapAt(PRESSED_AT + 200, '소리 끄기')

    expect(onMute).toHaveBeenCalledOnce()
  })

  it('넓은 화면이 되면 늘 보이는 방 패널이 바로 눌린다', () => {
    const { rerender } = renderPressedOpen()

    rerender(<Screen narrow={false} />)
    tapAt(PRESSED_AT + 100, '공격')

    expect(onAttack).toHaveBeenCalledOnce()
  })
})
