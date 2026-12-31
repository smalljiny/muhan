import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import type { ErrorLook } from './errorLook'
import { SessionErrorBanner } from './SessionErrorBanner'
import styles from './SessionErrorBanner.module.css'

// 어느 자리에서 어떤 모양인지는 errorLook.test.ts가, 자리마다 보이는 것은 App.rejections.test.tsx가 본다.

const ERROR: ErrorLook = { tone: 'error', role: 'alert' }

describe('SessionErrorBanner', () => {
  it('renders a character permission message for unauthorized', () => {
    render(
      <SessionErrorBanner
        look={ERROR}
        error={{ code: 'unauthorized', message: 'no token' }}
        onDismiss={vi.fn()}
      />,
    )
    expect(screen.getByText('해당 캐릭터에 대한 권한이 없습니다.')).toBeInTheDocument()
    expect(screen.queryByText(/재인증/)).not.toBeInTheDocument()
  })

  it('renders a permission message for forbidden', () => {
    render(
      <SessionErrorBanner
        look={ERROR}
        error={{ code: 'forbidden', message: 'nope' }}
        onDismiss={vi.fn()}
      />,
    )
    expect(screen.getByText(/권한/)).toBeInTheDocument()
  })

  it('renders the exact forbidden message distinct from the unauthorized message', () => {
    render(
      <SessionErrorBanner
        look={ERROR}
        error={{ code: 'forbidden', message: 'nope' }}
        onDismiss={vi.fn()}
      />,
    )
    expect(screen.getByText('권한이 없습니다.')).toBeInTheDocument()
    expect(screen.queryByText('해당 캐릭터에 대한 권한이 없습니다.')).not.toBeInTheDocument()
  })

  it('renders a retry message for session_state', () => {
    render(
      <SessionErrorBanner
        look={ERROR}
        error={{ code: 'session_state', message: 'bad state' }}
        onDismiss={vi.fn()}
      />,
    )
    expect(screen.getByText(/다시/)).toBeInTheDocument()
  })

  it('renders a general message for other codes', () => {
    render(
      <SessionErrorBanner
        look={ERROR}
        error={{ code: 'internal', message: 'boom' }}
        onDismiss={vi.fn()}
      />,
    )
    expect(screen.getByText(/오류/)).toBeInTheDocument()
  })

  it('also shows the server-provided message', () => {
    render(
      <SessionErrorBanner
        look={ERROR}
        error={{ code: 'forbidden', message: '접근 거부됨' }}
        onDismiss={vi.fn()}
      />,
    )
    expect(screen.getByText(/접근 거부됨/)).toBeInTheDocument()
  })

  it('keeps the guidance and the message in separate paragraphs with a space between them', () => {
    render(
      <SessionErrorBanner
        look={ERROR}
        error={{ code: 'forbidden', message: '접근 거부됨' }}
        onDismiss={vi.fn()}
      />,
    )
    const guidance = screen.getByText('권한이 없습니다.')
    const message = screen.getByText('접근 거부됨')
    expect([guidance.tagName, message.tagName]).toEqual(['P', 'P'])
    expect(message).not.toBe(guidance)
    expect(screen.getByRole('alert')).toHaveTextContent(/^권한이 없습니다\. 접근 거부됨/)
  })

  it('renders a close button of type="button" inside the alert', () => {
    render(
      <SessionErrorBanner
        look={ERROR}
        error={{ code: 'forbidden', message: 'nope' }}
        onDismiss={vi.fn()}
      />,
    )
    const button = screen.getByRole('button', { name: '닫기' })
    expect(button).toHaveAttribute('type', 'button')
    expect(screen.getByRole('alert')).toContainElement(button)
  })

  it('calls onDismiss once when the close button is clicked', async () => {
    const user = userEvent.setup()
    const onDismiss = vi.fn()
    render(
      <SessionErrorBanner
        look={ERROR}
        error={{ code: 'internal', message: '잠시 뒤 다시 하세요.' }}
        onDismiss={onDismiss}
      />,
    )
    await user.click(screen.getByRole('button', { name: '닫기' }))
    expect(onDismiss).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['alert', 'alert'],
    [undefined, null],
  ] as const)(
    '안내는 role(%s)과 상관없이 받은 문구만 붉지 않게 보이고 닫힌다',
    async (role, attribute) => {
      const user = userEvent.setup()
      const onDismiss = vi.fn()
      const { container } = render(
        <SessionErrorBanner
          look={{ tone: 'notice', role }}
          error={{ code: 'rule_rejected', message: '조금 더 기다리세요.' }}
          onDismiss={onDismiss}
        />,
      )

      const banner = container.firstElementChild
      expect(banner).toHaveTextContent(/^조금 더 기다리세요\.닫기$/)
      expect(banner?.getAttribute('role')).toBe(attribute)
      expect(banner).toHaveClass(styles.notice!)
      expect(container.getElementsByClassName(styles.guidance!)).toHaveLength(0)

      await user.click(screen.getByRole('button', { name: '닫기' }))
      expect(onDismiss).toHaveBeenCalledTimes(1)
    },
  )
})
