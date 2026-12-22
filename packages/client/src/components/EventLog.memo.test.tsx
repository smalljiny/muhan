import { render, screen } from '@testing-library/react'
import { expect, it } from 'vitest'

import { EventLog } from './EventLog'

// 접속 때 받은 메모의 머리줄·본문줄 줄바꿈을 pre-wrap으로 보존한다(offline-memo-notes 스펙 §3.6).
it('preserves line breaks of delivered memos', () => {
  render(
    <EventLog
      events={[
        {
          seq: 0,
          event: {
            type: 'memo:delivered',
            memos: [{ sender: '철수', sentAt: 0, text: '안녕' }],
          },
        },
      ]}
    />,
  )

  const code = screen.getByRole('listitem').querySelector('code')
  expect(code).toHaveStyle({ whiteSpace: 'pre-wrap' })
  expect(code?.textContent?.split('\n')).toHaveLength(2)
})
