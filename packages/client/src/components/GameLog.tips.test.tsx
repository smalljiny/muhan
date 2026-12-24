import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { SERVER_EVENT_SAMPLES, SERVER_EVENT_TYPES } from '../test/serverEventSamples.testutil'
import type { LoggedCommand, LoggedEvent } from '../transport/wsClient'
import { GameLog } from './GameLog'
import { logCategoryOf } from './logCategory'

// 처음 생긴 일의 안내 줄(web-client-first-time-tips 스펙 §3.2). 분류 이름으로 게임의 글과 가린다.
// 안내 줄은 그릴 때마다 tip 클래스를 한 번 읽는다. 읽은 횟수로 다시 그렸는지 본다.
const tipRow = vi.hoisted(() => ({ renders: 0 }))
vi.mock('./GameLog.module.css', () => ({
  default: {
    get tip() {
      tipRow.renders += 1
      return 'tip'
    },
    row: 'row',
    label: 'label',
    text: 'text',
  },
}))

const attacked = (seq: number): LoggedEvent => ({
  seq,
  event: SERVER_EVENT_SAMPLES['combat:attacked'],
})
const TIP: LoggedCommand = { seq: 1, text: '싸움 안내', tip: 'fight' }

beforeEach(() => {
  tipRow.renders = 0
})

describe('GameLog 안내 줄', () => {
  it('명령이나 알림이 아니라 `도움` 줄로 그린다', () => {
    render(<GameLog events={[attacked(0)]} commands={[TIP]} />)

    const row = screen.getAllByRole('listitem')[1]!
    expect(row).toHaveClass('row', 'tip')
    expect(row).not.toHaveAttribute('data-command')
    expect(within(row).getByText('도움')).toHaveClass('label')
    expect(row.querySelector('code')).toHaveTextContent('싸움 안내')
    expect(row).toHaveTextContent('도움 싸움 안내')
  })

  it('게임의 글은 `도움`이라는 분류를 쓰지 않는다', () => {
    const labels = SERVER_EVENT_TYPES.map(
      (type) => logCategoryOf(SERVER_EVENT_SAMPLES[type], 'c1').label,
    )
    expect(labels).toContain('알림')
    expect(labels).not.toContain('도움')
  })

  it('전체 탭과 그 안내의 탭에만 보인다', async () => {
    const user = userEvent.setup()
    render(<GameLog events={[attacked(0)]} commands={[TIP]} />)

    await user.click(screen.getByRole('button', { name: '전투' }))
    expect(screen.getAllByRole('listitem').at(-1)).toHaveTextContent('도움 싸움 안내')
    await user.click(screen.getByRole('button', { name: '대화' }))
    expect(screen.queryAllByRole('listitem')).toHaveLength(0)
  })

  it('새 이벤트가 와도 이미 그린 안내 줄을 다시 그리지 않는다', () => {
    const commands = [TIP]
    const { rerender } = render(<GameLog events={[attacked(0)]} commands={commands} />)
    expect(tipRow.renders).toBe(1)

    rerender(<GameLog events={[attacked(0), attacked(2)]} commands={commands} />)
    expect(screen.getAllByRole('listitem')).toHaveLength(3)
    expect(tipRow.renders).toBe(1)
  })
})
