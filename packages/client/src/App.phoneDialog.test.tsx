import { act, fireEvent } from '@testing-library/react'
import { FAMILY_TEXT } from 'shared/protocol'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { alignClocks } from './test/alignedClock.testutil'
import { emit } from './test/appHarness.testutil'
import { menuButton } from './test/gameMenu.testutil'
import { disconnect, gameLog, input, suggestionLabels } from './test/optionsTable.testutil'
import {
  button,
  expectButtonState,
  expectDialogButtonState,
  expectTypingState,
  queryButton,
  renderRoom,
  tap,
  TELL,
  write,
  PHONE,
} from './test/phoneKeyboard.testutil'
import { stubViewport, type FakeViewport } from './test/viewport.testutil'
import { stubVisualViewport } from './test/visualViewport.testutil'

// 터치 화면의 한 줄 대화와 글쓰기 칸. 대화 중에는 버튼 상태에도 답할 입력줄이 있고, 끝나는 순간 줄이 함께 바뀐다.

let viewport: FakeViewport

beforeEach(() => {
  viewport = stubViewport(PHONE, { coarse: true })
})

afterEach(() => {
  vi.unstubAllGlobals()
})

/** 답이 `예`이면 `family:leave`를 보내고, 그 밖의 답이면 그만둔다. 어느 쪽이든 한 줄로 끝난다. */
const DIALOG = { type: 'family:composing', step: 'leave' }
const FLEE = { type: 'combat:flee' }
const LEAVE = { type: 'family:leave' }
/** 무기만들기의 답. 마지막 답에서 한 번 보낸다. */
const FORGE_ANSWERS = ['2', '3', '5', '용검', '예']
/** 답을 보내지 않았는데 대화가 끝난다. */
const OTHER_CHARACTER = { type: 'session:entered', characterId: 'c2' }

describe('App 터치 화면의 한 줄 대화', () => {
  alignClocks(1_000_000)

  const renderDialog = () => renderRoom(DIALOG)
  const focusInput = () => act(() => input().focus())
  const wait = (ms: number) => vi.setSystemTime(Date.now() + ms)

  it('버튼 두 줄과 함께 물음과 입력란이 보이고, 초점을 옮기지 않는다', () => {
    const { socket } = renderRoom()
    act(() => menuButton().focus())

    emit(socket, DIALOG)

    expectDialogButtonState()
    expect(input().form).toHaveTextContent(FAMILY_TEXT.leaveConfirm.trim())
    expect(menuButton()).toHaveFocus()
  })

  it('입력란에 초점을 주면 같은 입력란이 초점을 지닌 채 입력 상태가 된다', () => {
    renderDialog()
    const before = input()

    focusInput()

    expectTypingState()
    expect(input()).toBe(before)
    expect(before).toHaveFocus()
  })

  it.each([
    ['닫기를 누르면', () => tap('닫기')],
    ['빈 줄에서 Esc를 누르면', () => fireEvent.keyDown(input(), { key: 'Escape' })],
  ])('%s 쓰던 대화를 두고 버튼 상태가 되며 초점이 메뉴에 있다', (_name, close) => {
    const { frames } = renderDialog()
    focusInput()

    close()

    expectDialogButtonState()
    expect(menuButton()).toHaveFocus()
    expect(frames()).toEqual([])
    focusInput()
    expectTypingState()
  })

  it.each([
    ['입력란', () => input()],
    ['보내기', () => button('보내기')],
  ])('키보드가 내려가면 %s에 남은 초점을 메뉴로 옮기고 버튼 상태로 남는다', (_name, target) => {
    const visible = stubVisualViewport(664)
    renderDialog()
    focusInput()
    visible.change({ height: 450 })
    act(() => target().focus())
    expectTypingState()

    visible.change({ height: 664 })

    expectDialogButtonState()
    expect(menuButton()).toHaveFocus()
  })

  it('키보드가 내려갈 때 로그에 있던 초점은 그대로 둔다', () => {
    const visible = stubVisualViewport(664)
    renderDialog()
    focusInput()
    visible.change({ height: 450 })
    act(() => gameLog().focus())

    visible.change({ height: 664 })

    expectDialogButtonState()
    expect(gameLog()).toHaveFocus()
  })

  it('버튼 상태에서 답해 끝나면 입력줄이 사라지고 입력이 나온다', () => {
    const { frames } = renderDialog()
    wait(700)
    write('예')

    tap('보내기')

    expect(frames()).toEqual([LEAVE])
    expectButtonState()
  })

  it('입력 상태에서 답해 끝나면 같은 입력란이 초점을 지닌 채 입력 상태로 남는다', async () => {
    const { user, frames } = renderDialog()
    focusInput()
    const before = input()

    await user.keyboard('예{Enter}')

    expect(frames()).toEqual([LEAVE])
    expectTypingState()
    expect(input()).toBe(before)
    expect(before).toHaveFocus()
  })

  it('입력 상태에서 대화가 열려도 입력 상태와 초점이 남는다', () => {
    const { socket } = renderRoom()
    tap('입력')
    emit(socket, DIALOG)
    expectTypingState()
    expect(input()).toHaveFocus()
  })

  it('쓰던 답은 고른 말이 아니고 추천도 없다', () => {
    renderDialog()
    focusInput()
    write('타이 안녕')
    expect(queryButton(TELL)).toBeNull()

    tap('닫기')

    expect(suggestionLabels()).toEqual(['도망'])
    expect(input()).toHaveValue('타이 안녕')
  })

  // 휴대폰의 연속 탭은 탭마다 detail이 1일 수 있다.
  it.each([
    ['닫기를 두 번 두드린', () => (focusInput(), write('예'), wait(1000), tap('닫기'))],
    ['글을 고르려고 입력란을 두 번 두드린', () => (write('예'), wait(1000), focusInput())],
  ])('%s 둘째 탭이 자리를 옮긴 보내기에 떨어져도 답을 보내지 않는다', (_name, press) => {
    const { frames } = renderDialog()
    press()

    wait(300)
    tap('보내기')
    wait(699)
    tap('보내기')
    expect(frames()).toEqual([])
    expect(input()).toHaveValue('예')

    wait(700)
    tap('보내기')
    expect(frames()).toEqual([LEAVE])
  })

  it('입력을 누르려던 손가락이 막 열린 대화의 보내기에 떨어져도 답하지 않는다', () => {
    const { frames } = renderDialog()
    wait(699)
    tap('보내기')
    expect(frames()).toEqual([])
    expect(input().form).toHaveTextContent(FAMILY_TEXT.leaveConfirm.trim())
  })

  it.each(['봐', '숨어'])(
    '마지막 답의 보내기를 두 번 두드려도 그 자리에 온 `%s`이(가) 나가지 않는다',
    (name) => {
      const { frames } = renderDialog()
      write('예')
      wait(700)
      tap('보내기')
      expect(frames()).toEqual([LEAVE])

      wait(300)
      tap(name)
      expect(frames()).toEqual([LEAVE])

      wait(700)
      tap(name)
      expect(frames()).toHaveLength(2)
    },
  )

  it('도망은 대화가 막 열리고 끝난 때에도 바로 나간다', () => {
    const { socket, frames } = renderDialog()
    tap('도망')
    expect(frames()).toEqual([FLEE])

    wait(1000)
    emit(socket, OTHER_CHARACTER)
    const before = frames().length
    tap('도망')
    expect(frames().slice(before)).toEqual([FLEE])
  })

  it('여러 단계의 대화에서 이어 누른 답은 모두 들어간다', () => {
    const { frames } = renderRoom({ type: 'forge:composing', variant: 'forge', classBarred: false })
    wait(700)
    for (const answer of FORGE_ANSWERS) {
      write(answer)
      tap('보내기')
      wait(300)
    }
    expect(frames()).toEqual([
      { type: 'forge:make', variant: 'forge', kind: 2, material: 3, temper: 5, name: '용검' },
    ])
  })

  it('버튼 상태에서 대화가 저절로 끝나도, 쓰던 답이 막 온 버튼으로 나가지 않는다', () => {
    const { socket, frames } = renderDialog()
    write('들쥐')
    wait(1000)
    emit(socket, OTHER_CHARACTER)
    const before = frames().length

    for (const name of ['공격', '봐']) tap(name)

    expect(frames()).toHaveLength(before)
    expect(button('들쥐 지우기')).toBeInTheDocument()
  })

  it('입력 상태에서 대화가 저절로 끝난 순간에 누른 보내기는 쓰던 답을 말하지 않는다', () => {
    const { socket, frames } = renderDialog()
    focusInput()
    write('타이 안녕.')
    wait(1000)
    emit(socket, OTHER_CHARACTER)
    const before = frames().length

    tap('말하기')

    expect(frames()).toHaveLength(before)
    expect(input()).toHaveValue('타이 안녕.')
  })

  it('주된 입력이 마우스이면 초점을 주어도 배치가 그대로이고 바로 보내진다', () => {
    viewport.setCoarse(false)
    const { frames } = renderDialog()
    focusInput()
    expectDialogButtonState()
    write('예')
    tap('보내기')
    expect(frames()).toEqual([LEAVE])
    tap('봐')
    expect(frames()).toHaveLength(2)
  })
})

describe('App 터치 화면에서 글쓰기 칸을 닫은 뒤의 초점', () => {
  alignClocks(1_000_000)

  const composeMail = () => renderRoom({ type: 'mail:composing', recipient: '나래' })

  it.each(['손가락', '키보드'])('그만두기를 %s로 누르면 입력에 있다', async (by) => {
    const { user } = composeMail()
    if (by === '손가락') await user.click(button('그만두기'))
    else {
      act(() => button('그만두기').focus())
      await user.keyboard('{Enter}')
    }
    expectButtonState()
    expect(button('입력')).toHaveFocus()
  })

  it('그만두기를 두 번 두드려도 그 자리에 온 버튼이 명령을 보내지 않는다', () => {
    const { frames } = composeMail()
    tap('그만두기')
    const before = frames().length
    vi.setSystemTime(1_000_699)
    tap('봐')
    expect(frames()).toHaveLength(before)

    vi.setSystemTime(1_000_699 + 700)
    tap('봐')
    expect(frames()).toHaveLength(before + 1)
  })

  it('연결이 끊겨 닫히면 입력에 있다', () => {
    const { socket } = composeMail()
    disconnect(socket)
    expectButtonState()
    expect(button('입력')).toHaveFocus()
  })

  it('한 줄 대화가 열리며 닫히면 메뉴에 있다', () => {
    const { socket } = composeMail()
    emit(socket, DIALOG)
    expectDialogButtonState()
    expect(menuButton()).toHaveFocus()
  })
})
