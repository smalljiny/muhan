import { act, fireEvent, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { alignClocks } from './test/alignedClock.testutil'
import { emit } from './test/appHarness.testutil'
import { pickMenu } from './test/gameMenu.testutil'
import {
  disconnect,
  gameLog,
  input,
  OPTIONS,
  renderWith,
  row,
  SHOP,
  suggestionLabels,
} from './test/optionsTable.testutil'
import { makeRoom, roomEvent } from './test/roomFixtures.testutil'
import { HEAL, spellsEvent } from './test/spellFixtures.testutil'
import { makeStats, statsEvent } from './test/statsFixtures.testutil'
import { stubViewport, type FakeViewport } from './test/viewport.testutil'
import { stubVisualViewport, type FakeVisibleViewport } from './test/visualViewport.testutil'

// 터치 화면의 입력줄 여닫기. 평소에는 버튼 두 줄만 있고, `입력`을 누르면 입력줄만 남는다. 버튼의 자리와 크기는
// e2e/phoneKeyboard.spec.ts가 본다.

const PHONE = 390
const DESKTOP = 1440
const TELL = '타이에게 이야기'

const SELF = { characterId: 'c1', name: '용사' }
const TAI = { characterId: 'c2', name: '타이' }
/** 이야기는 이름에 공백이 있는 사람에게 보내지 못한다. */
const TAI_SON = { characterId: 'c3', name: '타이 손' }
const roomOf = (...others: readonly (typeof SELF)[]) =>
  roomEvent(makeRoom({ occupants: [SELF, ...others] }))

let viewport: FakeViewport

beforeEach(() => {
  viewport = stubViewport(PHONE, { coarse: true })
})

afterEach(() => {
  vi.unstubAllGlobals()
})

const renderRoom = (...events: readonly unknown[]) => renderWith(roomOf(TAI), ...events)

const button = (name: string) => screen.getByRole('button', { name })
const queryButton = (name: string) => screen.queryByRole('button', { name })
const queryInput = () => screen.queryByRole('textbox', { name: '명령' })
const queryGroup = (name: string) => screen.queryByRole('group', { name })
const queryDrawer = () => queryGroup('주문 고르기')
const tap = (name: string) => fireEvent.click(button(name), { detail: 1 })
const write = (text: string) => fireEvent.change(input(), { target: { value: text } })
const shopRow = () => button('단검 30냥')
/** 입력줄을 열어 글을 쓴다. */
const openAndWrite = (text: string) => {
  tap('입력')
  write(text)
}

function expectButtonState(): void {
  expect(queryInput()).toBeNull()
  expect(queryButton('닫기')).toBeNull()
  expect(queryGroup('이동')).toBeInTheDocument()
  expect(queryGroup('이어 쓸 말')).toBeInTheDocument()
  expect(button('입력')).toBeInTheDocument()
}

function expectTypingState(): void {
  expect(input()).toBeInTheDocument()
  expect(button('닫기')).toBeInTheDocument()
  expect(queryGroup('이동')).toBeNull()
  expect(queryGroup('이어 쓸 말')).toBeNull()
  expect(queryButton('입력')).toBeNull()
}

describe('App 터치 화면에서 입력줄을 여닫기', () => {
  it('처음에는 버튼 두 줄과 입력만 있고, 누르면 바로 입력란에 초점이 간다', () => {
    renderRoom()
    expectButtonState()

    // iOS는 누른 이벤트 안에서 초점을 주어야 키보드를 띄운다. act 없이 눌러 이벤트가 끝났을 때를 본다.
    button('입력').click()

    expectTypingState()
    expect(input()).toHaveFocus()
  })

  it.each([
    ['닫기를 누르면', () => tap('닫기')],
    ['빈 줄에서 Esc를 누르면', () => fireEvent.keyDown(input(), { key: 'Escape' })],
  ])('%s 버튼 두 줄로 돌아오고 초점이 입력에 있다', (_name, close) => {
    renderRoom()
    tap('입력')

    close()

    expectButtonState()
    expect(button('입력')).toHaveFocus()
  })

  it('쓰던 글은 닫아도 남아 추천에 쓰이고, 다시 열면 커서가 글의 끝에 있다', () => {
    const { frames } = renderRoom()
    openAndWrite('다들 안녕')

    tap('닫기')
    expect(suggestionLabels()).toEqual(['도망', '다들 안녕✕', '말', '잡담'])

    tap('입력')
    expect(input()).toHaveValue('다들 안녕')
    expect([input().selectionStart, input().selectionEnd]).toEqual([5, 5])
    expect(frames()).toEqual([])
  })

  it('글이 있을 때의 Esc는 글만 지우고, 조합 중이거나 거듭 난 Esc는 닫지 않는다', () => {
    renderRoom()
    openAndWrite('안녕')

    fireEvent.keyDown(input(), { key: 'Escape' })
    expect(input()).toHaveValue('')
    fireEvent.keyDown(input(), { key: 'Escape', repeat: true })
    fireEvent.keyDown(input(), { key: 'Escape', isComposing: true })
    expectTypingState()
  })

  it('미연결이어도 여닫고 글을 쓴다', () => {
    const { socket } = renderRoom()
    disconnect(socket)
    expect(button('입력')).toBeEnabled()

    openAndWrite('안녕')
    expect(button('보내기')).toBeDisabled()
    tap('닫기')
    expectButtonState()
  })

  it('이어 누른 click으로는 여닫지 않는다', () => {
    renderRoom()
    fireEvent.click(button('입력'), { detail: 2 })
    expectButtonState()

    tap('입력')
    fireEvent.click(button('닫기'), { detail: 2 })
    expectTypingState()
    expect(fireEvent.keyDown(button('닫기'), { key: 'Enter', repeat: true })).toBe(false)
    tap('닫기')
    expect(fireEvent.keyDown(button('입력'), { key: 'Enter', repeat: true })).toBe(false)
  })

  it('보내도 입력 상태와 입력란의 초점이 남는다', async () => {
    const { user, frames } = renderRoom()
    openAndWrite('다들 안녕.')

    await user.click(button('말하기'))

    expect(frames()).toEqual([{ type: 'chat:message', channel: 'say', text: '다들 안녕.' }])
    expectTypingState()
    expect(input()).toHaveValue('')
    expect(input()).toHaveFocus()
  })

  it('연 주문 서랍은 입력하는 동안 감추고 닫으면 다시 보인다', () => {
    renderRoom(spellsEvent(HEAL))
    pickMenu('주문')
    expect(queryDrawer()).toBeInTheDocument()

    tap('입력')
    expect(queryDrawer()).toBeNull()

    tap('닫기')
    expect(queryDrawer()).toBeInTheDocument()
  })
})

describe('App 터치 화면에서 버튼과 표로 채우기', () => {
  it.each([
    ['이름 버튼', () => button('들쥐')],
    ['품목 표의 줄', () => screen.getByRole('button', { name: /^단검 30/ })],
    ['설정 표의 도망수치', () => row('도망수치')],
  ])('%s을(를) 눌러도 입력란이 생기지 않고 초점이 입력에 있다', async (_name, target) => {
    const { user, frames } = renderRoom(statsEvent(makeStats({ gold: 50 })), SHOP, OPTIONS)

    await user.click(target())

    expectButtonState()
    expect(button('입력')).toHaveFocus()
    expect(frames()).toEqual([])
    tap('입력')
    expect(input().value).not.toBe('')
  })

  it('이름을 채우고 연 줄은 동작을 고르기 전에 그대로 보내지지 않는다', async () => {
    const { user, frames } = renderRoom()
    await user.click(button('타이'))
    tap('입력')

    await user.keyboard('{Enter}')

    expect(frames()).toEqual([])
    expect(input()).toHaveValue('타이 ')
  })
})

describe('App 터치 화면의 고른 말', () => {
  alignClocks(1_000_000)

  const picks = () =>
    screen.queryAllByRole('button', { name: / 지우기$/ }).map((it) => it.getAttribute('aria-label'))

  it.each<[string, () => void, string, readonly string[]]>([
    ['이름 버튼', () => tap('들쥐'), '들쥐', ['공격', '봐']],
    ['서랍의 주문', () => tap('회복 2'), '회복', ['나에게 주문', '타이에게 주문']],
    ['품목 표의 줄', () => fireEvent.click(shopRow()), '단검', ['사']],
    [
      '설정 표의 도망수치',
      () => fireEvent.click(row('도망수치')),
      '도망수치',
      ['50 설정', '100 설정', '150 설정', '해제'],
    ],
    [
      '고쳐 쓴 글',
      () => {
        openAndWrite('공격 들쥐')
        fireEvent.submit(input())
        tap('닫기')
        tap('들쥐 공격')
      },
      '들쥐 공격',
      ['공격'],
    ],
  ])(
    '%s(으)로 고른 말이 도망 뒤에 보이고, 누르면 풀려 초점이 입력에 있다',
    (_name, pick, word, actions) => {
      const { frames } = renderRoom(spellsEvent(HEAL), SHOP, OPTIONS)
      pickMenu('주문')
      const blank = ['도망', '봐', '소지품', '도움말', '들쥐', '타이', '단검', '숨어']
      expect(suggestionLabels()).toEqual(blank)

      pick()

      expect(suggestionLabels()).toEqual(['도망', `${word}✕`, ...actions])
      expect(queryInput()).toBeNull()
      const sent = frames().length

      vi.setSystemTime(1_000_700)
      tap(`${word} 지우기`)

      expect(suggestionLabels()).toEqual(blank)
      expect(shopRow()).toHaveAttribute('aria-pressed', 'false')
      expect(button('입력')).toHaveFocus()
      expect(frames()).toHaveLength(sent)
      tap('입력')
      expect(input()).toHaveValue('')
    },
  )

  it('쓰다 닫은 글도 고른 말이고, 공백뿐인 글에는 없다', () => {
    renderRoom()
    openAndWrite(' 타이 안녕 ')
    expect(picks()).toEqual([])
    tap('닫기')
    expect(suggestionLabels()).toEqual(['도망', '타이 안녕✕', TELL, '말', '잡담'])

    openAndWrite('  ')
    tap('닫기')
    expect(picks()).toEqual([])
  })

  it('폭이 좁아도 주된 입력이 마우스이면 없다', () => {
    viewport.setCoarse(false)
    renderRoom()
    tap('들쥐')
    expect(suggestionLabels()).toEqual(['도망', '공격', '봐'])
  })
})

describe('App 입력하는 동안의 이야기 버튼', () => {
  alignClocks()

  // 마침표로 끝난 글은 그대로 보내면 방에 말한다.
  it.each([
    ['안녕', '보내기'],
    ['안녕.', '말하기'],
  ])('`타이 %s`에서 이야기 버튼만 보이고, 누르면 이야기로 간다', async (told, send) => {
    const { user, frames } = renderRoom()
    openAndWrite(`타이 ${told}`)
    expectTypingState()
    const buttonsOf = (it: HTMLElement) =>
      within(it)
        .getAllByRole('button')
        .map(({ textContent }) => textContent)
    expect(buttonsOf(button(TELL).parentElement!)).toEqual([TELL, send, '닫기'])

    await user.click(button(TELL))

    expect(frames()).toEqual([{ type: 'chat:tell', target: '타이', text: told }])
    expectTypingState()
    expect(queryButton(TELL)).toBeNull()
    expect(input()).toHaveValue('')
    expect(input()).toHaveFocus()
  })

  it('키보드로 눌러도 초점이 입력란으로 온다', async () => {
    const { user, frames } = renderRoom()
    openAndWrite('타이 안녕')
    act(() => button(TELL).focus())

    await user.keyboard('{Enter}')

    expect(frames()).toEqual([{ type: 'chat:tell', target: '타이', text: '안녕' }])
    expect(input()).toHaveFocus()
  })

  it.each(['다들 안녕', '타이', '타이 따라'])('%j에는 이야기 버튼이 없다', (text) => {
    renderRoom()
    openAndWrite(text)
    expect(queryButton(TELL)).toBeNull()
  })

  it.each([
    ['그 사람이 막 들어와 나타난', '타이 안녕', [], [TAI], '안녕'],
    ['쓰던 상대가 나가 다른 사람이 골라진', '타이 손 비밀', [TAI_SON, TAI], [TAI], '손 비밀'],
  ])('%s 버튼을 바로 누른 것은 보내지 않고 글을 둔다', (_name, text, before, after, told) => {
    vi.setSystemTime(1_000_000)
    const { socket, frames } = renderWith(roomOf(...before))
    openAndWrite(text)
    expect(queryButton(TELL)).toBeNull()

    vi.setSystemTime(1_005_000)
    emit(socket, roomOf(...after))
    vi.setSystemTime(1_005_699)
    tap(TELL)
    expect(frames()).toEqual([])
    expect(input()).toHaveValue(text)

    vi.setSystemTime(1_005_699 + 700)
    tap(TELL)
    expect(frames()).toEqual([{ type: 'chat:tell', target: '타이', text: told }])
  })

  it('미연결이면 못 쓴다', () => {
    const { socket } = renderRoom()
    openAndWrite('타이 안녕')
    disconnect(socket)
    expect(button(TELL)).toBeDisabled()
  })
})

describe('App 입력 상태가 저절로 끝나는 때', () => {
  it('글쓰기 칸이 열리면 버튼 상태가 되고 입력이 없으며, 닫으면 버튼 상태로 남는다', () => {
    const { socket } = renderRoom()
    tap('입력')

    emit(socket, { type: 'mail:composing', recipient: '나래' })
    expect(queryInput()).toBeNull()
    expect(queryButton('입력')).toBeNull()
    expect(queryGroup('이어 쓸 말')).toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: '내용' })).toHaveFocus()

    tap('그만두기')
    expectButtonState()
  })

  it.each([
    ['넓어지면', () => viewport.resize(DESKTOP)],
    ['주된 입력이 마우스로 바뀌면', () => viewport.setCoarse(false)],
  ])('%s 입력줄이 늘 있고, 쓰던 글과 초점이 남는다', (_name, change) => {
    renderRoom()
    openAndWrite('안녕')
    const before = input()

    change()

    expect(input()).toBe(before)
    expect(input()).toHaveValue('안녕')
    expect(input()).toHaveFocus()
    expect(queryButton('닫기')).toBeNull()
    expect(queryButton('입력')).toBeNull()
    expect(queryGroup('이어 쓸 말')).toBeInTheDocument()

    // 돌아와도 예전의 입력 상태가 되살아나지 않는다.
    viewport.resize(PHONE)
    viewport.setCoarse(true)
    expectButtonState()
  })
})

describe('App 화면 키보드가 내려갈 때', () => {
  alignClocks(1_000_000)

  const SCREEN_HEIGHT = 664
  let visible: FakeVisibleViewport

  beforeEach(() => {
    visible = stubVisualViewport(SCREEN_HEIGHT)
  })

  const raiseKeyboard = () => visible.change({ height: 450 })
  const lowerKeyboard = () => visible.change({ height: SCREEN_HEIGHT })
  const typeWithKeyboard = (text: string) => {
    openAndWrite(text)
    raiseKeyboard()
    expectTypingState()
  }

  it('버튼 두 줄로 돌아오고, 글은 고른 말로 남으며, 초점이 입력에 있다', () => {
    const { frames } = renderRoom()
    typeWithKeyboard('다들 안녕')
    // Android의 뒤로 가기는 초점을 입력란에 둔 채 키보드만 내린다.
    expect(input()).toHaveFocus()

    lowerKeyboard()

    expectButtonState()
    expect(button('다들 안녕 지우기')).toBeInTheDocument()
    expect(button('입력')).toHaveFocus()
    expect(frames()).toEqual([])
  })

  it('다시 열면 새로 재어 바로 닫히지 않고, 다시 내려가면 닫힌다', () => {
    renderRoom()
    typeWithKeyboard('안녕')
    lowerKeyboard()

    tap('입력')
    expectTypingState()
    expect(input()).toHaveValue('안녕')
    raiseKeyboard()
    expectTypingState()
    lowerKeyboard()
    expectButtonState()
  })

  it('초점이 로그에 있었으면 로그에 둔다', () => {
    renderRoom()
    typeWithKeyboard('안녕')
    const log = gameLog()
    act(() => log.focus())
    // 초점이 입력란을 벗어난 것만으로는 닫지 않는다.
    expectTypingState()

    lowerKeyboard()

    expectButtonState()
    expect(log).toHaveFocus()
  })

  it('이야기 버튼을 누르려던 손가락이 막 돌아온 말에 떨어져도 방에 말하지 않는다', () => {
    const { frames } = renderRoom()
    typeWithKeyboard('타이 안녕')

    vi.setSystemTime(1_005_000)
    lowerKeyboard()
    vi.setSystemTime(1_005_699)
    tap('말')
    expect(frames()).toEqual([])
    expect(button('타이 안녕 지우기')).toBeInTheDocument()

    vi.setSystemTime(1_005_699 + 700)
    tap(TELL)
    expect(frames()).toEqual([{ type: 'chat:tell', target: '타이', text: '안녕' }])
  })

  it('닫기로 돌아온 버튼은 바로 눌린다', () => {
    const { frames } = renderRoom()
    typeWithKeyboard('타이 안녕')
    tap('닫기')
    lowerKeyboard()

    tap(TELL)
    expect(frames()).toHaveLength(1)
  })

  it('닫은 뒤 키보드가 내려가는 도중에 다시 열어도 그 키보드 때문에 닫히지 않는다', () => {
    renderRoom()
    typeWithKeyboard('안녕')
    tap('닫기')
    tap('입력')

    lowerKeyboard()
    expectTypingState()
    raiseKeyboard()
    lowerKeyboard()
    expectButtonState()
  })

  it('자판을 두드리던 손가락이 막 온 고른 말에 떨어져도 쓰던 글을 지우지 않는다', () => {
    renderRoom()
    typeWithKeyboard('다들 안녕')
    vi.setSystemTime(1_005_000)
    lowerKeyboard()

    vi.setSystemTime(1_005_699)
    tap('다들 안녕 지우기')
    expect(button('다들 안녕 지우기')).toBeInTheDocument()
    vi.setSystemTime(1_005_699 + 700)
    tap('다들 안녕 지우기')
    expect(queryButton('다들 안녕 지우기')).toBeNull()
  })

  it('저절로 닫힌 뒤에 다시 열고 닫으면 돌아온 버튼이 바로 눌린다', () => {
    const { frames } = renderRoom()
    typeWithKeyboard('타이 안녕')
    lowerKeyboard()
    tap('입력')
    tap('닫기')

    tap(TELL)
    expect(frames()).toHaveLength(1)
  })

  it('마우스로 쓰는 좁은 화면에서는 아무것도 바뀌지 않는다', () => {
    viewport.setCoarse(false)
    renderRoom()
    const before = input()
    act(() => before.focus())

    raiseKeyboard()
    lowerKeyboard()

    expect(input()).toBe(before)
    expect(before).toHaveFocus()
  })
})

it('폭이 좁아도 주된 입력이 마우스이면 입력줄이 늘 있고, 보내기가 초점을 받는다', () => {
  viewport.setCoarse(false)
  renderRoom()

  expect(input()).toBeInTheDocument()
  expect(queryButton('입력')).toBeNull()
  expect(queryButton('닫기')).toBeNull()
  write('타이 안녕')
  expect(suggestionLabels()).toEqual(['도망', TELL, '말', '잡담'])
  expect(fireEvent.mouseDown(button('보내기'))).toBe(true)
})
