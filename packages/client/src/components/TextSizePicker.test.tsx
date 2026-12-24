import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import { TextSizePicker } from './TextSizePicker'
import type { TextSize } from './textSizeStorage'

function renderPicker(size: TextSize = 'normal') {
  const user = userEvent.setup()
  const onChoose = vi.fn<(size: TextSize) => void>()
  const view = render(<TextSizePicker size={size} onChoose={onChoose} />)
  const group = screen.getByRole('group', { name: '글자 크기' })
  const radio = (name: string) => within(group).getByRole('radio', { name })
  return { ...view, user, onChoose, group, radio }
}

describe('TextSizePicker', () => {
  it('보통, 크게, 더 크게를 순서대로 놓고 지금 크기만 고른 것으로 보인다', () => {
    const { group, radio } = renderPicker('large')

    const labels = [...group.querySelectorAll('label')].map((label) => label.textContent)
    expect(labels).toEqual(['보통', '크게', '더 크게'])
    expect(radio('보통')).not.toBeChecked()
    expect(radio('크게')).toBeChecked()
    expect(radio('더 크게')).not.toBeChecked()
  })

  it.each([
    { label: '크게', id: 'large' },
    { label: '더 크게', id: 'larger' },
  ])('$label의 글자를 누르면 $id로 한 번 부른다', async ({ label, id }) => {
    const { user, onChoose, group } = renderPicker()

    await user.click(within(group).getByText(label))

    expect(onChoose.mock.calls).toEqual([[id]])
  })

  it('방향키로 다음 크기를 고른다', async () => {
    const { user, onChoose, radio } = renderPicker()

    await user.tab()
    expect(radio('보통')).toHaveFocus()
    await user.keyboard('{ArrowDown}')

    expect(onChoose.mock.calls).toEqual([['large']])
  })

  it('스스로 고른 값을 들지 않고 size를 따른다', async () => {
    const { user, onChoose, radio, rerender } = renderPicker()

    await user.click(radio('더 크게'))
    expect(radio('보통')).toBeChecked()

    rerender(<TextSizePicker size="larger" onChoose={onChoose} />)
    expect(radio('더 크게')).toBeChecked()
  })
})
