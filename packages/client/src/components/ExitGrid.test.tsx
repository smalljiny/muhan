import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import { ExitGrid } from './ExitGrid'

const list = () => screen.getByRole('list', { name: '출구' })

describe('ExitGrid', () => {
  it('접근성 트리에는 갈 수 있는 출구만 있고 없는 방위는 보이기만 한다', () => {
    render(<ExitGrid exits={['휴게실', '동', '북']} onMove={vi.fn()} />)

    const items = within(list()).getAllByRole('listitem')
    expect(items.map((item) => item.textContent)).toEqual(['북', '동', '휴게실'])

    const south = within(list()).getByText('남')
    expect(south.closest('[aria-hidden="true"]')).not.toBeNull()
    expect(south.closest('button')).toBeNull()
    // 방위 열 자리와 빈칸 두 자리, 그 밖의 출구 하나다.
    expect(list().children).toHaveLength(13)
  })

  it('누른 출구의 이름을 그대로 넘긴다', async () => {
    const user = userEvent.setup()
    const onMove = vi.fn()
    render(<ExitGrid exits={['북', '나가는길']} onMove={onMove} />)

    await user.click(screen.getByRole('button', { name: '나가는길' }))
    await user.click(screen.getByRole('button', { name: '북' }))

    expect(onMove.mock.calls).toEqual([['나가는길'], ['북']])
  })

  it('disabled면 출구를 모두 막는다', () => {
    render(<ExitGrid exits={['북', '나가는길']} onMove={vi.fn()} disabled />)

    for (const button of screen.getAllByRole('button')) expect(button).toBeDisabled()
  })
})
