import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import { OptionsForm } from './OptionsForm'

function renderForm(disabled = false) {
  const user = userEvent.setup()
  const onSet = vi.fn<(value?: number) => void>()
  const onClear = vi.fn<() => void>()
  render(<OptionsForm disabled={disabled} onSet={onSet} onClear={onClear} />)
  const input = screen.getByLabelText('도망수치')
  const setButton = screen.getByRole('button', { name: '설정' })
  const clearButton = screen.getByRole('button', { name: '해제' })
  return { user, onSet, onClear, input, setButton, clearButton }
}

describe('OptionsForm', () => {
  it('calls onSet with no argument when the input is empty', async () => {
    const { user, onSet, onClear, setButton } = renderForm()

    await user.click(setButton)

    expect(onSet).toHaveBeenCalledTimes(1)
    expect(onSet.mock.calls[0]).toEqual([undefined])
    expect(onClear).not.toHaveBeenCalled()
  })

  it('treats whitespace-only input as empty', async () => {
    const { user, onSet, input, setButton } = renderForm()

    await user.type(input, '   ')
    await user.click(setButton)

    expect(onSet.mock.calls).toEqual([[undefined]])
  })

  it.each([
    ['30', 30],
    ['1', 1],
    ['0', 0],
    ['-5', -5],
    ['65566', 65566],
    ['2147483647', 2147483647],
    ['-2147483648', -2147483648],
  ])('calls onSet(%s) for an in-range integer', async (text, value) => {
    const { user, onSet, input, setButton } = renderForm()

    await user.type(input, text)
    await user.click(setButton)

    expect(onSet.mock.calls).toEqual([[value]])
  })

  it('trims surrounding whitespace around an integer before calling onSet', async () => {
    const { user, onSet, input, setButton } = renderForm()

    await user.type(input, '  30  ')
    await user.click(setButton)

    expect(onSet.mock.calls).toEqual([[30]])
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it.each(['1.5', 'abc', '2147483648', '-2147483649', '3e2', '+3', '--1', '1 2'])(
    'does not call onSet for %s',
    async (text) => {
      const { user, onSet, input, setButton } = renderForm()

      await user.type(input, text)
      await user.click(setButton)

      expect(onSet).not.toHaveBeenCalled()
    },
  )

  it.each(['1.5', 'abc', '2147483648'])(
    'shows an inline hint and marks the input invalid for %s',
    async (text) => {
      const { user, input, setButton } = renderForm()

      expect(screen.queryByRole('alert')).not.toBeInTheDocument()
      expect(input).not.toHaveAttribute('aria-invalid')

      await user.type(input, text)
      await user.click(setButton)

      expect(screen.getByRole('alert')).toHaveTextContent('정수를 입력하세요.')
      expect(input).toHaveAttribute('aria-invalid', 'true')
    },
  )

  it('clears the hint once the input becomes a valid integer', async () => {
    const { user, onSet, input, setButton } = renderForm()

    await user.type(input, 'abc')
    await user.click(setButton)
    await user.clear(input)
    await user.type(input, '3')

    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(input).not.toHaveAttribute('aria-invalid')
    expect(onSet).not.toHaveBeenCalled()
  })

  it('keeps the hint while the edited input is still invalid, and clears it on a valid set', async () => {
    const { user, onSet, input, setButton } = renderForm()

    await user.type(input, 'abc')
    await user.click(setButton)
    await user.type(input, 'd')
    expect(screen.getByRole('alert')).toHaveTextContent('정수를 입력하세요.')

    await user.clear(input)
    await user.click(setButton)

    expect(onSet.mock.calls).toEqual([[undefined]])
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(input).not.toHaveAttribute('aria-invalid')
  })

  it('calls onClear once when 해제 is clicked', async () => {
    const { user, onSet, onClear, clearButton } = renderForm()

    await user.click(clearButton)

    expect(onClear).toHaveBeenCalledTimes(1)
    expect(onSet).not.toHaveBeenCalled()
  })

  it('uses type="button" so neither button submits an enclosing form', () => {
    const { setButton, clearButton } = renderForm()

    expect(setButton).toHaveAttribute('type', 'button')
    expect(clearButton).toHaveAttribute('type', 'button')
  })

  it('disables the input and both buttons when disabled', async () => {
    const { user, onSet, onClear, input, setButton, clearButton } = renderForm(true)

    expect(input).toBeDisabled()
    expect(setButton).toBeDisabled()
    expect(clearButton).toBeDisabled()

    await user.click(setButton)
    await user.click(clearButton)
    expect(onSet).not.toHaveBeenCalled()
    expect(onClear).not.toHaveBeenCalled()
  })
})
