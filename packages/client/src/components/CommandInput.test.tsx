import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import { StatefulCommandInput } from '../test/StatefulCommandInput.testutil'

describe('CommandInput', () => {
  it('calls onSubmit with the typed text on submit', async () => {
    const user = userEvent.setup()
    const onSubmit = vi.fn()
    render(<StatefulCommandInput onSubmit={onSubmit} />)

    await user.type(screen.getByRole('textbox'), '안녕')
    await user.click(screen.getByRole('button', { name: '보내기' }))

    expect(onSubmit).toHaveBeenCalledTimes(1)
    expect(onSubmit).toHaveBeenCalledWith('안녕')
  })

  it('clears the input after a successful submit', async () => {
    const user = userEvent.setup()
    render(<StatefulCommandInput onSubmit={vi.fn()} />)

    const input = screen.getByRole('textbox')
    await user.type(input, '반향')
    await user.click(screen.getByRole('button', { name: '보내기' }))

    expect(input).toHaveValue('')
  })

  it('submits via Enter key inside the field', async () => {
    const user = userEvent.setup()
    const onSubmit = vi.fn()
    render(<StatefulCommandInput onSubmit={onSubmit} />)

    await user.type(screen.getByRole('textbox'), '엔터{Enter}')

    expect(onSubmit).toHaveBeenCalledWith('엔터')
  })

  it('does not call onSubmit when the input is empty', async () => {
    const user = userEvent.setup()
    const onSubmit = vi.fn()
    render(<StatefulCommandInput onSubmit={onSubmit} />)

    await user.click(screen.getByRole('button', { name: '보내기' }))

    expect(onSubmit).not.toHaveBeenCalled()
  })

  it('focusRequest는 처음 값에서는 초점을 옮기지 않고 바뀔 때만 옮긴다', () => {
    const { rerender } = render(<StatefulCommandInput onSubmit={vi.fn()} focusRequest={3} />)
    expect(screen.getByRole('textbox')).not.toHaveFocus()

    rerender(<StatefulCommandInput onSubmit={vi.fn()} focusRequest={4} />)
    expect(screen.getByRole('textbox')).toHaveFocus()
  })

  // 글쓰기 칸을 닫은 click이나 Enter가 그 자리에 돌아온 입력란에 이어져도 치던 글을 보내지 않는다.
  it('이어서 누른 click과 누르고 있는 Enter는 보내지 않는다', async () => {
    const user = userEvent.setup()
    const onSubmit = vi.fn()
    render(<StatefulCommandInput onSubmit={onSubmit} />)
    await user.type(screen.getByRole('textbox'), '사과 버려')
    const send = screen.getByRole('button', { name: '보내기' })

    fireEvent.click(send, { detail: 2 })
    expect(onSubmit).not.toHaveBeenCalled()
    expect(fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Enter', repeat: true })).toBe(
      false,
    )
    expect(fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Enter' })).toBe(true)

    fireEvent.click(send, { detail: 1 })
    expect(onSubmit).toHaveBeenCalledExactlyOnceWith('사과 버려')
  })

  describe('when disabled', () => {
    it('disables the submit button', () => {
      render(<StatefulCommandInput onSubmit={vi.fn()} disabled />)

      expect(screen.getByRole('button', { name: '보내기' })).toBeDisabled()
    })

    it('does not call onSubmit when Enter is pressed', async () => {
      const user = userEvent.setup()
      const onSubmit = vi.fn()
      render(<StatefulCommandInput onSubmit={onSubmit} disabled />)

      await user.type(screen.getByRole('textbox'), '봐{Enter}')

      expect(onSubmit).not.toHaveBeenCalled()
    })

    it('does not call onSubmit when the form submit event fires directly', async () => {
      // 비활성 버튼이 막는 암묵적 제출과 달리, 폼 submit 이벤트를 직접 발생시키면 handleSubmit의
      // disabled 가드만이 송신을 막는다.
      const user = userEvent.setup()
      const onSubmit = vi.fn()
      render(<StatefulCommandInput onSubmit={onSubmit} disabled />)

      const input = screen.getByRole('textbox')
      await user.type(input, '봐')
      const form = input.closest('form')
      expect(form).not.toBeNull()
      fireEvent.submit(form as HTMLFormElement)

      expect(onSubmit).not.toHaveBeenCalled()
    })
  })
})
