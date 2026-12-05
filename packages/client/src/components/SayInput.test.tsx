import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { CHAT_TEXT_MAX } from 'shared/protocol'
import { describe, expect, it, vi } from 'vitest'

import { SayInput } from './SayInput'

const FAILURE_TEXT = '보내지 못했습니다.'

function input(): HTMLElement {
  return screen.getByRole('textbox', { name: '말 입력' })
}

function submitButton(): HTMLElement {
  return screen.getByRole('button', { name: '말' })
}

describe('SayInput', () => {
  it('caps the input length at the shared CHAT_TEXT_MAX', () => {
    render(<SayInput onSay={vi.fn(() => true)} />)

    expect(input()).toHaveAttribute('maxLength', String(CHAT_TEXT_MAX))
  })

  it('does not call onSay for an empty draft', async () => {
    const user = userEvent.setup()
    const onSay = vi.fn(() => true)
    render(<SayInput onSay={onSay} />)

    await user.click(submitButton())

    expect(onSay).not.toHaveBeenCalled()
    expect(screen.queryByText(FAILURE_TEXT)).not.toBeInTheDocument()
  })

  it('sends the draft and clears it when onSay returns true', async () => {
    const user = userEvent.setup()
    const onSay = vi.fn(() => true)
    render(<SayInput onSay={onSay} />)

    await user.type(input(), '안녕')
    await user.click(submitButton())

    expect(onSay).toHaveBeenCalledTimes(1)
    expect(onSay).toHaveBeenCalledWith('안녕')
    expect(input()).toHaveValue('')
    expect(screen.queryByText(FAILURE_TEXT)).not.toBeInTheDocument()
  })

  it('submits with the Enter key', async () => {
    const user = userEvent.setup()
    const onSay = vi.fn(() => true)
    render(<SayInput onSay={onSay} />)

    await user.type(input(), '안녕{Enter}')

    expect(onSay).toHaveBeenCalledWith('안녕')
  })

  it('keeps the draft and shows the failure text when onSay returns false', async () => {
    const user = userEvent.setup()
    const onSay = vi.fn(() => false)
    render(<SayInput onSay={onSay} />)

    await user.type(input(), '안녕')
    await user.click(submitButton())

    expect(onSay).toHaveBeenCalledWith('안녕')
    expect(input()).toHaveValue('안녕')
    expect(screen.getByRole('alert')).toHaveTextContent(FAILURE_TEXT)
  })

  it('removes the failure text after the next successful send', async () => {
    const user = userEvent.setup()
    const onSay = vi
      .fn<(text: string) => boolean>()
      .mockReturnValueOnce(false)
      .mockReturnValue(true)
    render(<SayInput onSay={onSay} />)

    await user.type(input(), '안녕')
    await user.click(submitButton())
    expect(screen.getByText(FAILURE_TEXT)).toBeInTheDocument()

    await user.click(submitButton())

    expect(onSay).toHaveBeenCalledTimes(2)
    expect(screen.queryByText(FAILURE_TEXT)).not.toBeInTheDocument()
    expect(input()).toHaveValue('')
  })

  it('blocks submission when disabled', async () => {
    const user = userEvent.setup()
    const onSay = vi.fn(() => true)
    render(<SayInput onSay={onSay} disabled />)

    await user.type(input(), '안녕{Enter}')
    await user.click(submitButton())

    expect(submitButton()).toBeDisabled()
    expect(onSay).not.toHaveBeenCalled()
    expect(input()).toHaveValue('안녕')
  })
})
