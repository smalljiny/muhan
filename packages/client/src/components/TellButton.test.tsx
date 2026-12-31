import { fireEvent, render, screen } from '@testing-library/react'
import { StrictMode } from 'react'
import { describe, expect, it, vi } from 'vitest'

import type { TellSuggestion } from '../commandLine/suggestions'
import { alignClocks } from '../test/alignedClock.testutil'
import { button, enterAt, tapAt } from '../test/suggestionBar.testutil'
import { TellButton, type TellButtonProps } from './TellButton'

// 막 온 이야기 버튼. 규칙은 추천 줄(SuggestionBar.arrival.test.tsx)과 같다.

const tellTo = (name: string, text = `${name} 안녕 이야기`): TellSuggestion => ({
  kind: 'run',
  label: `${name}에게 이야기`,
  text,
  chat: false,
  tell: true,
})
const TAI = tellTo('타이')
const NARAE = tellTo('나래')

function renderButton(first: Partial<TellButtonProps> = {}) {
  const onRun = vi.fn<TellButtonProps['onRun']>()
  let props: TellButtonProps = {
    suggestion: TAI,
    text: '타이 안녕',
    onRun,
    disabled: false,
    ...first,
  }
  const { rerender } = render(<TellButton {...props} />, { wrapper: StrictMode })
  return {
    sent: () => onRun.mock.calls.map(([text]) => text),
    updateAt: (ms: number, next: Partial<TellButtonProps>) => {
      vi.setSystemTime(ms)
      props = { ...props, ...next }
      rerender(<TellButton {...props} />)
    },
  }
}

alignClocks(0)

describe('TellButton', () => {
  it('처음부터 있던 버튼은 바로 보낸다', () => {
    const { sent } = renderButton()
    tapAt(1, '타이에게 이야기')
    expect(sent()).toEqual(['타이 안녕 이야기'])
  })

  it.each([
    ['글은 그대로인데 나타난', null],
    ['글은 그대로인데 대상이 바뀐', NARAE],
  ])('%s 버튼은 699ms까지 보내지 않고 700ms 뒤에는 보낸다', (_name, before) => {
    const { sent, updateAt } = renderButton({ suggestion: before })
    updateAt(5000, { suggestion: TAI })

    // 그리기 전에 일어난 누름도 막는다.
    tapAt(4900, '타이에게 이야기')
    tapAt(5699, '타이에게 이야기')
    expect(sent()).toEqual([])

    tapAt(5699 + 700, '타이에게 이야기')
    expect(sent()).toEqual(['타이 안녕 이야기'])
  })

  it('쉬지 않고 두드리면 계속 막는다', () => {
    const { sent, updateAt } = renderButton({ suggestion: null })
    updateAt(5000, { suggestion: TAI })

    for (const ms of [5100, 5600, 6100, 6799]) tapAt(ms, '타이에게 이야기')
    expect(sent()).toEqual([])
  })

  it('키보드로 누른 것도 막는다', async () => {
    const { sent, updateAt } = renderButton({ suggestion: null })
    updateAt(5000, { suggestion: TAI })
    await enterAt(5699, '타이에게 이야기')
    expect(sent()).toEqual([])
  })

  it('사라졌다가 돌아온 같은 대상도 막 온 것이다', () => {
    const { sent, updateAt } = renderButton()
    updateAt(5000, { suggestion: null })
    updateAt(5100, { suggestion: TAI })
    tapAt(5200, '타이에게 이야기')
    expect(sent()).toEqual([])
  })

  it('글을 고쳐 나타난 버튼은 바로 보낸다', () => {
    const { sent, updateAt } = renderButton({ suggestion: null, text: '타이 ' })
    updateAt(5000, { suggestion: TAI, text: '타이 안녕' })
    tapAt(5001, '타이에게 이야기')
    expect(sent()).toEqual(['타이 안녕 이야기'])
  })

  it('누르는 동안 대상이 바뀌면 다른 버튼이라 그 누름을 이어받지 않는다', () => {
    const { updateAt } = renderButton({ suggestion: NARAE })
    const pressed = button('나래에게 이야기')
    updateAt(5000, { suggestion: TAI })
    expect(button('타이에게 이야기')).not.toBe(pressed)
    expect(pressed).not.toBeInTheDocument()
  })

  it('이어 누른 click은 보내지 않고, 미연결이면 못 쓰며, 입력란의 초점을 가져가지 않는다', () => {
    const { sent, updateAt } = renderButton()
    tapAt(1, '타이에게 이야기', 2)
    expect(sent()).toEqual([])

    // 거짓이면 기본 동작이 막혀 입력란의 초점이 남는다.
    expect(fireEvent.mouseDown(button('타이에게 이야기'))).toBe(false)

    updateAt(2, { disabled: true })
    expect(button('타이에게 이야기')).toBeDisabled()
  })

  it('이야기 추천이 없으면 아무것도 그리지 않는다', () => {
    renderButton({ suggestion: null })
    expect(screen.queryByRole('button')).toBeNull()
  })
})
