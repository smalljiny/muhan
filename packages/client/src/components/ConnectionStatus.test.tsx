import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import { ConnectionStatus } from './ConnectionStatus'

const status = () => screen.getByRole('status', { name: '연결 상태' })
const reconnectButton = () => screen.queryByRole('button', { name: '재연결' })

describe('ConnectionStatus', () => {
  it.each([
    ['disconnected', '끊김'],
    ['connecting', '연결 중'],
    ['connected', '연결 중'],
    ['negotiating', '연결 중'],
    ['ready', '연결됨'],
  ] as const)('%s의 문구는 `%s`이고 원래 값은 data-status에 둔다', (value, text) => {
    render(<ConnectionStatus status={value} onReconnect={vi.fn()} />)

    expect(status()).toHaveTextContent(new RegExp(`^${text}$`))
    expect(status()).toHaveAttribute('data-status', value)
  })

  it.each([
    ['disconnected', true],
    ['connecting', true],
    ['connected', true],
    ['negotiating', true],
    ['ready', false],
  ] as const)('%s일 때 재연결 버튼이 보이는지: %s', (value, shown) => {
    render(<ConnectionStatus status={value} onReconnect={vi.fn()} />)

    expect(reconnectButton() !== null).toBe(shown)
  })

  it('calls onReconnect when the reconnect button is clicked', async () => {
    const user = userEvent.setup()
    const onReconnect = vi.fn()
    render(<ConnectionStatus status="disconnected" onReconnect={onReconnect} />)

    await user.click(screen.getByRole('button', { name: '재연결' }))

    expect(onReconnect).toHaveBeenCalledTimes(1)
  })

  it('초점이 있던 재연결 버튼이 사라지면 초점을 연결 상태로 옮긴다', async () => {
    const user = userEvent.setup()
    const { rerender } = render(<ConnectionStatus status="disconnected" onReconnect={vi.fn()} />)
    await user.click(screen.getByRole('button', { name: '재연결' }))

    rerender(<ConnectionStatus status="connecting" onReconnect={vi.fn()} />)
    expect(reconnectButton()).toHaveFocus()

    rerender(<ConnectionStatus status="ready" onReconnect={vi.fn()} />)
    expect(status()).toHaveFocus()
  })

  it('다른 창에 가 있는 동안 연결돼도 초점을 연결 상태로 옮긴다', async () => {
    const user = userEvent.setup()
    const { rerender } = render(<ConnectionStatus status="connecting" onReconnect={vi.fn()} />)
    const button = screen.getByRole('button', { name: '재연결' })
    await user.click(button)

    // 창이 초점을 잃으면 blur가 오지만 document.activeElement는 그대로다.
    fireEvent.blur(button)
    rerender(<ConnectionStatus status="ready" onReconnect={vi.fn()} />)

    expect(status()).toHaveFocus()
  })

  it('초점이 다른 곳에 있으면 연결돼도 옮기지 않는다', async () => {
    const user = userEvent.setup()
    const view = (value: 'connecting' | 'ready') => (
      <>
        <ConnectionStatus status={value} onReconnect={vi.fn()} />
        <input aria-label="다른 칸" />
      </>
    )
    const { rerender } = render(view('connecting'))
    await user.click(screen.getByRole('button', { name: '재연결' }))
    await user.click(screen.getByLabelText('다른 칸'))

    rerender(view('ready'))

    expect(screen.getByLabelText('다른 칸')).toHaveFocus()
  })
})
