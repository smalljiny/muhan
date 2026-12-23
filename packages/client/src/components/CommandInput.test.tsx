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
