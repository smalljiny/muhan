import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { SERVER_EVENT_SAMPLES } from '../test/serverEventSamples.testutil'
import type { LoggedCommand, LoggedEvent } from '../transport/wsClient'
import { GameLog } from './GameLog'

// 클라이언트가 로그에 더한 알림 줄(web-client-compose-box 스펙 §3.5). 서버의 알림 줄과 모양이 같다.
// 알림 줄은 그릴 때마다 notice 클래스를 한 번 읽는다. 읽은 횟수로 다시 그렸는지 본다.
const noticeRow = vi.hoisted(() => ({ renders: 0 }))
vi.mock('./GameLog.module.css', () => ({
  default: {
    get notice() {
      noticeRow.renders += 1
      return 'notice'
    },
    row: 'row',
    label: 'label',
    text: 'text',
  },
}))

const TEXT = '편지 쓰기를 그만두었습니다.'
const attacked = (seq: number): LoggedEvent => ({
  seq,
  event: SERVER_EVENT_SAMPLES['combat:attacked'],
})
const notice = (seq: number): LoggedCommand => ({ seq, text: TEXT, notice: true })
const SERVER_REJECTION = '조금 더 기다리세요.'
const LOCAL_REJECTION = '무엇을 버리실려구요?'
const REJECTION_EVENTS: readonly LoggedEvent[] = [
  attacked(0),
  { seq: 1, event: { type: 'error', code: 'rule_rejected', message: SERVER_REJECTION } },
]
const REJECTION_COMMANDS: readonly LoggedCommand[] = [
  { seq: 2, text: LOCAL_REJECTION, notice: true, rejection: true },
]

beforeEach(() => {
  noticeRow.renders = 0
})

describe('GameLog 클라이언트 알림 줄', () => {
  it('명령 줄이 아니라 `알림` 줄로 그린다', () => {
    render(<GameLog events={[attacked(0)]} commands={[notice(1)]} />)

    const row = screen.getAllByRole('listitem')[1]!
    expect(row).toHaveClass('row', 'notice')
    expect(row).not.toHaveAttribute('data-command')
    expect(within(row).getByText('알림')).toHaveClass('label')
    expect(row.querySelector('code')).toHaveTextContent(TEXT)
    expect(row).toHaveTextContent(`알림 ${TEXT}`)
  })

  it('서버의 알림 줄과 모양이 같다', () => {
    render(
      <GameLog
        events={[{ seq: 0, event: SERVER_EVENT_SAMPLES['mail:waiting'] }]}
        commands={[notice(1)]}
      />,
    )

    const [server, client] = screen.getAllByRole('listitem').map((row) => ({
      row: row.className,
      parts: [...row.children].map((part) => [part.tagName, part.className]),
      label: row.firstElementChild?.textContent,
    }))
    expect(client).toEqual(server)
  })

  it('전체 탭에만 보인다', async () => {
    const user = userEvent.setup()
    render(<GameLog events={[attacked(0)]} commands={[notice(1)]} />)
    expect(screen.getByText(TEXT)).toBeInTheDocument()

    for (const tab of ['전투', '대화']) {
      await user.click(screen.getByRole('button', { name: tab }))
      expect(screen.queryByText(TEXT)).not.toBeInTheDocument()
    }
  })

  it('새 이벤트가 와도 이미 그린 알림 줄을 다시 그리지 않는다', () => {
    const commands = [notice(1)]
    const { rerender } = render(<GameLog events={[attacked(0)]} commands={commands} />)
    expect(noticeRow.renders).toBe(1)

    rerender(<GameLog events={[attacked(0), attacked(2)]} commands={commands} />)
    expect(screen.getAllByRole('listitem')).toHaveLength(3)
    expect(noticeRow.renders).toBe(1)
  })
})

describe('GameLog 거절 줄', () => {
  it.each(['전체', '전투', '대화'])(
    '%s 탭에서 서버의 거절과 로컬 거절이 한 번씩 `알림` 줄로 보인다',
    async (tab) => {
      const user = userEvent.setup()
      render(<GameLog events={REJECTION_EVENTS} commands={REJECTION_COMMANDS} />)
      await user.click(screen.getByRole('button', { name: tab }))

      for (const text of [SERVER_REJECTION, LOCAL_REJECTION]) {
        const row = screen.getByText(text).closest('li')!
        expect(row).toHaveClass('row', 'notice')
        expect(within(row).getByText('알림')).toHaveClass('label')
      }
    },
  )
})
