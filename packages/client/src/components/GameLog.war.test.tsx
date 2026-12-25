import { render, screen } from '@testing-library/react'
import { expect, it } from 'vitest'
import type { ServerEvent } from 'shared/protocol'

import { GameLog } from './GameLog'

type Notice = Extract<ServerEvent, { type: 'chat:notice' }>['notice']

function noticeCode(notice: Notice): HTMLElement | null {
  render(<GameLog events={[{ seq: 0, event: { type: 'chat:notice', notice } }]} />)
  return screen.getByRole('listitem').querySelector('code')
}

// 패전 공지는 두 줄이라 줄바꿈을 보존한다(family-war 스펙 §3.3).
it('패전 공지를 두 줄로 보인다', () => {
  const code = noticeCode({ kind: 'warLost', family: '낭인' })
  expect(code?.style.whiteSpace).toBe('pre-wrap')
  expect(code?.textContent?.split('\n')).toHaveLength(2)
})

it('한 줄 공지는 줄바꿈을 보존하지 않는다', () => {
  const code = noticeCode({ kind: 'warCancelled', family: '낭인' })
  expect(code?.style.whiteSpace).toBe('')
})
