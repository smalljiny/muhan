import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import { StatefulCommandInput } from '../test/StatefulCommandInput.testutil'

// composer 연결용 선택 props(post-office-mail 계획 Story 9 T9.3, 결정 6) — 자리표시·빈 줄 제출·상태 힌트.
// 기본값(빈 입력 차단)은 CommandInput.test.tsx가 그대로 본다.

describe('CommandInput composer props', () => {
  it('placeholder를 입력란 자리표시로 보인다', () => {
    render(<StatefulCommandInput onSubmit={vi.fn()} placeholder="-: " />)

    expect(screen.getByRole('textbox')).toHaveAttribute('placeholder', '-: ')
  })

  it('allowEmpty가 참이면 빈 줄도 제출한다', async () => {
    const user = userEvent.setup()
    const onSubmit = vi.fn()
    render(<StatefulCommandInput onSubmit={onSubmit} allowEmpty />)

    await user.type(screen.getByRole('textbox'), '{Enter}')

    expect(onSubmit).toHaveBeenCalledTimes(1)
    expect(onSubmit).toHaveBeenCalledWith('')
  })

  it('allowEmpty가 참이어도 disabled면 제출하지 않는다', async () => {
    const user = userEvent.setup()
    const onSubmit = vi.fn()
    render(<StatefulCommandInput onSubmit={onSubmit} allowEmpty disabled />)

    await user.type(screen.getByRole('textbox'), '{Enter}')

    expect(onSubmit).not.toHaveBeenCalled()
  })

  it('allowEmpty가 없으면 빈 줄을 제출하지 않는다', async () => {
    const user = userEvent.setup()
    const onSubmit = vi.fn()
    render(<StatefulCommandInput onSubmit={onSubmit} />)

    await user.type(screen.getByRole('textbox'), '{Enter}')

    expect(onSubmit).not.toHaveBeenCalled()
  })

  it('hint가 있으면 입력란 위에 한 줄로 보이고, 비어 있으면 그리지 않는다', () => {
    const { rerender } = render(
      <StatefulCommandInput onSubmit={vi.fn()} hint="철수에게 편지를 쓰는 중 (0/40줄)" />,
    )
    expect(screen.getByText('철수에게 편지를 쓰는 중 (0/40줄)')).toBeInTheDocument()

    rerender(<StatefulCommandInput onSubmit={vi.fn()} hint="" />)
    expect(screen.queryByText(/편지를 쓰는 중/)).not.toBeInTheDocument()
  })
})
