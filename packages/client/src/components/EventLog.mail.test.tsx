import { render, screen } from '@testing-library/react'
import type { ServerEvent } from 'shared'
import { describe, expect, it } from 'vitest'

import type { LoggedEvent } from '../transport/wsClient'
import { EventLog } from './EventLog'

// 쓰기 안내 두 줄과 편지 본문의 빈 줄·들여쓰기를 pre-wrap으로 보존한다(post-office-mail 계획 7).

function logged(events: readonly ServerEvent[]): LoggedEvent[] {
  return events.map((event, seq) => ({ seq, event }))
}

function codeOf(item: HTMLElement): HTMLElement {
  const code = item.querySelector('code')
  expect(code).not.toBeNull()
  return code as HTMLElement
}

describe('EventLog mail rows', () => {
  it('preserves the two compose prompt lines', () => {
    render(<EventLog events={logged([{ type: 'mail:composing', recipient: '철수' }])} />)

    const code = codeOf(screen.getAllByRole('listitem')[0] as HTMLElement)
    expect(code).toHaveStyle({ whiteSpace: 'pre-wrap' })
    expect(code.textContent?.split('\n')).toHaveLength(2)
  })

  it('preserves blank lines and leading spaces of letters', () => {
    render(
      <EventLog
        events={logged([
          {
            type: 'mail:letters',
            // 2026-12-21T01:02:03Z
            letters: [{ sender: '철수', sentAt: 1797814923000, lines: ['안녕', '', '  들여쓰기'] }],
          },
        ])}
      />,
    )

    const code = codeOf(screen.getAllByRole('listitem')[0] as HTMLElement)
    expect(code).toHaveStyle({ whiteSpace: 'pre-wrap' })
    expect(code.textContent?.split('\n')).toEqual([
      '---',
      '철수 (Mon Dec 21 10:02:03 2026)님에게서의 편지:',
      '',
      '안녕',
      '',
      '  들여쓰기',
    ])
  })

  it('does not preserve whitespace for single-line mail rows', () => {
    render(<EventLog events={logged([{ type: 'mail:sent' }])} />)

    const code = codeOf(screen.getAllByRole('listitem')[0] as HTMLElement)
    expect(code.getAttribute('style')).toBeNull()
  })
})
