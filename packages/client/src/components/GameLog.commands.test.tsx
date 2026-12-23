import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { SERVER_EVENT_SAMPLES } from '../test/serverEventSamples.testutil'
import type { LoggedCommand, LoggedEvent } from '../transport/wsClient'
import { GameLog } from './GameLog'

// 명령 줄은 그릴 때마다 command 클래스를 한 번 읽는다. 읽은 횟수로 다시 그렸는지 본다.
const commandRow = vi.hoisted(() => ({ renders: 0 }))
vi.mock('./GameLog.module.css', () => ({
  default: {
    get command() {
      commandRow.renders += 1
      return 'command'
    },
  },
}))

const notice = (seq: number): LoggedEvent => ({ seq, event: SERVER_EVENT_SAMPLES['mail:waiting'] })
const attacked = (seq: number): LoggedEvent => ({
  seq,
  event: SERVER_EVENT_SAMPLES['combat:attacked'],
})
const command = (seq: number, text: string): LoggedCommand => ({ seq, text })

function commandRows(): HTMLElement[] {
  return screen.getAllByRole('listitem').filter((row) => row.hasAttribute('data-command'))
}

beforeEach(() => {
  commandRow.renders = 0
})

describe('GameLog 명령 줄', () => {
  it('이벤트 사이에 친 글을 그리고 `>`는 장식으로, `명령`은 스크린 리더용 글로 둔다', () => {
    render(<GameLog events={[notice(0), notice(2)]} commands={[command(1, '쥐 공격')]} />)

    const items = screen.getAllByRole('listitem')
    expect(items.map((row) => row.hasAttribute('data-command'))).toEqual([false, true, false])
    const row = items[1]
    expect(row).not.toHaveAttribute('data-event-type')
    expect(row?.querySelector('[aria-hidden="true"]')).toHaveTextContent(/^>$/)
    expect(row?.querySelector('.visually-hidden')).toHaveTextContent(/^명령$/)
    expect(row?.querySelector('code')?.textContent).toBe('쥐 공격')
  })

  it('공백을 그대로 두고 태그처럼 보이는 글도 글자로만 그린다', () => {
    const text = '  <b>굵게</b>   말 '
    render(<GameLog events={[]} commands={[command(0, text)]} />)

    const code = commandRows()[0]?.querySelector('code')
    expect(code?.textContent).toBe(text)
    expect(code?.childElementCount).toBe(0)
    expect(code).toHaveStyle({ whiteSpace: 'pre-wrap' })
  })

  it('전체 탭에만 보인다', async () => {
    const user = userEvent.setup()
    render(<GameLog events={[attacked(0)]} commands={[command(1, '쥐 공격')]} />)
    expect(commandRows()).toHaveLength(1)

    await user.click(screen.getByRole('button', { name: '전투' }))
    expect(screen.getAllByRole('listitem')).toHaveLength(1)
    expect(commandRows()).toHaveLength(0)

    await user.click(screen.getByRole('button', { name: '대화' }))
    expect(screen.queryAllByRole('listitem')).toHaveLength(0)

    await user.click(screen.getByRole('button', { name: '전체' }))
    expect(commandRows()).toHaveLength(1)
  })

  it('새 이벤트나 명령이 와도 이미 그린 명령 줄을 다시 그리지 않는다', () => {
    const events = [notice(0)]
    const commands = [command(1, '동')]
    const { rerender } = render(<GameLog events={events} commands={commands} />)
    expect(commandRow.renders).toBe(1)

    const more = [...events, notice(2)]
    rerender(<GameLog events={more} commands={commands} />)
    expect(screen.getAllByRole('listitem')).toHaveLength(3)
    expect(commandRow.renders).toBe(1)

    rerender(<GameLog events={more} commands={[...commands, command(3, '서')]} />)
    expect(commandRows()).toHaveLength(2)
    expect(commandRow.renders).toBe(2)
  })
})
