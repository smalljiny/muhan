import { fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { LoggedEvent } from '../transport/wsClient'
import { GameLog, type GameLogProps } from './GameLog'
import {
  boardListingTable,
  shopTable,
  type BoardListingEvent,
  type ShopListEvent,
} from './logTable'

// 품목 표의 줄(web-client-log-tables 스펙 §3.3·§3.4) — 고른 줄의 표시, 언제 못 쓰는지, Tab, 다시 그리기. 고른 뒤의
// 입력줄과 추천은 App.shopTable.test.tsx가 본다.

// 표의 내용은 그릴 때마다 한 번 만든다. 부른 횟수로 다시 그렸는지 본다.
vi.mock('./logTable', { spy: true })

const SHOP: ShopListEvent = {
  type: 'shop:list',
  items: [
    { name: '단검', price: 30, kind: null },
    { name: '30 백금 조각들', price: 10, kind: null },
    { name: '긴 창', price: 80, kind: null },
  ],
}
const LISTING: BoardListingEvent = {
  type: 'board:listing',
  entries: [{ number: 12, author: '철수', postedAt: 0, lineCount: 5, readnum: 3, title: '공지' }],
}
const EVENTS: readonly LoggedEvent[] = [
  { seq: 0, event: SHOP },
  { seq: 1, event: LISTING },
  { seq: 2, event: SHOP },
]
const PICKED = { seq: 0, index: 2, callWord: '긴', buyText: '긴 사' }

afterEach(() => {
  vi.clearAllMocks()
})

function renderLog(props: Partial<GameLogProps> = {}) {
  const onPick = vi.fn<NonNullable<GameLogProps['onPick']>>()
  const ui = (more: Partial<GameLogProps>) => (
    <GameLog events={EVENTS} onPick={onPick} {...props} {...more} />
  )
  const { rerender } = render(ui({}))
  return { onPick, update: (more: Partial<GameLogProps>) => rerender(ui(more)) }
}

/** 품목 표마다 줄의 버튼. */
const rows = () =>
  screen
    .getAllByRole('region', { name: '상품들' })
    .map((region) => within(region).getAllByRole<HTMLButtonElement>('button'))
const pressed = () => rows().map((it) => it.map((row) => row.getAttribute('aria-pressed')))

describe('GameLog 품목 표의 줄', () => {
  it('누르면 어느 표의 몇째 상품인지와 부름말, 살 글을 알리고, 누를 때마다 새로 알린다', () => {
    const { onPick } = renderLog()
    const row = rows()[0]?.[2]
    if (row === undefined) throw new Error('줄이 없다')

    fireEvent.click(row, { detail: 1 })
    fireEvent.click(row, { detail: 2 })

    expect(onPick.mock.calls).toEqual([[PICKED], [PICKED]])
    expect(onPick.mock.calls[1]?.[0]).not.toBe(onPick.mock.calls[0]?.[0])
  })

  it('고른 표의 고른 줄만 눌린 것으로 알리고, 부를 수 없는 줄은 눌림이 없다', () => {
    const { update } = renderLog()
    expect(pressed()).toEqual([
      ['false', null, 'false'],
      ['false', null, 'false'],
    ])

    update({ picked: PICKED })
    expect(pressed()).toEqual([
      ['false', null, 'true'],
      ['false', null, 'false'],
    ])

    update({ picked: null })
    expect(pressed()[0]).toEqual(['false', null, 'false'])
  })

  it('부를 수 없는 이름의 줄은 누르지 못한다', () => {
    const { onPick } = renderLog()

    for (const table of rows()) {
      expect(table.map((row) => row.disabled)).toEqual([false, true, false])
      for (const row of table.filter(({ disabled }) => disabled)) fireEvent.click(row)
    }

    expect(onPick).not.toHaveBeenCalled()
  })

  it('쓰는 중에는 모두 못 쓰고, 미연결이면 줄만 쓸 수 있다', () => {
    const { update } = renderLog({ disabled: true })
    const write = () => screen.getByRole('button', { name: '써' })
    expect(rows()[1]?.map((row) => row.disabled)).toEqual([false, true, false])
    expect(write()).toBeDisabled()

    update({ disabled: false, composing: true })
    expect(rows().flatMap((it) => it.map((row) => row.disabled))).not.toContain(false)
    expect(write()).toBeDisabled()
  })

  it('가장 최근 표의 줄만 Tab으로 가고, 앞선 표의 줄도 누를 수 있다', () => {
    const { onPick } = renderLog()
    const [older, newer] = rows()
    expect(older?.map((row) => row.tabIndex)).toEqual([-1, -1, -1])
    expect(newer?.map((row) => row.tabIndex)).toEqual([0, 0, 0])

    if (older?.[0] !== undefined) fireEvent.click(older[0])
    expect(onPick).toHaveBeenCalledWith({ seq: 0, index: 0, callWord: '단검', buyText: '단검 사' })
  })

  it('값이 가진 돈보다 큰 상품은 흐리되 누를 수 있다', () => {
    const { onPick, update } = renderLog({ gold: 80 })
    const spear = () => {
      const row = rows()[1]?.[2]
      if (row === undefined) throw new Error('줄이 없다')
      return row
    }
    const plain = spear().className

    update({ gold: 79 })
    expect(spear().className).not.toBe(plain)
    fireEvent.click(spear())
    expect(onPick).toHaveBeenCalledTimes(1)
  })

  it('누를 때 로그를 바닥으로 내리지 않는다', () => {
    renderLog()
    const log = screen.getByRole('log', { name: '기록' })
    Object.defineProperty(log, 'scrollHeight', { configurable: true, value: 300 })
    log.scrollTop = 20

    const row = rows()[0]?.[0]
    if (row !== undefined) fireEvent.click(row)

    expect(log.scrollTop).toBe(20)
  })

  it('고르거나 풀면 그 표만 다시 그린다', () => {
    const { update } = renderLog()
    const draws = () => [
      vi.mocked(shopTable).mock.calls.length,
      vi.mocked(boardListingTable).mock.calls.length,
    ]
    expect(draws()).toEqual([2, 1])

    update({ picked: PICKED })
    expect(draws()).toEqual([3, 1])
    update({ picked: null })
    expect(draws()).toEqual([4, 1])
  })
})
