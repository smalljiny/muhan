import { fireEvent, render, screen, within } from '@testing-library/react'
import type { ServerEvent } from 'shared/protocol'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { SERVER_EVENT_SAMPLES } from '../test/serverEventSamples.testutil'
import type { LoggedEvent } from '../transport/wsClient'
import { GameLog } from './GameLog'
import {
  boardArticleTable,
  boardListingTable,
  shopTable,
  type BoardArticleEvent,
  type BoardListingEvent,
  type ShopListEvent,
} from './logTable'

// 로그 안의 표(web-client-log-tables 스펙 §3.1·§3.3·§3.4) — 구조, 버튼, 자동 스크롤, 다시 그리기. 표의 글은
// logTable.test.ts가, 나가는 프레임은 App.logTables.test.tsx가 본다.

// 표의 내용은 그릴 때마다 한 번 만든다. 부른 횟수로 다시 그렸는지 본다.
vi.mock('./logTable', { spy: true })

const DEC_24_0905 = Date.UTC(2026, 11, 24, 0, 5)
const NOTICE = SERVER_EVENT_SAMPLES['mail:waiting']

const SHOP: ShopListEvent = {
  type: 'shop:list',
  items: [
    { name: '단검', price: 300, kind: null },
    { name: '보검', price: 12480, kind: null },
  ],
}
const entry = (
  number: number,
  overrides: Partial<BoardListingEvent['entries'][number]> = {},
): BoardListingEvent['entries'][number] => ({
  number,
  author: '철수',
  postedAt: DEC_24_0905,
  lineCount: 5,
  readnum: 3,
  title: '공지',
  ...overrides,
})
const LISTING: BoardListingEvent = {
  type: 'board:listing',
  entries: [entry(12), entry(11, { author: '영희', title: '인사', readnum: -1 })],
}
const ARTICLE: BoardArticleEvent = {
  type: 'board:article',
  ...entry(12),
  lines: ['안녕', '', '  들여쓰기'],
}

function logged(events: readonly ServerEvent[], from = 0): LoggedEvent[] {
  return events.map((event, index) => ({ seq: from + index, event }))
}

const gameLog = () => screen.getByRole('log', { name: '기록' })
const table = (name: string | RegExp) => within(gameLog()).getByRole('region', { name })
const rowsOf = (region: HTMLElement) => within(region).getAllByRole('listitem')
const textsOf = (row: HTMLElement | undefined) =>
  [...(row?.querySelectorAll('span') ?? [])].map((span) => span.textContent)

afterEach(() => {
  vi.clearAllMocks()
})

describe('GameLog 표의 구조', () => {
  it.each([
    ['shop:list', SHOP, '상품들', 2],
    ['board:listing', LISTING, '게시판', 2],
  ])('%s: 이름 있는 구역에 제목과 줄 목록이 있다', (type, event, title, count) => {
    render(<GameLog events={logged([event])} />)

    const region = table(title)
    expect(within(region).getByRole('heading', { level: 3 }).textContent).toBe(title)
    const list = within(region).getByRole('list')
    expect(list).toHaveAttribute('role', 'list')
    expect(within(list).getAllByRole('listitem')).toHaveLength(count)
    expect(region.closest('li')).toHaveAttribute('data-event-type', type)
    expect(region.querySelector('code')).toBeNull()
  })

  it('글은 제목이 이름인 구역이고 제목의 공백 두 칸을 지킨다', () => {
    render(<GameLog events={logged([ARTICLE])} />)

    const region = table(/^12\s+공지$/)
    expect(within(region).getByRole('heading', { level: 3 }).textContent).toBe('12  공지')
    expect(region).toHaveTextContent('철수 · 2026년 12월 24일 9시 5분 · 5줄 · 조회 3')
    expect(region.closest('li')).toHaveAttribute('data-event-type', 'board:article')
  })

  it('같은 종류의 표가 여럿이어도 저마다 제 제목을 가리킨다', () => {
    render(<GameLog events={logged([SHOP, SHOP])} />)

    const regions = within(gameLog()).getAllByRole('region', { name: '상품들' })
    const ids = regions.map((region) => region.getAttribute('aria-labelledby'))
    expect(new Set(ids).size).toBe(2)
    expect(regions.map((region) => region.querySelector('h3')?.id)).toEqual(ids)
  })

  it('비어 있는 품목과 글 목록은 한 줄이다', () => {
    render(
      <GameLog
        events={logged([
          { type: 'shop:list', items: [] },
          { type: 'board:listing', entries: [] },
        ])}
      />,
    )

    expect(screen.queryByRole('region')).toBeNull()
    const rows = within(gameLog()).getAllByRole('listitem')
    expect(rows.map((row) => row.querySelector('code')?.textContent)).toEqual([
      '상품들:',
      '등록된 게시물이 없습니다.',
    ])
  })

  it('전체 탭에만 보인다', () => {
    render(<GameLog events={logged([SHOP, LISTING, ARTICLE])} />)
    expect(screen.getAllByRole('region')).toHaveLength(3)

    for (const tab of ['전투', '대화']) {
      fireEvent.click(screen.getByRole('button', { name: tab }))
      expect(screen.queryAllByRole('region')).toHaveLength(0)
    }
  })
})

describe('GameLog 품목 표', () => {
  it('줄마다 이름과 값을 그리고, 줄 전체가 버튼이다', () => {
    render(<GameLog events={logged([SHOP])} gold={300} />)

    const region = table('상품들')
    expect(rowsOf(region).map(textsOf)).toEqual([
      ['단검', '300냥'],
      ['보검', '12,480냥'],
    ])
    const buttons = rowsOf(region).map((row) => within(row).getByRole('button'))
    expect(buttons.map((button) => button.textContent)).toEqual(['단검 300냥', '보검 12,480냥'])
  })

  it('종류가 있으면 이름과 값 사이에 그리고, 없으면 자리도 두지 않는다', () => {
    const event: ShopListEvent = {
      type: 'shop:list',
      items: [
        { name: '단검', price: 300, kind: 'thrust' },
        { name: '보석', price: 12480, kind: null },
      ],
    }
    render(<GameLog events={logged([event])} />)

    const rows = rowsOf(table('상품들'))
    expect(rows.map(textsOf)).toEqual([
      ['단검', '검', '300냥'],
      ['보석', '12,480냥'],
    ])
    const [dagger, gem] = rows.map((row) => within(row).getByRole('button'))
    expect(dagger).toHaveAccessibleName('단검 검 300냥')
    expect(gem).toHaveAccessibleName('보석 12,480냥')
    expect(gem?.childElementCount).toBe(2)
  })

  it('가진 돈을 알림에서 뺀 자리에 적고, 받지 않았으면 비운다', () => {
    const events = logged([SHOP])
    const { rerender } = render(<GameLog events={events} />)
    expect(table('상품들')).not.toHaveTextContent('가진 돈')

    rerender(<GameLog events={events} gold={12480} />)

    expect(within(table('상품들')).getByText('가진 돈 12,480냥')).toHaveAttribute(
      'aria-live',
      'off',
    )
  })

  it('살 수 없는 상품의 줄만 다르게 그린다', () => {
    const events = logged([SHOP])
    const classes = () =>
      rowsOf(table('상품들')).map((row) => row.firstElementChild?.getAttribute('class'))
    const { rerender } = render(<GameLog events={events} gold={20000} />)
    const [affordable] = classes()
    expect(classes()).toEqual([affordable, affordable])

    rerender(<GameLog events={events} gold={300} />)

    expect(classes()[0]).toBe(affordable)
    expect(classes()[1]).not.toBe(affordable)
  })
})

describe('GameLog 게시판 표', () => {
  it('글 목록의 줄은 이름, 보조, 올린이가 저마다 다른 요소인 버튼이다', () => {
    render(<GameLog events={logged([LISTING])} />)

    const rows = rowsOf(table('게시판'))
    expect(rows.map(textsOf)).toEqual([
      ['12  공지', '12/24 · 5줄 · 조회 3', '철수'],
      ['11  인사', '12/24 · 5줄 · 삭제됨', '영희'],
    ])
    const buttons = rows.map((row) => within(row).getByRole('button'))
    expect(buttons.map((button) => button.textContent)).toEqual(rows.map((row) => row.textContent))
    expect(buttons[1]?.className).not.toBe(buttons[0]?.className)
  })

  it('글의 제목, 올린이, 본문은 저마다 다른 요소에 글자로 들어간다', () => {
    const event: BoardArticleEvent = {
      ...ARTICLE,
      author: '<b>철수</b>',
      title: '<i>공지</i>',
      lines: ['<button>게시판</button>', '  둘째 줄'],
    }
    render(<GameLog events={logged([event])} />)

    const region = table(/공지/)
    const title = within(region).getByRole('heading')
    const note = within(region).getByText(/^<b>철수<\/b> · /)
    const body = within(region).getByText(/둘째 줄/)
    expect(title.textContent).toBe('12  <i>공지</i>')
    expect(body.textContent).toBe('<button>게시판</button>\n  둘째 줄')
    for (const element of [title, note, body]) expect(element.childElementCount).toBe(0)
    expect(new Set([title, note, body]).size).toBe(3)
    expect(within(region).getAllByRole('button')).toHaveLength(1)
  })

  it('글 목록의 올린이와 제목도 글자로만 그린다', () => {
    const entries = [entry(12, { author: '<b>철수</b>', title: '<i>공지</i>' })]
    render(<GameLog events={logged([{ type: 'board:listing', entries }])} />)

    const region = table('게시판')
    expect(textsOf(rowsOf(region)[0])).toEqual([
      '12  <i>공지</i>',
      '12/24 · 5줄 · 조회 3',
      '<b>철수</b>',
    ])
    expect(region.querySelector('b, i')).toBeNull()
  })
})

describe('GameLog 표의 버튼', () => {
  const buttonsOf = (region: HTMLElement | undefined) =>
    region === undefined ? [] : within(region).getAllByRole('button')

  it('종류마다 가장 최근 표의 버튼만 Tab으로 가고, 앞선 표의 버튼도 누를 수 있다', () => {
    const onRun = vi.fn<(text: string) => void>()
    render(<GameLog events={logged([LISTING, ARTICLE, LISTING, NOTICE])} onRun={onRun} />)

    const [older, article, newer] = screen.getAllByRole('region')
    expect(buttonsOf(older).map((button) => button.tabIndex)).toEqual([-1, -1, -1])
    expect(buttonsOf(article).map((button) => button.tabIndex)).toEqual([0])
    expect(buttonsOf(newer).map((button) => button.tabIndex)).toEqual([0, 0, 0])

    for (const button of buttonsOf(older)) fireEvent.click(button, { detail: 1 })
    expect(onRun.mock.calls).toEqual([['12 읽어'], ['11 읽어'], ['써']])
  })

  it('못 쓰는 동안에는 모든 버튼이 disabled다', () => {
    const onRun = vi.fn<(text: string) => void>()
    render(<GameLog events={logged([LISTING, ARTICLE])} onRun={onRun} disabled />)

    const buttons = screen.getAllByRole('region').flatMap(buttonsOf)
    expect(buttons).toHaveLength(4)
    for (const button of buttons) {
      expect(button).toBeDisabled()
      fireEvent.click(button)
    }
    expect(onRun).not.toHaveBeenCalled()
  })

  it('이어진 두 번째 누름은 알리지 않고, 키보드로 누른 것은 알린다', () => {
    const onRun = vi.fn<(text: string) => void>()
    render(<GameLog events={logged([LISTING])} onRun={onRun} />)
    const write = screen.getByRole('button', { name: '써' })

    fireEvent.click(write, { detail: 1 })
    fireEvent.click(write, { detail: 2 })
    expect(onRun).toHaveBeenCalledTimes(1)

    fireEvent.click(write, { detail: 0 })
    expect(onRun).toHaveBeenCalledTimes(2)
  })

  it('Enter를 누르고 있어 이어지는 누름은 막는다', () => {
    render(<GameLog events={logged([LISTING])} />)
    const write = screen.getByRole('button', { name: '써' })
    // 막지 않은 keydown은 브라우저가 click으로 바꾼다.
    expect(fireEvent.keyDown(write, { key: 'Enter' })).toBe(true)
    expect(fireEvent.keyDown(write, { key: 'Enter', repeat: true })).toBe(false)
  })
})

// jsdom은 레이아웃이 없어 항목 하나를 100px로 친다(GameLog.scroll.test.tsx의 installScrollModel과 같은 방식).
function installScrollModel(el: HTMLElement, from: number): void {
  let scrollTop = from
  const height = () => el.querySelectorAll('[data-event-type], [data-command]').length * 100
  Object.defineProperty(el, 'scrollHeight', { configurable: true, get: height })
  Object.defineProperty(el, 'clientHeight', { configurable: true, get: () => 50 })
  Object.defineProperty(el, 'scrollTop', {
    configurable: true,
    get: () => scrollTop,
    set: (value: number) => {
      scrollTop = value
    },
  })
}

describe('GameLog 표와 스크롤', () => {
  const before = [NOTICE, NOTICE]

  // 거리 = 200 - scrollTop - 50
  it.each([
    ['바닥 근처면 바닥으로 내려간다', 110, 300],
    ['위를 보고 있으면 그대로다', 109, 109],
  ])('표가 붙을 때 %s', (_name, from, expected) => {
    for (const event of [SHOP, LISTING, ARTICLE]) {
      const { rerender, unmount } = render(<GameLog events={logged(before)} />)
      installScrollModel(gameLog(), from)

      rerender(<GameLog events={logged([...before, event])} />)

      expect(gameLog().scrollTop, event.type).toBe(expected)
      unmount()
    }
  })

  it('위를 보던 중에 누르면 바닥으로 내린 뒤 알리고, 이어 붙는 줄을 따라간다', () => {
    const events = logged([NOTICE, LISTING, NOTICE])
    const onRun = vi.fn(() => gameLog().scrollTop)
    const { rerender } = render(<GameLog events={events} onRun={onRun} />)
    installScrollModel(gameLog(), 0)

    fireEvent.click(screen.getByRole('button', { name: /12\s+공지/ }))

    expect(onRun).toHaveReturnedWith(300)
    const commands = [{ seq: 3, text: '12 읽어' }]
    rerender(<GameLog events={events} commands={commands} onRun={onRun} />)
    expect(gameLog().scrollTop).toBe(400)
    rerender(
      <GameLog
        events={[...events, { seq: 4, event: ARTICLE }]}
        commands={commands}
        onRun={onRun}
      />,
    )
    expect(gameLog().scrollTop).toBe(500)
  })

  it('이어진 두 번째 누름에는 내리지 않는다', () => {
    render(<GameLog events={logged([LISTING, NOTICE])} />)
    installScrollModel(gameLog(), 0)

    fireEvent.click(screen.getByRole('button', { name: '써' }), { detail: 2 })

    expect(gameLog().scrollTop).toBe(0)
  })
})

describe('GameLog 표 다시 그리기', () => {
  const draws = () => ({
    shop: vi.mocked(shopTable).mock.calls.length,
    listing: vi.mocked(boardListingTable).mock.calls.length,
    article: vi.mocked(boardArticleTable).mock.calls.length,
  })

  it('새 이벤트나 명령이 붙거나 콜백이 새로 와도 이미 그린 표를 다시 그리지 않는다', () => {
    const events = logged([SHOP, LISTING, ARTICLE])
    const { rerender } = render(<GameLog events={events} gold={10} onRun={() => undefined} />)
    expect(draws()).toEqual({ shop: 1, listing: 1, article: 1 })

    const more = [...events, { seq: 3, event: NOTICE }]
    rerender(<GameLog events={more} gold={10} onRun={() => undefined} />)
    const commands = [{ seq: 4, text: '봐' }]
    rerender(<GameLog events={more} commands={commands} gold={10} onRun={() => undefined} />)

    expect(within(gameLog()).getByText('봐')).toBeInTheDocument()
    expect(draws()).toEqual({ shop: 1, listing: 1, article: 1 })
  })

  it('가진 돈이 바뀌면 품목 표만 다시 그린다', () => {
    const events = logged([SHOP, LISTING, ARTICLE])
    const { rerender } = render(<GameLog events={events} gold={10} />)

    rerender(<GameLog events={events} gold={20} />)

    expect(table('상품들')).toHaveTextContent('가진 돈 20냥')
    expect(draws()).toEqual({ shop: 2, listing: 1, article: 1 })
  })

  it('콜백이 새로 오면 누를 때는 새 콜백을 부른다', () => {
    const [first, second] = [vi.fn(), vi.fn()]
    const events = logged([LISTING])
    const { rerender } = render(<GameLog events={events} onRun={first} />)
    rerender(<GameLog events={events} onRun={second} />)

    fireEvent.click(screen.getByRole('button', { name: '써' }))

    expect(first).not.toHaveBeenCalled()
    expect(second).toHaveBeenCalledWith('써')
  })
})
