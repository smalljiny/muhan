import { createEvent, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import { StatefulCommandInput } from '../test/StatefulCommandInput.testutil'

// 입력줄의 방향키와 Esc(web-client-command-log 스펙 §3.4, web-client-history-prefix 스펙 §3.2).

const HISTORY = ['북', '사과 버려']

function renderInput(history: readonly string[] | undefined = HISTORY) {
  const user = userEvent.setup()
  const onSubmit = vi.fn()
  const view = render(<StatefulCommandInput onSubmit={onSubmit} history={history} />)
  return { user, onSubmit, rerender: view.rerender }
}

const input = () => screen.getByRole<HTMLInputElement>('textbox')

/** 키를 누르고, 브라우저의 기본 동작이 막혔는지 돌려준다. */
function press(key: string, init: KeyboardEventInit = {}): boolean {
  const event = createEvent.keyDown(input(), { key, ...init })
  fireEvent(input(), event)
  return event.defaultPrevented
}

describe('방향키', () => {
  it('위쪽은 하나 이전, 아래쪽은 하나 다음이고 끝에서는 쓰던 글이 돌아온다', async () => {
    const { user } = renderInput(['사과 봐', '북', '사과 버려', '남'])
    await user.type(input(), '사과')

    await user.keyboard('{ArrowUp}')
    expect(input()).toHaveValue('사과 버려')
    await user.keyboard('{ArrowUp}')
    expect(input()).toHaveValue('사과 봐')
    await user.keyboard('{ArrowDown}')
    expect(input()).toHaveValue('사과 버려')
    await user.keyboard('{ArrowDown}')
    expect(input()).toHaveValue('사과')
  })

  it('더 갈 곳이 없으면 글을 그대로 두고, 위쪽만 커서가 옮겨지지 않게 막는다', async () => {
    const { user } = renderInput()
    await user.type(input(), '사과')

    expect(press('ArrowDown')).toBe(false)
    expect(input()).toHaveValue('사과')

    expect(press('ArrowUp')).toBe(true)
    expect(press('ArrowUp')).toBe(true)
    expect(press('ArrowUp')).toBe(true)
    expect(input()).toHaveValue('사과 버려')
  })

  it('맞는 명령이 없으면 글과 커서를 그대로 두고 위쪽을 막는다', async () => {
    const { user } = renderInput()
    await user.type(input(), '쓰던 글')
    input().setSelectionRange(1, 1)

    expect(press('ArrowUp')).toBe(true)

    expect(input()).toHaveValue('쓰던 글')
    expect([input().selectionStart, input().selectionEnd]).toEqual([1, 1])
  })

  it('공백뿐인 줄에서는 모든 명령을 부르고 쓰던 공백으로 돌아온다', async () => {
    const { user } = renderInput()
    await user.type(input(), '  ')

    await user.keyboard('{ArrowUp}')
    expect(input()).toHaveValue('사과 버려')
    await user.keyboard('{ArrowUp}')
    expect(input()).toHaveValue('북')
    await user.keyboard('{ArrowDown}{ArrowDown}')
    expect(input()).toHaveValue('  ')
  })

  it('끝에 공백이 있는 글은 공백까지 맞는 명령만 부른다', async () => {
    const { user } = renderInput(['늑대 봐', '늑대공격'])
    await user.type(input(), '늑대 ')

    await user.keyboard('{ArrowUp}')
    expect(input()).toHaveValue('늑대 봐')
    await user.keyboard('{ArrowDown}')
    expect(input()).toHaveValue('늑대 ')
  })

  it('기억한 명령이 없으면 위쪽을 막지 않는다', async () => {
    const { user } = renderInput([])
    await user.type(input(), '쓰던 글')

    expect(press('ArrowUp')).toBe(false)
    expect(input()).toHaveValue('쓰던 글')
  })

  it('보낼 수 없는 동안 Enter를 눌러도 불러온 글과 자리가 남는다', async () => {
    const user = userEvent.setup()
    const onSubmit = vi.fn()
    render(<StatefulCommandInput onSubmit={onSubmit} history={HISTORY} disabled />)
    await user.type(input(), '사과')

    await user.keyboard('{ArrowUp}{Enter}')
    // 보내기 버튼이 비활성이면 Enter가 폼을 제출하지 않으므로 submit도 직접 일으킨다.
    const form = input().closest('form')
    if (form === null) throw new Error('입력란이 폼 안에 없다')
    fireEvent.submit(form)
    expect(onSubmit).not.toHaveBeenCalled()
    expect(input()).toHaveValue('사과 버려')

    await user.keyboard('{ArrowDown}')
    expect(input()).toHaveValue('사과')
  })

  it('브라우저의 자동 완성 목록이 방향키를 가로채지 않게 끈다', () => {
    renderInput()
    expect(input()).toHaveAttribute('autocomplete', 'off')
  })

  it('불러온 글을 고치면 자리가 처음으로 돌아가고 고친 글이 쓰던 글이 된다', async () => {
    const { user } = renderInput(['북', '북동 봐'])
    await user.click(input())
    await user.keyboard('{ArrowUp}{ArrowUp}동')
    expect(input()).toHaveValue('북동')

    await user.keyboard('{ArrowDown}')
    expect(input()).toHaveValue('북동')
    await user.keyboard('{ArrowUp}')
    expect(input()).toHaveValue('북동 봐')
    await user.keyboard('{ArrowDown}')
    expect(input()).toHaveValue('북동')
  })

  it('불러온 글을 보내면 자리가 처음으로 돌아간다', async () => {
    const { user, onSubmit } = renderInput()
    await user.click(input())

    await user.keyboard('{ArrowUp}{ArrowUp}{Enter}')
    expect(onSubmit).toHaveBeenCalledExactlyOnceWith('북')
    expect(input()).toHaveValue('')

    await user.keyboard('{ArrowUp}')
    expect(input()).toHaveValue('사과 버려')
  })

  it('커서를 글 끝에 둔다', async () => {
    const { user } = renderInput()
    await user.type(input(), '사과')
    input().setSelectionRange(0, 0)

    await user.keyboard('{ArrowUp}')
    expect(input().selectionStart).toBe('사과 버려'.length)
    expect(input().selectionEnd).toBe('사과 버려'.length)
    await user.keyboard('{ArrowDown}')
    expect(input().selectionStart).toBe('사과'.length)
  })

  it('쓰던 글과 같은 명령뿐이면 커서를 옮기지 않는다', async () => {
    const { user } = renderInput()
    await user.type(input(), '사과 버려')
    input().setSelectionRange(0, 0)

    expect(press('ArrowUp')).toBe(true)

    expect(input()).toHaveValue('사과 버려')
    expect(input().selectionStart).toBe(0)
  })

  it('보이던 글과 같은 명령을 불러와도 커서를 글 끝에 둔다', async () => {
    const { user } = renderInput(['북', '북'])
    await user.click(input())
    await user.keyboard('{ArrowUp}')
    input().setSelectionRange(0, 0)

    await user.keyboard('{ArrowUp}')

    expect(input()).toHaveValue('북')
    expect(input().selectionStart).toBe(1)
  })

  it('글 가운데를 고치면 커서를 옮기지 않는다', async () => {
    const { user } = renderInput()
    await user.click(input())
    await user.keyboard('{ArrowUp}')

    await user.type(input(), '큰', { initialSelectionStart: 0, initialSelectionEnd: 0 })

    expect(input()).toHaveValue('큰사과 버려')
    expect(input().selectionStart).toBe(1)
  })

  it('이전 명령을 받지 않으면 이미 불러온 글도 그대로 둔다', async () => {
    const { user, rerender } = renderInput()
    await user.type(input(), '사과')
    await user.keyboard('{ArrowUp}')

    // 불러온 사이에 글쓰기가 시작되면 App이 history를 넘기지 않는다.
    rerender(<StatefulCommandInput onSubmit={vi.fn()} />)

    expect(press('ArrowUp')).toBe(false)
    expect(press('ArrowDown')).toBe(false)
    expect(input()).toHaveValue('사과 버려')
  })
})

describe('Esc', () => {
  it('글을 비우고 자리를 처음으로 돌린다', async () => {
    const { user } = renderInput()
    await user.click(input())
    await user.keyboard('{ArrowUp}{ArrowUp}{Escape}')
    expect(input()).toHaveValue('')

    await user.keyboard('{ArrowDown}')
    expect(input()).toHaveValue('')
    await user.keyboard('{ArrowUp}')
    expect(input()).toHaveValue('사과 버려')
  })

  it('이전 명령을 받지 않아도 비운다', async () => {
    const user = userEvent.setup()
    render(<StatefulCommandInput onSubmit={vi.fn()} allowEmpty />)

    await user.type(input(), '편지 한 줄{Escape}')

    expect(input()).toHaveValue('')
  })

  it('비어 있으면 키를 막지 않고 문서까지 보낸다', () => {
    renderInput()
    const onDocumentKeyDown = vi.fn()
    document.addEventListener('keydown', onDocumentKeyDown, { once: true })

    expect(press('Escape')).toBe(false)

    expect(onDocumentKeyDown).toHaveBeenCalledTimes(1)
  })
})

describe('처리하지 않는 키', () => {
  const KEYS = ['ArrowUp', 'ArrowDown', 'Escape']
  const IGNORED: readonly [string, KeyboardEventInit][] = [
    ['isComposing', { isComposing: true }],
    ['keyCode 229', { keyCode: 229 }],
    ['Shift', { shiftKey: true }],
    ['Ctrl', { ctrlKey: true }],
    ['Alt', { altKey: true }],
    ['Meta', { metaKey: true }],
  ]

  it.each(IGNORED)('%s: 방향키와 Esc가 글을 바꾸지 않고 막히지도 않는다', (_name, init) => {
    renderInput()
    // 위아래 어느 쪽으로도 갈 곳이 있는 자리에서 본다.
    press('ArrowUp')
    expect(input()).toHaveValue('사과 버려')

    for (const key of KEYS) {
      expect(press(key, init)).toBe(false)
      expect(input()).toHaveValue('사과 버려')
    }
  })

  it('Enter의 keydown을 막지 않고 폼 제출로 한 번만 보낸다', async () => {
    const { user, onSubmit } = renderInput()
    await user.type(input(), '북')

    expect(press('Enter')).toBe(false)
    expect(press('Enter', { isComposing: true })).toBe(false)
    expect(onSubmit).not.toHaveBeenCalled()

    await user.keyboard('{Enter}')
    expect(onSubmit).toHaveBeenCalledExactlyOnceWith('북')
  })
})
