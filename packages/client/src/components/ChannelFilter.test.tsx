import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import { ChannelFilter } from './ChannelFilter'
import { CHAT_STREAM_CHANNELS } from './streamChannel'
import type { ChatStreamChannel } from './streamChannel'

const LABELS = [
  '말',
  '표현',
  '감정표현',
  '외침',
  '이야기',
  '그룹말',
  '패거리말',
  '사랑말',
  '잡담',
  '환호',
  '공지',
]

function renderFilter(hiddenIds: readonly ChatStreamChannel[] = []) {
  const user = userEvent.setup()
  const onToggle = vi.fn<(id: ChatStreamChannel) => void>()
  const view = render(<ChannelFilter hidden={new Set(hiddenIds)} onToggle={onToggle} />)
  const group = screen.getByRole('group', { name: '채널 표시' })
  const checkbox = (name: string) => within(group).getByRole('checkbox', { name })
  return { ...view, user, onToggle, group, checkbox }
}

describe('ChannelFilter', () => {
  it('renders the ten channel checkboxes in order inside the named group', () => {
    const { group, checkbox } = renderFilter()

    // toEqual은 DOM 노드를 구조로 비교해 순서가 바뀌어도 통과하므로 자리마다 toBe로 같은 요소인지 본다.
    const checkboxes = within(group).getAllByRole('checkbox')
    expect(checkboxes).toHaveLength(LABELS.length)
    LABELS.forEach((label, index) => expect(checkboxes[index]).toBe(checkbox(label)))
  })

  it('checks a channel only while it is visible', () => {
    const hidden: readonly ChatStreamChannel[] = ['say', 'broadcast']
    const { checkbox } = renderFilter(hidden)

    for (const { id, label } of CHAT_STREAM_CHANNELS) {
      if (hidden.includes(id)) expect(checkbox(label)).not.toBeChecked()
      else expect(checkbox(label)).toBeChecked()
    }
  })

  it('keeps every checkbox enabled', () => {
    const { checkbox } = renderFilter(['notice'])

    for (const label of LABELS) expect(checkbox(label)).toBeEnabled()
  })

  it.each(CHAT_STREAM_CHANNELS)(
    'calls onToggle once with $id when its checkbox is clicked',
    async ({ id, label }) => {
      const { user, onToggle, checkbox } = renderFilter()

      await user.click(checkbox(label))

      expect(onToggle.mock.calls).toEqual([[id]])
    },
  )

  it('calls onToggle once when the label text is clicked', async () => {
    const { user, onToggle, group } = renderFilter()

    await user.click(within(group).getByText('잡담'))

    expect(onToggle.mock.calls).toEqual([['broadcast']])
  })

  it('calls onToggle once when Space is pressed on a focused hidden channel', async () => {
    const { user, onToggle, checkbox } = renderFilter(['yell'])

    checkbox('외침').focus()
    await user.keyboard(' ')

    expect(onToggle.mock.calls).toEqual([['yell']])
  })

  it('follows the hidden prop instead of keeping its own checked state', async () => {
    const { user, onToggle, checkbox, rerender } = renderFilter()

    await user.click(checkbox('말'))
    expect(checkbox('말')).toBeChecked()

    rerender(<ChannelFilter hidden={new Set(['say'])} onToggle={onToggle} />)
    expect(checkbox('말')).not.toBeChecked()
  })

  it('lays out the checkboxes in an inner element, not in the fieldset', () => {
    const { group, checkbox } = renderFilter()

    expect(group.style.display).toBe('')
    expect(group.firstElementChild?.tagName).toBe('LEGEND')
    for (const label of LABELS) {
      const wrapper = checkbox(label).closest('label')?.parentElement
      expect(wrapper?.parentElement).toBe(group)
      expect(wrapper).toHaveStyle({ display: 'flex' })
    }
  })

  it('uses no tab, toggle-button or live-region semantics', () => {
    const { container } = renderFilter()

    expect(container.querySelector('[role="tablist"], [aria-pressed], [aria-live]')).toBeNull()
  })
})
