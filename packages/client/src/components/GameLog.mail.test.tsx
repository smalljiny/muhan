import { fireEvent, render, screen, within } from '@testing-library/react'
import type { ServerEvent } from 'shared'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { LoggedEvent } from '../transport/wsClient'
import { GameLog } from './GameLog'
import { letterTable, type MailLettersEvent } from './logTable'

// 쓰기 허락은 줄을 남기지 않고(web-client-compose-box 스펙 §3.7), 받은 편지는 편지마다 표로 그린다
// (web-client-letter-table 스펙 §3). 표의 글은 logTable.mail.test.ts가, 나가는 프레임은 App.mailReply.test.tsx가 본다.

// 표의 내용은 그릴 때마다 한 번 만든다. 부른 횟수로 다시 그렸는지 본다.
vi.mock('./logTable', { spy: true })

const DEC_22_2140 = Date.UTC(2026, 11, 22, 12, 40)
const MINUTE = 60_000

function letters(...list: readonly (readonly [string, ...string[]])[]): MailLettersEvent {
  return {
    type: 'mail:letters',
    letters: list.map(([sender, ...lines], index) => ({
      id: `l${index}`,
      sender,
      sentAt: DEC_22_2140 + index * MINUTE,
      lines,
    })),
  }
}

function logged(events: readonly ServerEvent[]): LoggedEvent[] {
  return events.map((event, seq) => ({ seq, event }))
}

function codeOf(item: HTMLElement): HTMLElement {
  const code = item.querySelector('code')
  expect(code).not.toBeNull()
  return code as HTMLElement
}

const regions = () => screen.getAllByRole('region')

afterEach(() => {
  vi.clearAllMocks()
})

describe('GameLog mail rows', () => {
  it('writes no row for the compose grants', () => {
    render(
      <GameLog
        events={logged([
          { type: 'mail:composing', recipient: '철수' },
          { type: 'board:composing' },
        ])}
      />,
    )

    expect(screen.queryAllByRole('listitem')).toHaveLength(0)
  })

  it('does not preserve whitespace for single-line mail rows', () => {
    render(<GameLog events={logged([{ type: 'mail:sent' }])} />)

    const code = codeOf(screen.getAllByRole('listitem')[0] as HTMLElement)
    expect(code.getAttribute('style')).toBeNull()
  })
})

describe('GameLog 편지의 표', () => {
  it('편지 세 통을 항목 하나 안에 받은 순서대로 구역 셋으로 그린다', () => {
    const event = letters(['나래', '안녕', '', '  들여쓰기'], ['철수', '둘째'], ['영희', '셋째'])
    render(<GameLog events={logged([event])} />)

    const items = screen.getAllByRole('listitem')
    expect(items).toHaveLength(1)
    expect(items[0]).toHaveAttribute('data-event-type', 'mail:letters')
    expect(within(items[0] as HTMLElement).getAllByRole('region')).toEqual(regions())
    expect(
      regions().map((region) => ({
        title: within(region).getByRole('heading', { level: 3 }).textContent,
        note: region.querySelector('span')?.textContent,
        body: region.querySelector('p')?.textContent,
        buttons: within(region)
          .getAllByRole('button')
          .map((button) => [button.getAttribute('aria-label'), button.textContent]),
      })),
    ).toEqual([
      {
        title: '나래에게서 온 편지',
        note: '2026년 12월 22일 21시 40분',
        body: '안녕\n\n  들여쓰기',
        buttons: [['나래에게 답장 쓰기', '답장 쓰기']],
      },
      {
        title: '철수에게서 온 편지',
        note: '2026년 12월 22일 21시 41분',
        body: '둘째',
        buttons: [['철수에게 답장 쓰기', '답장 쓰기']],
      },
      {
        title: '영희에게서 온 편지',
        note: '2026년 12월 22일 21시 42분',
        body: '셋째',
        buttons: [['영희에게 답장 쓰기', '답장 쓰기']],
      },
    ])
  })

  it('같은 사람의 편지가 여럿이어도 저마다 제 제목을 가리킨다', () => {
    const event = letters(['나래', '하나'], ['나래', '둘'])
    render(<GameLog events={logged([event, event])} />)

    const named = screen.getAllByRole('region', { name: '나래에게서 온 편지' })
    const ids = named.map((region) => region.getAttribute('aria-labelledby'))
    expect(new Set(ids).size).toBe(4)
    expect(named.map((region) => region.querySelector('h3')?.id)).toEqual(ids)
  })

  it('이름과 본문의 태그 모양 글자는 저마다 다른 요소에 글자로만 들어간다', () => {
    render(<GameLog events={logged([letters(['<b>나래</b>', '<button>써</button>', ' 둘째'])])} />)

    const region = screen.getByRole('region')
    const title = within(region).getByRole('heading')
    const body = within(region).getByText(/둘째/)
    expect(title.textContent).toBe('<b>나래</b>에게서 온 편지')
    expect(body.textContent).toBe('<button>써</button>\n 둘째')
    for (const element of [title, body]) expect(element.childElementCount).toBe(0)
    expect(within(region).getAllByRole('button')).toHaveLength(1)
  })

  it('답장할 수 없는 이름의 편지에는 버튼도 버튼 줄도 없다', () => {
    render(<GameLog events={logged([letters(['검은 나래', '하나'], ['Narae', '둘'])])} />)

    const [uncallable, callable] = regions()
    expect(within(uncallable as HTMLElement).queryByRole('button')).toBeNull()
    expect(uncallable?.lastElementChild?.tagName).toBe('P')
    expect(
      within(callable as HTMLElement).getByRole('button', { name: 'Narae에게 답장 쓰기' }),
    ).toBeEnabled()
  })

  it('가장 최근 묶음의 버튼에만 Tab으로 가고, 앞선 묶음의 버튼도 누를 수 있다', () => {
    const onRun = vi.fn<(text: string) => void>()
    const older = letters(['나래', '하나'], ['철수', '둘'])
    render(
      <GameLog events={logged([older, letters(['영희', '셋'], ['가람', '넷'])])} onRun={onRun} />,
    )

    const buttons = regions().map((region) => within(region).getByRole('button'))
    expect(buttons.map(({ tabIndex }) => tabIndex)).toEqual([-1, -1, 0, 0])

    fireEvent.click(buttons[1] as HTMLElement, { detail: 1 })
    expect(onRun.mock.calls).toEqual([['철수 편지보내기']])
  })

  it('새 이벤트나 명령이 붙거나 콜백이 새로 와도 다시 그리지 않는다', () => {
    const events = logged([letters(['나래', '하나'], ['철수', '둘'])])
    const { rerender } = render(<GameLog events={events} gold={10} onRun={() => undefined} />)
    expect(letterTable).toHaveBeenCalledTimes(2)

    const more: LoggedEvent[] = [...events, { seq: 1, event: { type: 'mail:waiting' } }]
    const commands = [{ seq: 2, text: '봐' }]
    rerender(<GameLog events={more} commands={commands} gold={20} onRun={() => undefined} />)

    expect(screen.getByText('봐')).toBeInTheDocument()
    expect(letterTable).toHaveBeenCalledTimes(2)
  })

  it('지우기를 묻는 줄을 여닫거나 지우는 콜백이 새로 와도 편지를 다시 그리지 않는다', () => {
    const events = logged([letters(['나래', '하나'], ['철수', '둘'])])
    const { rerender } = render(<GameLog events={events} onDeleteLetters={() => true} />)
    expect(letterTable).toHaveBeenCalledTimes(2)

    fireEvent.click(screen.getByRole('button', { name: '편지 지우기' }))
    expect(screen.getByRole('group', { name: '편지 지우기' })).toBeInTheDocument()
    const onDeleteLetters = vi.fn<(letterIds: readonly string[]) => boolean>(() => true)
    rerender(<GameLog events={events} onDeleteLetters={onDeleteLetters} />)
    expect(screen.getByRole('group', { name: '편지 지우기' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '지우기' }))

    expect(screen.queryByRole('group', { name: '편지 지우기' })).toBeNull()
    expect(onDeleteLetters.mock.calls).toEqual([[['l0', 'l1']]])
    expect(letterTable).toHaveBeenCalledTimes(2)
  })

  it('지우는 콜백이 없으면 지우기를 눌러도 줄이 남는다', () => {
    render(<GameLog events={logged([letters(['나래', '하나'])])} />)

    fireEvent.click(screen.getByRole('button', { name: '편지 지우기' }))
    fireEvent.click(screen.getByRole('button', { name: '지우기' }))

    expect(screen.getByRole('group', { name: '편지 지우기' })).toBeInTheDocument()
  })
})
