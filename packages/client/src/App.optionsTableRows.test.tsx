import { act, fireEvent, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import * as logTable from './components/logTable'
import { emit } from './test/appHarness.testutil'
import {
  commandTexts,
  disconnect,
  gameLog,
  input,
  NAMES,
  OPTIONS,
  renderWith,
  row,
  rowsOf,
  SHOP,
  suggestionLabels,
  tables,
  TOGGLES,
  valueCell,
} from './test/optionsTable.testutil'
import { makeRoom, roomEvent } from './test/roomFixtures.testutil'
import { stubViewport } from './test/viewport.testutil'

// 설정 표의 도망수치 줄, 방과 Tab, 못 쓰는 때, 다시 그리기(web-client-options-table 스펙 §3.3). 켜고 끄기와 지금 값은
// App.optionsTable.test.tsx가 본다.

// 표의 내용은 그릴 때마다 한 번 만든다. 부른 횟수로 다시 그렸는지 본다.
vi.mock('./components/logTable', { spy: true })

const entry = (number: number, title: string) => ({
  number,
  author: '철수',
  postedAt: 0,
  lineCount: 1,
  readnum: 0,
  title,
})
const LISTING = { type: 'board:listing', entries: [entry(12, '공지'), entry(11, '인사')] }
const ARTICLE = { type: 'board:article', ...entry(12, '공지'), lines: ['안녕'] }

beforeEach(() => {
  stubViewport(1440)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('App 도망수치 줄', () => {
  it('보내지 않고 이름을 채우며, 추천에서 값을 고른다', async () => {
    const { user, frames } = renderWith(OPTIONS)
    await user.type(input(), '쓰던 글')

    await user.click(row('도망수치'))

    expect(input()).toHaveValue('도망수치 ')
    expect(input()).toHaveFocus()
    expect(input().selectionStart).toBe('도망수치 '.length)
    expect(suggestionLabels()).toEqual(['도망', '주문', '50 설정', '100 설정', '150 설정', '해제'])
    expect(frames()).toEqual([])
    expect(commandTexts()).toEqual([])

    // 이름 버튼으로 채운 것처럼, 채운 그대로는 보내지 않는다.
    await user.keyboard('{Enter}')
    expect(frames()).toEqual([])
    expect(input()).toHaveValue('도망수치 ')

    await user.click(screen.getByRole('button', { name: '100 설정' }))
    expect(frames()).toEqual([{ type: 'character:setOption', option: 'wimpy', value: 100 }])
    expect(commandTexts()).toEqual(['도망수치 100 설정'])
  })

  it('고치거나 지운 뒤에 다시 누르면 다시 채운다', async () => {
    const { user, frames } = renderWith(OPTIONS)
    await user.click(row('도망수치'))

    await user.keyboard('30')
    expect(input()).toHaveValue('도망수치 30')
    await user.click(row('도망수치'))
    expect(input()).toHaveValue('도망수치 ')

    await user.keyboard('{Escape}')
    expect(input()).toHaveValue('')
    await user.click(row('도망수치'))
    expect(input()).toHaveValue('도망수치 ')
    expect(input()).toHaveFocus()
    expect(frames()).toEqual([])
  })

  it('앞서 고른 상품을 풀고, 뒤에 상품을 고르면 그 부름말로 바꾼다', async () => {
    const { user } = renderWith(SHOP, OPTIONS)
    const dagger = () => within(gameLog()).getByRole('button', { name: /^단검 / })
    await user.click(dagger())
    expect(dagger()).toHaveAttribute('aria-pressed', 'true')

    await user.click(row('도망수치'))
    expect(input()).toHaveValue('도망수치 ')
    expect(dagger()).toHaveAttribute('aria-pressed', 'false')
    expect(suggestionLabels()).toContain('50 설정')
    expect(suggestionLabels()).not.toContain('사')

    await user.click(dagger())
    expect(input()).toHaveValue('단검 ')
    expect(suggestionLabels()).toEqual(['도망', '주문', '사'])
  })

  it('로그를 바닥으로 내리지 않는다', () => {
    renderWith(OPTIONS)
    const log = gameLog()
    Object.defineProperty(log, 'scrollHeight', { configurable: true, value: 300 })
    log.scrollTop = 20

    fireEvent.click(row('도망수치'))

    expect(input()).toHaveValue('도망수치 ')
    expect(log.scrollTop).toBe(20)
  })
})

describe('App 설정 표와 방', () => {
  it('다른 방으로 옮겨도 듣고, 다른 종류의 표는 듣지 않는다', async () => {
    const { user, socket, frames } = renderWith(SHOP, OPTIONS)
    emit(socket, roomEvent(makeRoom({ roomId: 2 })))

    for (const each of rowsOf(0)) expect(each).not.toHaveAttribute('aria-disabled')
    expect(within(gameLog()).getByRole('button', { name: /^단검 / })).toHaveAttribute(
      'aria-disabled',
      'true',
    )

    await user.click(row('도망수치'))
    expect(input()).toHaveValue('도망수치 ')
    await user.click(row('이야기듣기'))
    expect(frames()).toEqual([{ type: 'character:setOption', option: 'tells' }])
  })

  it('Tab은 방과 상관없이 가장 최근 설정 표에만 가고, 앞선 표도 누를 수 있다', async () => {
    const { user, socket, frames } = renderWith(OPTIONS)
    const tabStops = () => tables().map((_, index) => rowsOf(index).map(({ tabIndex }) => tabIndex))
    const all = (value: number) => NAMES.map(() => value)
    emit(socket, roomEvent(makeRoom({ roomId: 2 })))
    expect(tabStops()).toEqual([all(0)])

    emit(socket, OPTIONS)
    expect(tabStops()).toEqual([all(-1), all(0)])
    emit(socket, roomEvent(makeRoom({ roomId: 1 })))
    expect(tabStops()).toEqual([all(-1), all(0)])

    act(() => gameLog().focus())
    await user.tab()
    expect(row('이야기듣기')).toHaveFocus()

    await user.click(row('이야기듣기', 0))
    expect(frames()).toHaveLength(1)

    // 듣지 않는 표에는 가지 않는다.
    emit(socket, { type: 'session:entered', characterId: 'c2' })
    expect(tabStops()).toEqual([all(-1), all(-1)])
  })
})

describe('App 설정 표를 못 쓰는 때', () => {
  it('미연결이면 보내는 줄만 못 쓰고 도망수치는 채운다', async () => {
    const { user, socket, frames } = renderWith(OPTIONS)
    disconnect(socket)

    for (const name of TOGGLES) {
      expect(row(name)).toBeDisabled()
      fireEvent.click(row(name))
    }
    expect(row('도망수치')).toBeEnabled()
    await user.click(row('도망수치'))

    expect(input()).toHaveValue('도망수치 ')
    expect(frames()).toEqual([])
    expect(commandTexts()).toEqual([])
  })

  it('글을 쓰는 동안에는 모두 못 쓰고, 다 쓰면 다시 쓴다', async () => {
    const { user, socket, frames } = renderWith(OPTIONS)

    emit(socket, { type: 'board:composing' })
    for (const each of rowsOf(0)) {
      expect(each).toBeDisabled()
      fireEvent.click(each)
    }
    expect(frames()).toEqual([])

    await user.click(screen.getByRole('button', { name: '그만두기' }))
    expect(input()).toHaveValue('')
    for (const each of rowsOf(0)) expect(each).toBeEnabled()
  })
})

describe('App 설정 표 다시 그리기', () => {
  const drawsOf = (...fns: readonly ((...args: never[]) => unknown)[]) =>
    fns.map((it) => vi.mocked(it).mock.calls.length)

  it('설정이 바뀌면 설정 표만 다시 그린다', () => {
    const { socket } = renderWith(SHOP, LISTING, ARTICLE, OPTIONS)
    const { shopTable, boardListingTable, boardArticleTable, optionsTable } = logTable
    const others = () => drawsOf(shopTable, boardListingTable, boardArticleTable)
    const before = others()
    expect(Math.min(...before)).toBeGreaterThan(0)
    const [drawn = 0] = drawsOf(optionsTable)

    emit(socket, { ...OPTIONS, tells: false })

    expect(valueCell('이야기듣기')).toHaveTextContent('미설정')
    expect(others()).toEqual(before)
    expect(drawsOf(optionsTable)).toEqual([drawn + 1])
  })

  it('입력줄에 글자를 치거나 다른 줄이 붙어도 설정 표를 다시 그리지 않는다', async () => {
    const { user, socket } = renderWith(OPTIONS)
    const before = drawsOf(logTable.optionsTable)
    expect(before[0]).toBeGreaterThan(0)

    await user.type(input(), '단검')
    emit(socket, { type: 'debug:echo:result', text: '퐁' })
    emit(socket, roomEvent(makeRoom({ roomId: 2 })))

    expect(drawsOf(logTable.optionsTable)).toEqual(before)
  })
})
