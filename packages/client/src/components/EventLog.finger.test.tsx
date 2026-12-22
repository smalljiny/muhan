import { render, screen } from '@testing-library/react'
import { expect, it } from 'vitest'

import { EventLog } from './EventLog'

// 머리 줄의 오른쪽 맞춤 공백과 줄바꿈을 pre-wrap으로 보존한다(user-finger-lookup 스펙 §3.7).
it('preserves alignment spaces and line breaks of finger results', () => {
  render(
    <EventLog
      events={[
        {
          seq: 0,
          event: {
            type: 'finger:result',
            name: '철수',
            race: 5,
            class: 4,
            presence: { kind: 'online' },
            mail: { kind: 'none' },
          },
        },
      ]}
    />,
  )

  const code = screen.getByRole('listitem').querySelector('code')
  expect(code?.style.whiteSpace).toBe('pre-wrap')
  expect(code?.textContent?.split('\n')).toHaveLength(3)
})
