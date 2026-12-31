import { fireEvent, render, screen } from '@testing-library/react'
import userEvent, { type UserEvent } from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { Draft } from '../commandLine/composeDraft'
import type { OpenDraft } from '../commandLine/useComposer'
import { ComposeBox } from './ComposeBox'

// 글쓰기 칸(web-client-compose-box 스펙 §3.3·§3.4) — 모양과, 글이 바뀔 때 보내고 그만두는 규칙을 본다.
// 줄로 나누는 규칙과 까닭의 순서는 composeDraft.test.ts가, 프레임은 앱 테스트가 본다.

vi.mock('./ComposeBox.module.css', () => ({
  default: new Proxy({}, { get: (_target, name) => String(name) }),
}))

const MAIL: OpenDraft = { kind: 'mail', recipient: '나래', key: 1 }
const BOARD: OpenDraft = { kind: 'board', key: 2 }
const MAIL_GUIDE = '새 줄에 마침표(.)만 쓰고 Enter를 눌러도 보냅니다.'
const BOARD_GUIDE = '새 줄에 마침표(.)만 쓰고 Enter를 눌러도 올립니다.'
const EMPTY = '내용을 써야 합니다.'

function renderBox(draft: OpenDraft, disabled = false) {
  const user = userEvent.setup()
  const onSend = vi.fn<(draft: Draft) => void>()
  const onCancel = vi.fn<() => void>()
  const box = (blocked: boolean) => (
    <ComposeBox
      draft={draft}
      onSend={onSend}
      onCancel={onCancel}
      onPointerClose={() => undefined}
      disabled={blocked}
    />
  )
  const { rerender } = render(box(disabled))
  return { user, onSend, onCancel, connect: () => rerender(box(false)) }
}

const body = () => screen.getByRole<HTMLTextAreaElement>('textbox', { name: '내용' })
const title = () => screen.getByRole<HTMLInputElement>('textbox', { name: '제목' })
const button = (name: string) => screen.getByRole('button', { name })
const write = (text: string) => fireEvent.change(body(), { target: { value: text } })
const writeTitle = (text: string) => fireEvent.change(title(), { target: { value: text } })
const count = () => screen.getByText(/^\d+ \/ \d+줄$/)
const lines = (length: number) => Array.from({ length }, (_, i) => `줄${i}`)

describe('ComposeBox 모양', () => {
  it('편지는 받는 사람, 줄 수, 안내와 두 버튼을 보이고 제목 칸이 없다', () => {
    renderBox(MAIL)

    expect(screen.getByText('나래에게 편지를 쓰는 중')).toBeInTheDocument()
    expect(count()).toHaveTextContent('0 / 40줄')
    expect(screen.getByText(MAIL_GUIDE)).toBeInTheDocument()
    expect(body()).toHaveAttribute('placeholder', '내용을 쓰세요')
    expect(body()).toHaveAttribute('spellcheck', 'false')
    expect(screen.queryByRole('textbox', { name: '제목' })).not.toBeInTheDocument()
    expect(screen.getAllByRole('button').map((it) => it.textContent)).toEqual([
      '그만두기',
      '보내기',
    ])
    for (const it of screen.getAllByRole('button')) expect(it).toHaveAttribute('type', 'button')
  })

  it('게시글은 제목 칸이 글 칸 앞에 있고 보내는 버튼은 `올리기`다', () => {
    renderBox(BOARD)

    expect(screen.getByText('게시물을 쓰는 중')).toBeInTheDocument()
    expect(count()).toHaveTextContent('0 / 100줄')
    expect(screen.getByText(BOARD_GUIDE)).toBeInTheDocument()
    expect(title()).toHaveAttribute('autocomplete', 'off')
    expect(title()).not.toHaveAttribute('maxlength')
    expect(screen.getAllByRole('textbox')).toEqual([title(), body()])
    expect(screen.getAllByRole('button').map((it) => it.textContent)).toEqual([
      '그만두기',
      '올리기',
    ])
  })
})

describe('ComposeBox 줄 수', () => {
  it.each([
    ['편지', MAIL, '가'.repeat(40), '보내기'],
    ['게시글', BOARD, '가'.repeat(128), '올리기'],
  ])('%s의 긴 줄은 나뉜 만큼 세고, 센 줄을 그대로 보낸다', async (_name, draft, long, send) => {
    const { user, onSend } = renderBox(draft)
    if (draft.kind === 'board') writeTitle('공지')
    write(`${long}\n\n끝\n`)
    expect(count()).toHaveTextContent(/^4 \//)

    await user.click(button(send))

    expect(onSend).toHaveBeenCalledTimes(1)
    const sent = onSend.mock.calls[0]?.[0].lines ?? []
    expect(sent).toHaveLength(4)
    expect(sent.slice(0, 2).join('')).toBe(long)
    expect(sent.slice(2)).toEqual(['', '끝'])
  })

  it('상한까지는 보낼 수 있고, 넘으면 색이 바뀌고 글이 남으며 까닭이 보인다', () => {
    renderBox(MAIL)
    write(lines(40).join('\n'))
    expect(count()).toHaveTextContent('40 / 40줄')
    expect(count()).not.toHaveClass('over')
    expect(button('보내기')).toBeEnabled()

    const long = lines(41).join('\n')
    write(long)

    expect(count()).toHaveTextContent('41 / 40줄')
    expect(count()).toHaveClass('over')
    expect(body()).toHaveValue(long)
    expect(button('보내기')).toBeDisabled()
    expect(screen.getByText('40줄까지 쓸 수 있습니다.')).toBeInTheDocument()
    // 자리는 남겨 까닭이 짧아도 버튼이 움직이지 않는다.
    expect(screen.getByText(MAIL_GUIDE)).not.toBeVisible()

    write(lines(40).join('\n'))
    expect(count()).not.toHaveClass('over')
    expect(screen.getByText(MAIL_GUIDE)).toBeVisible()
  })
})

describe('ComposeBox 마지막 `.` 줄', () => {
  it.each([
    ['편지', MAIL, 40, '보내기'],
    ['게시글', BOARD, 100, '올리기'],
  ])('상한까지 쓴 %s에 더해도 줄 수가 늘지 않고 보낼 수 있다', async (_name, draft, max, send) => {
    const { user, onSend } = renderBox(draft)
    if (draft.kind === 'board') writeTitle('공지')
    write(`${lines(max).join('\n')}\n.`)

    expect(count()).toHaveTextContent(`${max} / ${max}줄`)
    expect(count()).not.toHaveClass('over')
    expect(screen.getByRole('status')).toBeEmptyDOMElement()

    await user.click(button(send))
    expect(onSend).toHaveBeenCalledTimes(1)
    expect(onSend.mock.calls[0]?.[0].lines).toEqual(lines(max))
  })

  it('상한을 넘은 글은 그 줄을 빼도 보낼 수 없다', () => {
    renderBox(MAIL)
    write(`${lines(41).join('\n')}\n.`)
    expect(count()).toHaveTextContent('41 / 40줄')
    expect(button('보내기')).toBeDisabled()
  })

  it('글이 `.`뿐이면 빈 글이다', () => {
    renderBox(MAIL)
    write('.')
    expect(count()).toHaveTextContent('0 / 40줄')
    expect(screen.getByText(EMPTY)).toBeInTheDocument()
    expect(button('보내기')).toBeDisabled()
  })

  it.each([
    ['안녕\n.', ['안녕']],
    ['안녕\n.\n.', ['안녕', '.']],
    ['안녕\n..', ['안녕', '..']],
    ['안녕\n .', ['안녕', ' .']],
    ['안녕\n. ', ['안녕', '. ']],
    ['안녕\n.\n', ['안녕', '.']],
    ['안녕\n!!', ['안녕', '!!']],
  ])('게시글을 버튼으로 올린다: %j', async (text, expected) => {
    const { user, onSend, onCancel } = renderBox(BOARD)
    writeTitle('공지')
    write(text)
    expect(count()).toHaveTextContent(`${expected.length} / 100줄`)

    await user.click(button('올리기'))

    expect(onSend.mock.calls).toEqual([[{ kind: 'board', title: '공지', lines: expected }]])
    expect(onCancel).not.toHaveBeenCalled()
  })
})

describe('ComposeBox 보낼 수 없는 까닭', () => {
  it.each([
    ['편지', MAIL, '보내기', MAIL_GUIDE],
    ['게시글', BOARD, '올리기', BOARD_GUIDE],
  ])('아직 쓰지 않은 %s에는 까닭 없이 버튼만 못 쓴다', (_name, draft, send, guide) => {
    renderBox(draft)

    expect(button(send)).toBeDisabled()
    expect(button('그만두기')).toBeEnabled()
    expect(screen.getByText(guide)).toBeInTheDocument()
    expect(screen.queryByText(/써야 합니다/)).not.toBeInTheDocument()
  })

  it('썼다 지우면 까닭이 보인다', () => {
    renderBox(MAIL)
    write('안녕')
    write('')
    expect(screen.getByText(EMPTY)).toBeInTheDocument()
  })

  it('게시글은 제목부터 알린다', () => {
    renderBox(BOARD)
    write('안녕')
    expect(screen.getByText('제목을 써야 합니다.')).toBeInTheDocument()

    writeTitle('가'.repeat(21))
    expect(title()).toHaveValue('가'.repeat(21))
    expect(screen.getByText('제목은 한글로 20자까지 쓸 수 있습니다.')).toBeInTheDocument()
    expect(button('올리기')).toBeDisabled()

    writeTitle('공지')
    expect(screen.getByText(BOARD_GUIDE)).toBeInTheDocument()
    expect(button('올리기')).toBeEnabled()
  })

  it('제목만 써도 글이 비었다고 알린다', () => {
    renderBox(BOARD)
    writeTitle('공지')
    expect(screen.getByText(EMPTY)).toBeInTheDocument()
  })
})

describe('ComposeBox 끝내는 줄', () => {
  it('마지막 줄에 `.`만 쓰고 Enter를 누르면 그 줄을 뺀 글을 보낸다', async () => {
    const { user, onSend } = renderBox(MAIL)

    await user.type(body(), '안녕{Enter}{Enter}둘째{Enter}.{Enter}')

    expect(onSend.mock.calls).toEqual([[{ kind: 'mail', lines: ['안녕', '', '둘째'] }]])
  })

  it('마침표를 뺀 글이 상한과 같으면 보낸다', () => {
    const { onSend } = renderBox(MAIL)
    const text = `${lines(40).join('\n')}\n.`
    write(text)
    write(`${text}\n`)
    expect(onSend.mock.calls).toEqual([[{ kind: 'mail', lines: lines(40) }]])
  })

  it('게시글은 제목과 함께 보낸다', async () => {
    const { user, onSend } = renderBox(BOARD)

    await user.type(title(), '공지')
    await user.type(body(), '안녕{Enter}.{Enter}')

    expect(onSend.mock.calls).toEqual([[{ kind: 'board', title: '공지', lines: ['안녕'] }]])
  })

  it('보낼 수 없으면 `.`까지 남기고, 보낼 수 있을 때까지 까닭을 보인다', async () => {
    const { user, onSend } = renderBox(MAIL)

    await user.type(body(), '.')
    expect(screen.getByText(EMPTY)).toBeInTheDocument()
    await user.type(body(), '{Enter}')

    expect(onSend).not.toHaveBeenCalled()
    expect(body()).toHaveValue('.')
    expect(screen.getByText(EMPTY)).toBeInTheDocument()
    expect(button('보내기')).toBeDisabled()

    await user.type(body(), '{Enter}')
    expect(body()).toHaveValue('.')
    expect(screen.getByText(EMPTY)).toBeInTheDocument()

    await user.type(body(), '.')
    expect(screen.queryByText(EMPTY)).not.toBeInTheDocument()
    expect(screen.getByText(MAIL_GUIDE)).toBeInTheDocument()
    expect(button('보내기')).toBeEnabled()
  })

  it('제목이 없어 거절된 게시글은 제목을 쓰고 올리면 `.`이 나가지 않는다', async () => {
    const { user, onSend } = renderBox(BOARD)
    await user.type(body(), '안녕{Enter}.{Enter}')
    expect(onSend).not.toHaveBeenCalled()
    expect(body()).toHaveValue('안녕\n.')
    expect(screen.getByText('제목을 써야 합니다.')).toBeInTheDocument()

    await user.type(title(), '공지')
    expect(screen.getByRole('status')).toBeEmptyDOMElement()
    await user.click(button('올리기'))

    expect(onSend.mock.calls).toEqual([[{ kind: 'board', title: '공지', lines: ['안녕'] }]])
  })

  it('게시글은 `!!`로 그만둔다', () => {
    const board = renderBox(BOARD)
    write('안녕\n!!')
    write('안녕\n!!\n')
    expect(board.onCancel).toHaveBeenCalledTimes(1)
    expect(board.onSend).not.toHaveBeenCalled()
  })

  it('편지의 `!!`은 본문이다', () => {
    const { onCancel, onSend } = renderBox(MAIL)
    write('!!')
    write('!!\n')
    expect(onCancel).not.toHaveBeenCalled()
    expect(onSend).not.toHaveBeenCalled()
    expect(body()).toHaveValue('!!\n')
  })

  it('한글 조합을 끝내는 것처럼 줄바꿈이 더해지지 않은 변화는 보내지 않는다', () => {
    const { onSend } = renderBox(MAIL)
    write('안녕\n')
    fireEvent.compositionStart(body())
    write('안녕\n.')
    fireEvent.keyDown(body(), { key: 'Enter', isComposing: true, keyCode: 229 })
    fireEvent.compositionEnd(body(), { data: '.' })
    write('안녕\n.')

    expect(onSend).not.toHaveBeenCalled()
    expect(body()).toHaveValue('안녕\n.')
  })

  it('붙여 넣은 글은 보내지 않는다', () => {
    const { onSend } = renderBox(MAIL)
    write('안녕\n.\n')
    expect(onSend).not.toHaveBeenCalled()
    expect(body()).toHaveValue('안녕\n.\n')
  })

  it.each(['historyUndo', 'historyRedo'])(
    '되돌리기로 되살아난 줄바꿈은 보내지 않는다: %s',
    (inputType) => {
      const { onSend } = renderBox(MAIL)
      write('안녕\n.')
      fireEvent.input(body(), { target: { value: '안녕\n.\n' }, inputType })
      expect(onSend).not.toHaveBeenCalled()
      expect(body()).toHaveValue('안녕\n.\n')
    },
  )

  describe.each([
    'insertFromPaste',
    'insertFromPasteAsQuotation',
    'insertFromDrop',
    'insertFromYank',
  ])('치지 않은 줄바꿈: %s', (inputType) => {
    it.each([
      ['편지의 `.`', MAIL, '.'],
      ['게시글의 `.`', BOARD, '.'],
      ['게시글의 `!!`', BOARD, '!!'],
    ])('%s 뒤에 들어오면 글로 남고, 새 줄에 `.`을 치면 끝난다', async (_name, draft, mark) => {
      const { user, onSend, onCancel } = renderBox(draft)
      if (draft.kind === 'board') writeTitle('공지')
      write(`안녕\n${mark}`)
      fireEvent.input(body(), { target: { value: `안녕\n${mark}\n` }, inputType })

      expect(onSend).not.toHaveBeenCalled()
      expect(onCancel).not.toHaveBeenCalled()
      expect(body()).toHaveValue(`안녕\n${mark}\n`)

      await user.type(body(), '.{Enter}')

      expect(onSend).toHaveBeenCalledTimes(1)
      expect(onSend.mock.calls[0]?.[0].lines).toEqual(['안녕', mark])
      expect(onCancel).not.toHaveBeenCalled()
    })
  })

  // 빈 inputType은 까닭을 알리지 않는 브라우저다.
  it.each(['', 'insertLineBreak', 'insertFromComposition'])(
    '친 줄바꿈과 까닭을 모르는 줄바꿈은 끝낸다: "%s"',
    (inputType) => {
      const { onSend } = renderBox(MAIL)
      write('안녕\n.')
      fireEvent.input(body(), { target: { value: '안녕\n.\n' }, inputType })
      expect(onSend.mock.calls).toEqual([[{ kind: 'mail', lines: ['안녕'] }]])
    },
  )

  it('게시글의 `!!` 뒤에 친 줄바꿈은 그만둔다', () => {
    const { onCancel } = renderBox(BOARD)
    write('안녕\n!!')
    fireEvent.input(body(), { target: { value: '안녕\n!!\n' }, inputType: 'insertLineBreak' })
    expect(onCancel).toHaveBeenCalledTimes(1)
  })

  it('제목 칸의 Enter는 보내지 않는다', async () => {
    const { user, onSend } = renderBox(BOARD)
    write('안녕')
    await user.type(title(), '공지{Enter}')
    expect(onSend).not.toHaveBeenCalled()
    expect(title()).toHaveValue('공지')
  })
})

describe('ComposeBox 그만두기와 미연결', () => {
  it('그만두기는 쓰지 않았어도 누를 수 있고 보내지 않는다', async () => {
    const { user, onSend, onCancel } = renderBox(MAIL)
    await user.click(button('그만두기'))
    expect(onCancel).toHaveBeenCalledTimes(1)
    expect(onSend).not.toHaveBeenCalled()
  })

  it('Esc로는 그만두지 않는다', async () => {
    const { user, onCancel } = renderBox(MAIL)
    await user.type(body(), '안녕{Escape}')
    expect(onCancel).not.toHaveBeenCalled()
    expect(body()).toHaveValue('안녕')
  })

  it('연결이 없으면 버튼도 `.`도 보내지 않는다', () => {
    const { onSend } = renderBox(MAIL, true)
    write('안녕\n.')
    expect(button('보내기')).toBeDisabled()

    write('안녕\n.\n')

    expect(onSend).not.toHaveBeenCalled()
    expect(body()).toHaveValue('안녕\n.')
  })

  it.each([
    ['버튼을 누르면', (user: UserEvent) => user.click(button('보내기'))],
    ['Enter를 다시 치면', (user: UserEvent) => user.type(body(), '{Enter}')],
  ])('미연결일 때 끝낸 편지는 연결된 뒤 %s `.` 없이 나간다', async (_name, resend) => {
    const { user, onSend, connect } = renderBox(MAIL, true)
    await user.type(body(), '안녕{Enter}.{Enter}')
    expect(onSend).not.toHaveBeenCalled()

    connect()
    expect(body()).toHaveValue('안녕\n.')
    await resend(user)

    expect(onSend.mock.calls).toEqual([[{ kind: 'mail', lines: ['안녕'] }]])
  })
})

describe('ComposeBox 초점', () => {
  it('편지는 내용에서 시작한다', () => {
    renderBox(MAIL)
    expect(body()).toHaveFocus()
  })

  it('게시글은 제목에서 시작하고 제목의 Enter는 줄바꿈 없이 내용으로 간다', async () => {
    const { user } = renderBox(BOARD)
    expect(title()).toHaveFocus()
    expect(title()).toHaveAttribute('enterkeyhint', 'next')

    await user.keyboard('공지{Enter}')
    expect(body()).toHaveFocus()
    expect(body()).toHaveValue('')

    await user.keyboard('안녕')
    expect(body()).toHaveValue('안녕')
  })

  it.each([
    ['isComposing', { isComposing: true }],
    ['keyCode 229', { keyCode: 229 }],
  ])('한글 조합을 끝내는 Enter는 제목에 남는다: %s', (_name, init) => {
    renderBox(BOARD)
    // 막지 않은 이벤트에서 fireEvent는 참을 돌려준다.
    expect(fireEvent.keyDown(title(), { key: 'Enter', ...init })).toBe(true)
    expect(title()).toHaveFocus()

    expect(fireEvent.keyDown(title(), { key: 'Enter' })).toBe(false)
    expect(body()).toHaveFocus()
  })

  it('누르고 있는 Enter는 제목을 건너뛰지도, 빈 내용에 줄을 넣지도 않는다', () => {
    renderBox(BOARD)
    const held = { key: 'Enter', repeat: true }

    expect(fireEvent.keyDown(title(), held)).toBe(false)
    expect(title()).toHaveFocus()

    fireEvent.keyDown(title(), { key: 'Enter' })
    expect(body()).toHaveFocus()
    expect(fireEvent.keyDown(body(), held)).toBe(false)

    write('안녕')
    expect(fireEvent.keyDown(body(), held)).toBe(true)
  })
})

describe('ComposeBox 스크린 리더', () => {
  it.each([
    ['나래에게 편지를 쓰는 중', MAIL],
    ['게시물을 쓰는 중', BOARD],
  ])('칸은 제목 `%s`로 이름을 갖는 영역이다', (name, draft) => {
    renderBox(draft)
    expect(screen.getByRole('region', { name })).toContainElement(body())
  })

  it('까닭만 라이브 영역이 읽고 줄 수와 안내는 읽지 않는다', () => {
    renderBox(MAIL)
    // 라이브 영역은 까닭이 생기기 전부터 있어야 읽힌다.
    const status = screen.getByRole('status')
    expect(status).toBeEmptyDOMElement()
    for (const quiet of [count(), screen.getByText(MAIL_GUIDE)]) {
      expect(quiet.closest('[role="status"], [role="alert"], [aria-live]')).toBeNull()
    }

    write(lines(41).join('\n'))
    expect(screen.getByRole('status')).toBe(status)
    expect(status).toHaveTextContent(/^40줄까지 쓸 수 있습니다\.$/)

    write('안녕')
    expect(status).toBeEmptyDOMElement()
    expect(screen.getByText(MAIL_GUIDE)).toBeVisible()
  })
})

// 빠듯한 화면은 CSS가 칸을 격자로 바꾼다. jsdom에는 그 CSS가 없어 직접 격자로 둔다.
describe('ComposeBox 가려진 글 칸', () => {
  const scrollIntoView = vi.fn()
  const areas: Element[] = []

  beforeEach(() => {
    Object.defineProperty(Element.prototype, 'scrollIntoView', {
      configurable: true,
      value: scrollIntoView,
    })
  })

  afterEach(() => {
    Reflect.deleteProperty(Element.prototype, 'scrollIntoView')
    scrollIntoView.mockClear()
    vi.unstubAllGlobals()
    for (const area of areas.splice(0)) area.remove()
  })

  const asGrid = () => {
    screen.getByRole('region').style.display = 'grid'
  }

  it('빠듯한 화면에서는 글 칸이 초점을 받거나 쓰는 동안 까닭이 뜨면 드러낸다', () => {
    renderBox(BOARD)
    asGrid()
    body().focus()
    expect(scrollIntoView).toHaveBeenCalledExactlyOnceWith({ block: 'nearest' })

    write('안녕')
    expect(scrollIntoView).toHaveBeenCalledTimes(2)
    expect(scrollIntoView.mock.contexts).toEqual([body(), body()])

    write('안녕히')
    expect(scrollIntoView).toHaveBeenCalledTimes(2)
  })

  /** 세로로 스크롤하는 영역 안에 연다. resize가 영역의 크기가 바뀐 것을 알린다. */
  function renderInArea() {
    const disconnect = vi.fn()
    const observed: Element[] = []
    let resize = () => {}
    class FakeResizeObserver {
      constructor(callback: () => void) {
        resize = callback
      }
      observe = (element: Element) => observed.push(element)
      disconnect = disconnect
    }
    vi.stubGlobal('ResizeObserver', FakeResizeObserver)
    const area = document.createElement('div')
    area.style.overflowY = 'auto'
    areas.push(area)
    document.body.append(area)
    const props = { onSend: vi.fn(), onCancel: vi.fn(), onPointerClose: vi.fn(), disabled: false }
    const { unmount } = render(<ComposeBox draft={BOARD} {...props} />, { container: area })
    return { area, observed, disconnect, resize: () => resize(), unmount }
  }

  /** 글의 높이가 300인 글 칸에서 scrollTop까지 내려 두고 selected를 고른다. setHeight가 칸의 높이를 바꾼다. */
  function scrolledBody(scrollTop: number, selected: readonly [number, number]) {
    let height = 100
    Object.defineProperty(body(), 'clientHeight', { get: () => height })
    Object.defineProperty(body(), 'scrollHeight', { value: 300 })
    body().focus()
    write('가\n나\n다')
    body().scrollTop = scrollTop
    body().setSelectionRange(...selected)
    return (next: number) => {
      height = next
    }
  }

  it.each([
    ['낮아질 때 끝을 보며 쓰고 있으면 끝줄까지 내린다', 200, [5, 5], 60, 300],
    ['낮아질 때 글의 가운데에 커서가 있으면 그대로 둔다', 200, [1, 1], 60, 200],
    ['낮아질 때 글을 골라 두었으면 그대로 둔다', 200, [0, 5], 60, 200],
    ['낮아질 때 위로 올려 읽고 있으면 그대로 둔다', 40, [5, 5], 60, 40],
    ['높아질 때는 그대로 둔다', 200, [5, 5], 140, 200],
  ] as const)('글 칸이 %s', (_name, scrollTop, selected, height, expected) => {
    const { resize } = renderInArea()
    const setHeight = scrolledBody(scrollTop, selected)
    // 칸의 높이를 처음으로 안다.
    resize()
    expect(body().scrollTop).toBe(scrollTop)

    setHeight(height)
    resize()

    expect(body().scrollTop).toBe(expected)
  })

  it('까닭이 바뀌어 글 칸이 낮아질 때도 끝을 보며 쓰고 있으면 끝줄까지 내린다', () => {
    const { resize } = renderInArea()
    const setHeight = scrolledBody(200, [5, 5])
    resize()
    setHeight(60)

    writeTitle('공지')

    expect(screen.queryByText('제목을 써야 합니다.')).not.toBeInTheDocument()
    expect(body().scrollTop).toBe(300)
  })

  it('제목을 쓰는 동안 뜬 까닭은 화면을 글 칸으로 옮기지 않는다', () => {
    renderBox(BOARD)
    asGrid()
    title().focus()
    writeTitle('공지')
    expect(screen.getByText(EMPTY)).toBeInTheDocument()
    expect(scrollIntoView).not.toHaveBeenCalled()
  })

  it('쓰는 동안 영역의 크기가 바뀌면 드러내고, 초점이 없거나 칸이 닫히면 그대로 둔다', () => {
    const { area, observed, disconnect, resize, unmount } = renderInArea()
    asGrid()
    expect(observed).toEqual([area])

    resize()
    expect(scrollIntoView).not.toHaveBeenCalled()
    body().focus()
    scrollIntoView.mockClear()
    resize()
    expect(scrollIntoView).toHaveBeenCalledExactlyOnceWith({ block: 'nearest' })

    unmount()
    expect(disconnect).toHaveBeenCalledOnce()
  })

  it('그 밖의 화면에서는 스크롤하지 않는다', () => {
    renderBox(BOARD)
    body().focus()
    write('안녕')
    expect(scrollIntoView).not.toHaveBeenCalled()
  })
})
