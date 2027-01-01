import { screen, within } from '@testing-library/react'
import type { ServerEvent } from 'shared/protocol'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { emit } from './test/appHarness.testutil'
import { disconnect, renderWith } from './test/optionsTable.testutil'
import { PHONE, tap } from './test/phoneKeyboard.testutil'
import { FLAME, spellsEvent } from './test/spellFixtures.testutil'
import { stubViewport } from './test/viewport.testutil'

// 싸우는 동안의 표시(engaged-state-display 스펙 §3.1, §3.2, §3.4) — 받은 싸움 상태가 화면까지 이어지는지 본다. 어느 행에
// 적는지는 RoomPanel.test.tsx가, 자리와 색은 e2e/engagedState.spec.ts가 본다.

const fighting = (...opponentIds: readonly string[]): ServerEvent => ({
  type: 'combat:state',
  fighting: true,
  opponentIds: [...opponentIds],
})
const FIGHT = fighting('m1')
const PEACE: ServerEvent = { type: 'combat:state', fighting: false, opponentIds: [] }

const CALM_ROW = '들쥐 Lv.2 공격'
const ENGAGED_ROW = '들쥐 Lv.2 교전 중 공격'

/** 방 패널의 몬스터 행의 글. */
const monsterRows = () =>
  within(screen.getByRole('list', { name: '몬스터' }))
    .getAllByRole('listitem')
    .map((row) => row.textContent)

describe('App 방 패널의 교전 중', () => {
  it('싸움이 시작되면 나타나고 끝나면 사라진다', () => {
    const { socket } = renderWith()

    emit(socket, FIGHT)
    expect(monsterRows()).toEqual([ENGAGED_ROW])

    emit(socket, PEACE)
    expect(monsterRows()).toEqual([CALM_ROW])
  })

  it('연결이 끊기면 사라지고 몬스터의 행은 남는다', () => {
    const { socket } = renderWith(FIGHT)
    expect(monsterRows()).toEqual([ENGAGED_ROW])

    disconnect(socket)

    expect(monsterRows()).toEqual([CALM_ROW])
  })

  it.each<[string, readonly ServerEvent[]]>([
    ['싸움 상태를 모르면', []],
    ['싸우지 않으면', [PEACE]],
    ['보이지 않는 상대하고만 싸우면', [fighting()]],
  ])('%s 없다', (_name, events) => {
    renderWith(...events)

    expect(monsterRows()).toEqual([CALM_ROW])
  })
})

describe('App 입력 영역의 교전 중', () => {
  const MAIL: ServerEvent = { type: 'mail:composing', recipient: '나래' }
  const LIVE = '[aria-live], [role="status"], [role="alert"], [role="log"]'

  const inputArea = () => {
    const area = screen.getByRole('main').lastElementChild
    if (!(area instanceof HTMLElement)) throw new Error('입력 영역이 없다')
    return area
  }
  const marks = () => within(inputArea()).queryAllByText('교전 중')
  /** 화면에는 보이지 않는 글이 맨 앞에 하나 있다. */
  const expectMarked = () => {
    const mark = within(inputArea()).getByText('교전 중')
    expect(inputArea().firstElementChild).toBe(mark)
    expect(mark).toHaveClass('visually-hidden')
  }

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('싸움이 시작되면 나타나고 끝나면 사라진다', () => {
    const { socket } = renderWith()

    emit(socket, FIGHT)
    expectMarked()

    emit(socket, PEACE)
    expect(marks()).toEqual([])
  })

  it('연결이 끊기면 사라진다', () => {
    const { socket } = renderWith(FIGHT)
    expectMarked()

    disconnect(socket)

    expect(marks()).toEqual([])
  })

  it('보이지 않는 상대하고만 싸워도 있다', () => {
    renderWith(fighting())

    expectMarked()
  })

  it('글쓰기 칸이 열려도 있다', () => {
    renderWith(FIGHT, MAIL)
    expect(screen.getByRole('textbox', { name: '내용' })).toBeInTheDocument()

    expectMarked()
  })

  it('주문 서랍이 열려도 서랍보다 앞에 있다', () => {
    renderWith(FIGHT, spellsEvent(FLAME))
    tap('주문')
    expect(screen.getByRole('group', { name: '주문 고르기' })).toBeInTheDocument()

    expectMarked()
  })

  it('터치 배치에서 입력줄을 열기 전에도 연 뒤에도 있다', () => {
    stubViewport(PHONE, { coarse: true })
    renderWith(FIGHT)
    expectMarked()

    tap('입력')

    expect(screen.getByRole('textbox', { name: '명령' })).toBeInTheDocument()
    expectMarked()
  })

  it('라이브 영역으로 알리지 않는다', () => {
    renderWith(FIGHT)

    expect(within(inputArea()).getByText('교전 중').closest(LIVE)).toBeNull()
  })

  it.each<[string, readonly ServerEvent[]]>([
    ['싸움 상태를 모르면', []],
    ['싸우지 않으면', [PEACE]],
  ])('%s 없다', (_name, events) => {
    renderWith(...events)

    expect(marks()).toEqual([])
  })
})
