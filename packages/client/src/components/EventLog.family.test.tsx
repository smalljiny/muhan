import { render, screen } from '@testing-library/react'
import type { ServerEvent } from 'shared/protocol'
import { expect, it } from 'vitest'

import { EventLog } from './EventLog'

// 패거리 목록의 줄바꿈과 칸 맞춤 공백을 pre-wrap으로 보존한다(family-guild-membership 스펙 §3.7).
it.each<ServerEvent>([
  { type: 'family:composing', step: 'leave' },
  { type: 'family:result', result: { kind: 'applied', family: '낭인' } },
  { type: 'family:notice', notice: { kind: 'joinApproved', gold: 1 } },
  { type: 'family:listing', view: { kind: 'all', families: [] } },
  { type: 'family:newsShown', lines: ['  앞 공백', '', '끝'] },
])('$type 행은 공백을 보존한다', (event) => {
  render(<EventLog events={[{ seq: 0, event }]} />)
  const code = screen.getByRole('listitem').querySelector('code')
  expect(code?.style.whiteSpace).toBe('pre-wrap')
})
