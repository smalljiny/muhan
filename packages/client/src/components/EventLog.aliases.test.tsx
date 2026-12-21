import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import type { ServerEvent } from 'shared'

import type { LoggedEvent } from '../transport/wsClient'
import { EventLog } from './EventLog'

// 줄임말 목록 행은 설정 목록 행처럼 개행·정렬 공백을 보존하고, 조용한 동기화 표는 그리지 않는다(D15).

function logged(events: readonly ServerEvent[]): LoggedEvent[] {
  return events.map((event, seq) => ({ seq, event }))
}

function codeOf(item: HTMLElement): HTMLElement {
  const code = item.querySelector('code')
  expect(code).not.toBeNull()
  return code as HTMLElement
}

const OPTIONS: ServerEvent = {
  type: 'character:options',
  wimpy: 30,
  familyRecall: true,
  tells: true,
  broadcast: true,
  cheer: true,
}

const LIST: ServerEvent = {
  type: 'alias:table',
  reason: 'list',
  entries: [
    { name: 'ㄱ', body: '북' },
    { name: 'abcdefghijklmn', body: 'x' },
    { name: '공격', body: '$1 때려' },
  ],
}

describe('EventLog alias rows', () => {
  it('renders the alias list row with the same whitespace style as the options row', () => {
    render(<EventLog events={logged([OPTIONS, LIST])} />)

    const items = screen.getAllByRole('listitem')
    const optionsCode = codeOf(items[0] as HTMLElement)
    const listCode = codeOf(items[1] as HTMLElement)
    expect(listCode).toHaveStyle({ whiteSpace: 'pre-wrap' })
    expect(listCode.getAttribute('style')).toBe(optionsCode.getAttribute('style'))
    expect(listCode.textContent?.split('\n')).toEqual([
      '줄임말:',
      '  ㄱ            : 북',
      '  abcdefghijklmn: x',
      '  공격          : $1 때려',
    ])
  })

  it('does not render the sync alias table row', () => {
    render(
      <EventLog
        events={logged([
          { type: 'alias:table', reason: 'sync', entries: [{ name: 'ㄱ', body: '북' }] },
          { type: 'debug:echo:result', text: '퐁' },
        ])}
      />,
    )

    const items = screen.getAllByRole('listitem')
    expect(items).toHaveLength(1)
    expect(items[0]).toHaveTextContent('퐁')
  })
})
