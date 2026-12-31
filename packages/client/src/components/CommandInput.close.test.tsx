import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import { StatefulCommandInput } from '../test/StatefulCommandInput.testutil'

// 터치 화면에서만 있는 `닫기`와 빈 줄의 Esc. 여닫은 뒤의 화면과 초점은 App.phoneKeyboard.test.tsx가 본다.

const input = () => screen.getByRole('textbox')
const button = (name: string) => screen.getByRole('button', { name })
const write = (text: string) => fireEvent.change(input(), { target: { value: text } })
const escape = (init: KeyboardEventInit = {}) =>
  fireEvent.keyDown(input(), { key: 'Escape', ...init })
/** 누를 때 초점을 가져가는 기본 동작이 남아 있는지. */
const takesFocus = (target: HTMLElement, detail = 1) => fireEvent.mouseDown(target, { detail })

function renderClosable() {
  const onClose = vi.fn()
  const onSubmit = vi.fn()
  render(<StatefulCommandInput onSubmit={onSubmit} onClose={onClose} />)
  return { onClose, onSubmit }
}

describe('CommandInput의 닫기', () => {
  it('보내기 뒤에 있고, 누르면 보내지 않고 닫는다', () => {
    const { onClose, onSubmit } = renderClosable()
    write('안녕')
    expect(screen.getAllByRole('button').map((it) => it.textContent)).toEqual(['보내기', '닫기'])

    fireEvent.click(button('닫기'), { detail: 1 })

    expect(onClose).toHaveBeenCalledOnce()
    expect(onSubmit).not.toHaveBeenCalled()
    expect(input()).toHaveValue('안녕')
  })

  it('이어 누른 click과 누르고 있는 Enter로는 닫지 않는다', () => {
    const { onClose } = renderClosable()

    fireEvent.click(button('닫기'), { detail: 2 })

    expect(onClose).not.toHaveBeenCalled()
    // `입력`을 두 번 두드린 둘째 탭이 막 온 `닫기`에 떨어져도 키보드가 내려가지 않는다.
    expect(takesFocus(button('닫기'), 2)).toBe(false)
    expect(takesFocus(button('닫기'))).toBe(true)
    expect(fireEvent.keyDown(button('닫기'), { key: 'Enter', repeat: true })).toBe(false)
  })

  it('보내기는 입력란의 초점을 가져가지 않는다', () => {
    renderClosable()
    expect(takesFocus(button('보내기'))).toBe(false)
  })

  it('빈 줄의 Esc로 닫고, 글이 있으면 지우기만 한다', () => {
    const { onClose } = renderClosable()
    write('안녕')

    escape()
    expect(input()).toHaveValue('')
    // 글을 지운 Esc를 계속 누르고 있다.
    escape({ repeat: true })
    expect(onClose).not.toHaveBeenCalled()

    escape()
    expect(onClose).toHaveBeenCalledOnce()
  })

  it.each<[string, KeyboardEventInit]>([
    ['조합 중인', { isComposing: true }],
    ['조합 중이라고 알리지 않는 브라우저의', { keyCode: 229 }],
    ['다른 키와 함께 누른', { shiftKey: true }],
  ])('%s Esc로는 닫지 않는다', (_name, init) => {
    const { onClose } = renderClosable()
    escape(init)
    expect(onClose).not.toHaveBeenCalled()
  })

  it('onClose가 없으면 닫기가 없고 보내기가 초점을 받는다', () => {
    render(<StatefulCommandInput onSubmit={vi.fn()} />)

    expect(screen.queryByRole('button', { name: '닫기' })).toBeNull()
    expect(takesFocus(button('보내기'))).toBe(true)
    expect(escape()).toBe(true)
  })
})
