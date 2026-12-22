import { render, screen } from '@testing-library/react'
import type { ServerEvent } from 'shared/protocol'
import { describe, expect, it } from 'vitest'

import { EventLog } from './EventLog'

// 그룹 목록의 줄바꿈과 이름 맞춤 공백을 pre-wrap으로 보존한다(follow-group-commands 스펙 §3.9).

function renderCode(event: ServerEvent): HTMLElement | null {
  render(<EventLog events={[{ seq: 0, event }]} />)
  return screen.getByRole('listitem').querySelector('code')
}

describe('EventLog group rows', () => {
  it('preserves alignment spaces and line breaks of the member list', () => {
    const code = renderCode({
      type: 'group:members',
      leader: { name: '철수', invisible: false, hp: 100, mp: 50 },
      members: [{ name: '영희', invisible: false, hp: 7, mp: 0 }],
    })

    expect(code?.style.whiteSpace).toBe('pre-wrap')
    expect(code?.textContent?.split('\n')).toHaveLength(3)
  })

  it('shows leaving the old leader and following the new one on two lines', () => {
    const code = renderCode({ type: 'group:followed', previousLeader: '영희', leader: '철수' })

    expect(code?.style.whiteSpace).toBe('pre-wrap')
    expect(code?.textContent?.split('\n')).toHaveLength(2)
  })

  it('does not preserve whitespace for group talk', () => {
    const code = renderCode({
      type: 'group:said',
      speakerCharacterId: 'c1',
      speakerName: '철수',
      text: '안녕',
    })

    expect(code).not.toBeNull()
    expect(code?.getAttribute('style')).toBeNull()
  })
})
