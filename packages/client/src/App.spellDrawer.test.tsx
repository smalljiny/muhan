import { act, fireEvent, screen, within } from '@testing-library/react'
import type { ServerEvent } from 'shared/protocol'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { emit } from './test/appHarness.testutil'
import { menuButton, menuItem, pickMenu } from './test/gameMenu.testutil'
import { disconnect, input, renderWith, SHOP, suggestionLabels } from './test/optionsTable.testutil'
import { makeRoom, roomEvent } from './test/roomFixtures.testutil'
import { BOLT, HEAL, makeSpell, spellsEvent } from './test/spellFixtures.testutil'
import { makeStats, statsEvent } from './test/statsFixtures.testutil'
import { stubViewport } from './test/viewport.testutil'

// 주문 서랍(web-client-spell-drawer 스펙 §3.3) — 여닫기, 고르기와 입력줄, 도력, 초점을 이어서 본다. 묶음과 글은
// SpellDrawer.test.tsx가, 높이와 스크롤은 e2e의 spellDrawer.spec.ts가 본다.

const PHONE = 390
const DESKTOP = 1440

const ROOM = makeRoom({
  creatures: [{ instanceId: 'm1', name: '해적', level: 3, unkillable: false }],
  occupants: [{ characterId: 'c1', name: '용사' }],
  items: [],
})
const GALE = makeSpell({ name: '삭풍진', group: 'attack', manaCost: 9, targets: ['creature'] })

const MAIL: ServerEvent = { type: 'mail:composing', recipient: '나래' }
const LEAVE: ServerEvent = { type: 'family:composing', step: 'leave' }

beforeEach(() => {
  stubViewport(DESKTOP)
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const mana = (mpCurrent: number) => statsEvent(makeStats({ mpCurrent }))
const renderKnown = () => renderWith(roomEvent(ROOM), mana(5), spellsEvent(BOLT, HEAL, GALE))

const bar = () => screen.getByRole('group', { name: '이어 쓸 말' })
const target = (name: string) => within(bar()).getByRole('button', { name })
const toggle = () => within(bar()).getByRole('button', { name: '주문' })
const drawer = () => screen.queryByRole('group', { name: '주문 고르기' })
const spell = (name: string) =>
  within(screen.getByRole('group', { name: '주문 고르기' })).getByRole('button', {
    name: new RegExp(`^${name} \\d+$`),
  })
const pressed = () =>
  within(screen.getByRole('group', { name: '주문 고르기' }))
    .queryAllByRole('button', { pressed: true })
    .map((it) => it.textContent)
const write = (text: string) => fireEvent.change(input(), { target: { value: text } })

async function renderOpen() {
  const rendered = renderKnown()
  await rendered.user.click(toggle())
  return rendered
}

/** 좁은 화면에서는 메뉴에서 연다. */
function renderOpenNarrow() {
  const viewport = stubViewport(PHONE)
  const rendered = renderKnown()
  pickMenu('주문')
  return { ...rendered, viewport }
}
const closeButton = () =>
  within(screen.getByRole('group', { name: '주문 고르기' })).getByRole('button', { name: '닫기' })

describe('App 주문 버튼', () => {
  it('글이 있어도 없어도 도망 바로 뒤에 있고 서랍을 여닫는다', async () => {
    const { user, frames } = renderKnown()
    expect(suggestionLabels().slice(0, 3)).toEqual(['도망', '주문', '봐'])
    expect(toggle()).toHaveAttribute('aria-expanded', 'false')
    expect(drawer()).not.toBeInTheDocument()

    await user.click(toggle())
    expect(toggle()).toHaveAttribute('aria-expanded', 'true')
    expect(drawer()!.compareDocumentPosition(bar())).toBe(Node.DOCUMENT_POSITION_FOLLOWING)

    write('다들 안녕')
    expect(suggestionLabels()).toEqual(['도망', '주문', '말', '잡담'])
    await user.click(toggle())
    expect(toggle()).toHaveAttribute('aria-expanded', 'false')
    expect(drawer()).not.toBeInTheDocument()
    expect(input()).toHaveValue('다들 안녕')
    expect(frames()).toEqual([])
  })

  it('목록을 모르면 못 쓰는 버튼이고, 빈 목록이라도 받으면 열 수 있다', async () => {
    const { user, socket } = renderWith()
    expect(toggle()).toBeDisabled()
    expect(toggle()).toHaveAttribute('aria-expanded', 'false')

    emit(socket, spellsEvent())
    await user.click(toggle())

    expect(drawer()).toHaveTextContent('배운 주문이 없습니다')
  })

  it.each<[string, ServerEvent, () => void]>([
    ['글쓰기 칸', MAIL, () => fireEvent.click(screen.getByRole('button', { name: '그만두기' }))],
    [
      '한 줄로 받는 대화',
      LEAVE,
      () => {
        write('아니오')
        fireEvent.submit(input())
      },
    ],
  ])('%s: 열린 동안 도망만 남고, 끝나면 앞의 상태로 돌아온다', async (_name, event, finish) => {
    const { user, socket } = renderKnown()

    for (const expanded of ['false', 'true']) {
      expect(toggle()).toHaveAttribute('aria-expanded', expanded)
      emit(socket, event)
      expect(suggestionLabels()).toEqual(['도망'])
      expect(drawer()).not.toBeInTheDocument()

      finish()
      expect(toggle()).toHaveAttribute('aria-expanded', expanded)
      expect(drawer() !== null).toBe(expanded === 'true')
      if (expanded === 'false') await user.click(toggle())
    }
  })
})

describe('App 서랍에서 고르기', () => {
  it('누르면 이름을 채워 대상을 보이고, 다시 누르면 비운다', async () => {
    const { user, frames } = await renderOpen()

    await user.click(spell('삭풍'))
    expect(input()).toHaveValue('삭풍 ')
    expect(pressed()).toEqual(['삭풍 3'])
    expect(spell('삭풍')).toHaveAttribute('aria-pressed', 'true')
    expect(suggestionLabels()).toEqual(['도망', '주문', '해적에게 주문'])

    await user.click(spell('삭풍'))
    expect(input()).toHaveValue('')
    expect(pressed()).toEqual([])
    expect(spell('삭풍')).toHaveAttribute('aria-pressed', 'false')
    expect(frames()).toEqual([])
  })

  it('이름을 쳐도 고른 것이고, 누르면 비운다', async () => {
    const { user } = await renderOpen()

    write('삭풍')
    expect(pressed()).toEqual(['삭풍 3'])
    write('삭풍 해')
    expect(pressed()).toEqual(['삭풍 3'])

    await user.click(spell('삭풍'))
    expect(input()).toHaveValue('')
  })

  it('고른 채로 대상에게 거듭 걸어도 입력줄과 서랍이 그대로다', async () => {
    const { user, frames } = await renderOpen()
    await user.click(spell('삭풍'))

    await user.click(target('해적에게 주문'))
    await user.click(target('해적에게 주문'))

    const frame = { type: 'progress:cast', spell: '삭풍', instanceId: 'm1' }
    expect(frames()).toEqual([frame, frame])
    expect(input()).toHaveValue('삭풍 ')
    expect(input()).toHaveFocus()
    expect(pressed()).toEqual(['삭풍 3'])
  })

  it.each([
    ['같은', '해적에게 주문', 'm1'],
    ['다른', '늑대에게 주문', 'm2'],
  ])(
    '주문을 건 직후 다른 주문을 골라 %s 대상을 눌러도 나간다',
    async (_name, label, instanceId) => {
      // 시계를 멈춰 모두 700ms 안에 누른다. 휴대폰의 탭은 탭마다 detail이 1이다.
      vi.useFakeTimers({ toFake: ['Date'] })
      const tap = (name: string) => fireEvent.click(target(name), { detail: 1 })
      const { user, socket, frames } = await renderOpen()
      emit(socket, mana(50))
      const wolf = { instanceId: 'm2', name: '늑대', level: 3, unkillable: false }
      emit(socket, roomEvent({ ...ROOM, creatures: [...ROOM.creatures, wolf] }))
      await user.click(spell('삭풍'))
      tap('해적에게 주문')

      await user.click(spell('삭풍진'))
      tap(label)

      expect(frames()).toEqual([
        { type: 'progress:cast', spell: '삭풍', instanceId: 'm1' },
        { type: 'progress:cast', spell: '삭풍진', instanceId },
      ])
    },
  )

  it('상품을 고른 채 주문을 고르면 상품이 풀리고 주문의 대상이 보인다', async () => {
    const { user, socket } = await renderOpen()
    emit(socket, SHOP)
    const product = screen.getByRole('button', { name: '단검 30냥' })
    await user.click(product)
    expect(product).toHaveAttribute('aria-pressed', 'true')
    expect(suggestionLabels()).toEqual(['도망', '주문', '사'])

    await user.click(spell('삭풍'))

    expect(product).toHaveAttribute('aria-pressed', 'false')
    expect(input()).toHaveValue('삭풍 ')
    expect(suggestionLabels()).toEqual(['도망', '주문', '해적에게 주문'])
  })

  it('끊긴 동안 대상은 못 쓰고 주문은 고를 수 있다', async () => {
    const { user, socket } = await renderOpen()
    disconnect(socket)

    await user.click(spell('삭풍'))
    expect(input()).toHaveValue('삭풍 ')
    expect(target('해적에게 주문')).toBeDisabled()

    await user.click(toggle())
    expect(drawer()).not.toBeInTheDocument()
  })
})

describe('App 서랍의 도력', () => {
  it('도력이 바뀌면 따라 바뀌고, 고른 주문은 모자라도 비울 수 있다', async () => {
    const { user, socket } = await renderOpen()
    expect(spell('삭풍진')).toBeDisabled()
    await user.click(spell('삭풍'))

    emit(socket, mana(2))
    expect(spell('회복')).toBeEnabled()
    expect(spell('삭풍')).toBeEnabled()
    await user.click(spell('삭풍'))
    expect(input()).toHaveValue('')
    expect(spell('삭풍')).toBeDisabled()

    emit(socket, mana(9))
    expect(spell('삭풍')).toBeEnabled()
    expect(spell('삭풍진')).toBeEnabled()
  })

  it('스탯을 받지 않았으면 막지 않는다', async () => {
    const { user } = renderWith(spellsEvent(GALE))

    await user.click(toggle())

    expect(spell('삭풍진')).toBeEnabled()
  })
})

describe('App 서랍에서 고른 뒤의 초점', () => {
  it('넓은 화면에서는 눌러도 입력줄에 두고 커서는 끝이다', async () => {
    const { user } = await renderOpen()

    await user.click(spell('삭풍'))

    expect(input()).toHaveFocus()
    expect(input().selectionStart).toBe('삭풍 '.length)
    await user.click(spell('삭풍'))
    expect(input()).toHaveFocus()
  })

  it('좁은 화면에서 손가락으로 누르면 입력줄에 두지 않는다', async () => {
    const { user } = renderOpenNarrow()
    act(() => input().focus())

    await user.click(spell('삭풍'))
    expect(input()).toHaveValue('삭풍 ')
    expect(input()).not.toHaveFocus()

    await user.click(spell('삭풍'))
    expect(input()).toHaveValue('')
    expect(input()).not.toHaveFocus()
  })

  it.each([DESKTOP, PHONE])('폭 %i: 키보드로 고르면 입력줄에 둔다', async (width) => {
    const { user } = width === PHONE ? renderOpenNarrow() : await renderOpen()
    act(() => spell('삭풍').focus())

    await user.keyboard('{Enter}')

    expect(input()).toHaveValue('삭풍 ')
    expect(input()).toHaveFocus()
  })
})

describe('App 좁은 화면의 서랍', () => {
  it('넓은 화면의 서랍에는 닫기가 없다', async () => {
    await renderOpen()
    expect(within(drawer()!).queryByRole('button', { name: '닫기' })).not.toBeInTheDocument()
  })

  it('닫기를 누르면 닫히고 초점은 메뉴로 가며, 쓰던 글은 남는다', async () => {
    const { user, frames } = renderOpenNarrow()
    await user.type(input(), '쓰던 글')

    await user.click(closeButton())

    expect(drawer()).not.toBeInTheDocument()
    expect(menuButton()).toHaveFocus()
    expect(menuButton()).toHaveAttribute('aria-expanded', 'false')
    expect(menuItem('주문')).toHaveAttribute('aria-expanded', 'false')
    expect(input()).toHaveValue('쓰던 글')
    expect(frames()).toEqual([])
  })

  it('닫기에서 Enter를 누르고 있어도 메뉴를 열지 않는다', async () => {
    const { user } = renderOpenNarrow()
    act(() => closeButton().focus())

    await user.keyboard('{Enter>3/}')

    expect(drawer()).not.toBeInTheDocument()
    expect(menuButton()).toHaveFocus()
    expect(menuButton()).toHaveAttribute('aria-expanded', 'false')
  })

  it('메뉴의 주문을 이어 누른 둘째 클릭이 닫기에 떨어져도 닫지 않는다', () => {
    renderOpenNarrow()
    fireEvent.click(closeButton(), { detail: 2 })
    expect(drawer()).toBeVisible()
  })

  it('닫기를 이어 누른 둘째 클릭은 그 자리로 온 로그의 버튼을 누르지 않고, 새로 누르면 듣는다', () => {
    const { socket } = renderOpenNarrow()
    emit(socket, SHOP)
    const product = screen.getByRole('button', { name: '단검 30냥' })
    fireEvent.click(closeButton(), { detail: 1 })

    // 막지 않으면 누르는 순간 초점도 그리로 간다.
    expect(fireEvent.mouseDown(product, { detail: 2 })).toBe(false)
    fireEvent.click(product, { detail: 2 })
    expect(product).toHaveAttribute('aria-pressed', 'false')
    expect(input()).toHaveValue('')
    expect(menuButton()).toHaveFocus()

    expect(fireEvent.mouseDown(product, { detail: 1 })).toBe(true)
    fireEvent.click(product, { detail: 1 })
    expect(product).toHaveAttribute('aria-pressed', 'true')
    // 그 뒤의 이어 누름은 막지 않는다.
    expect(fireEvent.mouseDown(product, { detail: 2 })).toBe(true)
  })

  it('주문 목록이 비어도 닫을 수 있다', () => {
    const { socket } = renderOpenNarrow()
    emit(socket, spellsEvent())
    expect(menuItem('주문')).toBeDisabled()
    expect(drawer()).toHaveTextContent('배운 주문이 없습니다')

    fireEvent.click(closeButton())
    expect(drawer()).not.toBeInTheDocument()
  })

  it('대화 중에는 감추고 초점이 닫기에 있었으면 메뉴로 옮기며, 끝나면 돌아온다', () => {
    const { socket } = renderOpenNarrow()
    act(() => closeButton().focus())

    emit(socket, LEAVE)
    expect(drawer()).not.toBeInTheDocument()
    expect(menuButton()).toHaveFocus()

    write('아니오')
    fireEvent.submit(input())
    expect(drawer()).toBeVisible()
  })

  it('글쓰기 칸이 열려 닫기가 사라지면 초점은 칸에 있다', () => {
    const { socket } = renderOpenNarrow()
    act(() => closeButton().focus())
    emit(socket, MAIL)
    expect(screen.getByRole('textbox', { name: '내용' })).toHaveFocus()
  })
})

describe('App 폭이 바뀔 때의 서랍', () => {
  it('좁은 화면에서 연 서랍은 넓어져도 열려 있고 고른 주문도 그대로다', async () => {
    const { user, viewport } = renderOpenNarrow()
    await user.click(spell('삭풍'))

    viewport.resize(DESKTOP)
    expect(toggle()).toHaveAttribute('aria-expanded', 'true')
    expect(pressed()).toEqual(['삭풍 3'])
    expect(within(drawer()!).queryByRole('button', { name: '닫기' })).not.toBeInTheDocument()

    viewport.resize(PHONE)
    expect(pressed()).toEqual(['삭풍 3'])
    expect(closeButton()).toBeVisible()
    expect(menuItem('주문')).toHaveAttribute('aria-expanded', 'true')
  })

  it('닫기의 초점은 추천 줄의 주문으로, 거기서 좁아지면 메뉴로 간다', () => {
    const { viewport } = renderOpenNarrow()
    act(() => closeButton().focus())

    viewport.resize(DESKTOP)
    expect(toggle()).toHaveFocus()

    viewport.resize(PHONE)
    expect(menuButton()).toHaveFocus()
    expect(drawer()).toBeVisible()

    // `메뉴`로 옮겨 온 뒤에는 `메뉴`의 규칙을 따른다.
    viewport.resize(DESKTOP)
    expect(screen.getByRole('button', { name: '지도' })).toHaveFocus()
  })

  it('서랍을 닫아 둔 주문의 초점도 좁아지면 메뉴로 간다', () => {
    const viewport = stubViewport(DESKTOP)
    renderKnown()
    act(() => toggle().focus())
    viewport.resize(PHONE)
    expect(menuButton()).toHaveFocus()
  })

  it.each([
    ['서랍의 주문', () => spell('삭풍')],
    ['입력줄', input],
  ])('%s에 있던 초점은 폭이 바뀌어도 그대로다', (_name, place) => {
    const { viewport } = renderOpenNarrow()
    act(() => closeButton().focus())
    act(() => place().focus())
    viewport.resize(DESKTOP)
    expect(place()).toHaveFocus()
    viewport.resize(PHONE)
    expect(place()).toHaveFocus()
  })
})
