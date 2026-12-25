import { fireEvent, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { emit } from './test/appHarness.testutil'
import { input, renderWith } from './test/optionsTable.testutil'

// 방 말하기로 나가는 줄이면 보내는 버튼이 `말하기`가 된다(say-line-send-label 스펙 §3.2). 색과 크기는
// e2e/sayLabel.spec.ts가 본다.

const FORGE = { type: 'forge:composing', variant: 'forge', classBarred: false }

const write = (text: string) => fireEvent.change(input(), { target: { value: text } })

/** 입력란 옆의 보내는 버튼. 이름이 바뀌므로 이름으로 찾지 않는다. */
function sendButton(): HTMLButtonElement {
  const button = input().closest('form')?.querySelector('button')
  if (button == null) throw new Error('보내는 버튼이 없다')
  return button
}

describe('App 말하기로 나가는 줄의 보내는 버튼', () => {
  it('끝 공백을 치면 `말하기`가 되고 지우면 `보내기`로 돌아온다', async () => {
    const { user } = renderWith()
    const button = sendButton()
    const plainClass = button.className
    expect(button).toHaveAccessibleName('보내기')

    await user.type(input(), '북')
    expect(button).toHaveAccessibleName('보내기')

    await user.type(input(), ' ')
    expect(button).toHaveAccessibleName('말하기')
    expect(button.className).not.toBe(plainClass)
    expect(sendButton()).toBe(button)

    await user.type(input(), '{Backspace}')
    expect(button).toHaveAccessibleName('보내기')
    expect(button.className).toBe(plainClass)
    expect(sendButton()).toBe(button)
  })

  it('버튼에 초점이 있는 동안 이름이 바뀌어도 초점을 잃지 않는다', () => {
    renderWith()
    sendButton().focus()

    write('안녕.')

    expect(screen.getByRole('button', { name: '말하기' })).toHaveFocus()
  })

  it('줄임말이 가로채는 줄은 `보내기`이고, 표가 바뀌면 따라 바뀐다', () => {
    const { socket } = renderWith({
      type: 'alias:table',
      reason: 'sync',
      entries: [{ name: '말', body: '북' }],
    })
    write('안녕.')
    expect(sendButton()).toHaveAccessibleName('보내기')

    emit(socket, { type: 'alias:table', reason: 'sync', entries: [] })
    expect(sendButton()).toHaveAccessibleName('말하기')
  })

  it('한 줄씩 답하는 대화 중에는 `보내기`다', () => {
    const { socket } = renderWith()
    write('안녕.')
    expect(sendButton()).toHaveAccessibleName('말하기')

    emit(socket, FORGE)

    expect(input()).toHaveValue('안녕.')
    expect(sendButton()).toHaveAccessibleName('보내기')
  })

  it('편지를 쓰는 동안에는 `보내기`이고, 그만두면 치던 줄과 함께 `말하기`가 돌아온다', async () => {
    const { user, socket } = renderWith()
    write('안녕.')

    emit(socket, { type: 'mail:composing', recipient: '철수' })
    await user.type(screen.getByRole('textbox', { name: '내용' }), '안녕.')
    expect(screen.getByRole('button', { name: '보내기' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '말하기' })).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: '그만두기' }))
    expect(input()).toHaveValue('안녕.')
    expect(sendButton()).toHaveAccessibleName('말하기')
  })

  it('이름 버튼으로 채운 직후에는 `보내기`이고, 고치면 줄을 따른다', async () => {
    const { user } = renderWith()

    await user.click(
      within(screen.getByRole('group', { name: '이어 쓸 말' })).getByRole('button', {
        name: '들쥐',
      }),
    )
    expect(input()).toHaveValue('들쥐 ')
    expect(sendButton()).toHaveAccessibleName('보내기')

    await user.type(input(), '{Backspace}')
    expect(sendButton()).toHaveAccessibleName('보내기')
    await user.type(input(), ' ')
    expect(input()).toHaveValue('들쥐 ')
    expect(sendButton()).toHaveAccessibleName('말하기')
  })

  it.each([
    ['북 ', '북'],
    ['안녕 말', '안녕'],
  ])('`%s`을 `말하기`로 누르거나 Enter로 보내면 같은 말하기 명령이 나간다', async (line, said) => {
    const { user, frames } = renderWith()
    const say = { type: 'chat:message', channel: 'say', text: said }

    write(line)
    await user.click(screen.getByRole('button', { name: '말하기' }))
    expect(frames()).toEqual([say])
    expect(input()).toHaveValue('')
    expect(sendButton()).toHaveAccessibleName('보내기')

    write(line)
    await user.type(input(), '{Enter}')
    expect(frames()).toEqual([say, say])
  })
})
