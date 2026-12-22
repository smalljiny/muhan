import { render, screen } from '@testing-library/react'
import { expect, it } from 'vitest'

import { EventLog } from './EventLog'

// 운영자가 쓴 문항의 앞·사이 공백을 pre-wrap으로 보존한다(vote-booth-ballot 스펙 §3.7).
it('투표 문항 행은 앞·사이 공백을 보존한다', () => {
  const question = '  1.  다음   중 고르시오'
  render(
    <EventLog
      events={[
        {
          seq: 0,
          event: {
            type: 'vote:composing',
            revision: 1,
            questions: [question],
            alreadyVoted: false,
          },
        },
      ]}
    />,
  )

  const code = screen.getByRole('listitem').querySelector('code')
  expect(code?.style.whiteSpace).toBe('pre-wrap')
  expect(code?.textContent).toBe(question)
})
