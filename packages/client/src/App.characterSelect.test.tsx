import { act, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { PROTOCOL_VERSION, type CharacterSummary } from 'shared/protocol'
import { describe, expect, it, vi } from 'vitest'

import { App } from './App'
import { emit, makeFakeSocket, sentFramesOfType } from './test/appHarness.testutil'
import type { SocketLike } from './transport/wsClient'

// 캐릭터를 고르고 지우는 화면(character-create-screen 스펙 §3.4).

const TITLE = '누구로 들어가시겠습니까?'
const FULL_NOTE = '캐릭터는 다섯까지 만들 수 있습니다.'
const REJECTED = { type: 'error', code: 'rule_rejected', message: '안 됩니다.' }

const character = (
  characterId: string,
  name: string,
  rest: Partial<CharacterSummary> = {},
): CharacterSummary => ({ characterId, name, class: 4, race: 5, level: 72, ...rest })

const GARAM = character('c1', '가람')
const NARAE = character('c2', '나래', { class: 5, race: 2, level: 18 })
const FIVE = [GARAM, NARAE, ...['다온', '라온', '마루'].map((name) => character(name, name))]

const PROMPT = {
  type: 'session:prompt',
  promptId: 'session:select-character',
  kind: 'selectCharacter',
  options: [
    { value: 'create-7', label: '새 캐릭터 생성' },
    { value: 'delete-7', label: '캐릭터 삭제' },
  ],
}
const listOf = (characters: readonly CharacterSummary[]) => ({
  type: 'session:characterList',
  characters,
})

function renderSelect(characters: readonly CharacterSummary[] = [GARAM, NARAE]) {
  const user = userEvent.setup()
  const send = vi.fn<(data: string) => void>()
  const socket: SocketLike = { ...makeFakeSocket(), send }
  render(<App socketFactory={() => socket} />)
  act(() => socket.onopen?.(new Event('open')))
  emit(socket, { type: 'system:hello', protocolVersion: PROTOCOL_VERSION })
  emit(socket, listOf(characters))
  emit(socket, PROMPT)
  const sent = (type: string) => sentFramesOfType(send, type)
  return { user, socket, send, sent }
}

const title = () => screen.getByRole('heading', { name: TITLE })
const enterButton = (name: string) =>
  screen.getByRole('button', { name: new RegExp(`^${name} Lv`) })
const openButton = (name: string) => screen.getByRole('button', { name: `${name} 삭제` })
const createButton = () => screen.getByRole('button', { name: '새 캐릭터 만들기' })
const confirmInput = () => screen.getByRole('textbox')
const deleteButton = () => screen.getByRole('button', { name: '삭제' })
const cancelButton = () => screen.getByRole('button', { name: '그만두기' })

describe('캐릭터 선택: 목록', () => {
  it('한 줄에 이름, 레벨, 직업과 칭호, 종족이 글로 있고 들어가는 버튼의 이름에 캐릭터의 이름이 있다', () => {
    renderSelect()

    expect(title()).toBeInTheDocument()
    expect(enterButton('가람')).toHaveAccessibleName('가람 Lv.72 검사 · 검성 인간족')
    expect(enterButton('나래')).toHaveAccessibleName('나래 Lv.18 도술사 · 도제자 용신족')
  })

  it('들어가는 버튼과 삭제 버튼은 같은 줄의 형제다', () => {
    renderSelect()

    const [row] = within(screen.getByRole('list', { name: '캐릭터 목록' })).getAllByRole('listitem')
    expect(within(row!).getAllByRole('button')).toEqual([enterButton('가람'), openButton('가람')])
    expect(openButton('가람').parentElement).toBe(enterButton('가람').parentElement)
  })

  it('칭호가 없는 직업은 직업만 적는다', () => {
    renderSelect([character('c1', '가람', { class: 0 })])

    expect(enterButton('가람')).toHaveAccessibleName('가람 Lv.72 제작 인간족')
  })

  it('하나도 없으면 없다고 알리고 만들 수 있다', () => {
    renderSelect([])

    expect(title()).toBeInTheDocument()
    expect(screen.getByText('아직 캐릭터가 없습니다.')).toBeInTheDocument()
    expect(screen.queryByRole('list', { name: '캐릭터 목록' })).not.toBeInTheDocument()
    expect(createButton()).toBeEnabled()
    expect(screen.queryByText(FULL_NOTE)).not.toBeInTheDocument()
  })

  it('하나면 한 줄이고 만들 수 있다', () => {
    renderSelect([GARAM])

    expect(screen.getAllByRole('listitem')).toHaveLength(1)
    expect(screen.queryByText('아직 캐릭터가 없습니다.')).not.toBeInTheDocument()
    expect(createButton()).toBeEnabled()
    expect(screen.queryByText(FULL_NOTE)).not.toBeInTheDocument()
  })

  it('넷이면 만들 수 있고, 다섯이면 만들 수 없으며 까닭을 보인다', () => {
    const { socket } = renderSelect(FIVE.slice(0, 4))
    expect(createButton()).toBeEnabled()

    emit(socket, listOf(FIVE))

    expect(screen.getAllByRole('listitem')).toHaveLength(5)
    expect(createButton()).toBeDisabled()
    expect(createButton()).toHaveAccessibleDescription(FULL_NOTE)
    expect(enterButton('마루')).toBeEnabled()
  })
})

describe('캐릭터 선택: 들어가기와 만들기', () => {
  it('이어서 두 번 눌러도 들어가는 명령은 하나이고, 거부되면 다시 누를 수 있다', async () => {
    const { user, socket, sent } = renderSelect()

    await user.dblClick(enterButton('나래'))
    await user.click(enterButton('나래'))
    await user.click(enterButton('가람'))
    expect(sent('session:selectCharacter')).toEqual([
      { type: 'session:selectCharacter', characterId: 'c2' },
    ])
    expect(enterButton('나래')).toHaveAttribute('aria-disabled', 'true')

    emit(socket, REJECTED)
    expect(enterButton('나래')).not.toHaveAttribute('aria-disabled')
    await user.click(enterButton('나래'))
    expect(sent('session:selectCharacter')).toHaveLength(2)
  })

  it('답이 곧바로 와도 더블클릭의 둘째 click은 보내지 않는다', () => {
    const { socket, sent } = renderSelect()

    fireEvent.click(enterButton('가람'), { detail: 1 })
    emit(socket, REJECTED)
    fireEvent.click(enterButton('가람'), { detail: 2 })

    expect(sent('session:selectCharacter')).toHaveLength(1)
  })

  it('누르고 있는 Enter가 거듭 내는 click을 막는다', () => {
    renderSelect()

    for (const button of [enterButton('가람'), openButton('가람'), createButton()]) {
      expect(fireEvent.keyDown(button, { key: 'Enter' })).toBe(true)
      expect(fireEvent.keyDown(button, { key: 'Enter', repeat: true })).toBe(false)
    }
  })

  it('새 캐릭터 만들기는 서버에 알리지 않고, 옛 선택지는 보이지 않는다', async () => {
    const { user, send } = renderSelect()
    const before = send.mock.calls.length
    expect(screen.queryByRole('button', { name: '새 캐릭터 생성' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '캐릭터 삭제' })).not.toBeInTheDocument()

    await user.dblClick(createButton())

    expect(screen.getByRole('heading', { name: '새 캐릭터' })).toBeInTheDocument()
    expect(send).toHaveBeenCalledTimes(before)
  })

  it('연결되지 않은 동안 들어가기와 삭제가 눌리지 않는다. 만들기 화면은 열 수 있다', async () => {
    const { user, socket, sent } = renderSelect()
    await user.click(openButton('가람'))
    await user.type(confirmInput(), '찐짜로')
    expect(deleteButton()).toBeEnabled()

    act(() => socket.onclose?.(new CloseEvent('close')))

    expect(enterButton('가람')).toBeDisabled()
    expect(openButton('나래')).toHaveAttribute('aria-disabled', 'true')
    expect(createButton()).toBeEnabled()
    expect(deleteButton()).toBeDisabled()
    await user.type(confirmInput(), '{Enter}')
    expect(sent('session:deleteCharacter')).toEqual([])

    // 막힌 동안 그만두어도 초점을 잃지 않는다.
    await user.click(openButton('나래'))
    expect(confirmInput()).toHaveAccessibleName(/^가람을/)
    await user.click(cancelButton())
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
    expect(openButton('가람')).toHaveFocus()
  })
})

describe('캐릭터 선택: 삭제', () => {
  it('확인 칸은 그 줄에 열려 무엇을 칠지 알리고 초점이 입력칸으로 간다', async () => {
    const { user } = renderSelect()
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()

    await user.click(openButton('가람'))

    expect(confirmInput()).toHaveFocus()
    expect(confirmInput()).toHaveAccessibleName(
      '가람을 지우면 되돌릴 수 없습니다. 지우려면 찐짜로를 입력하세요.',
    )
    expect(openButton('가람')).toHaveAttribute('aria-expanded', 'true')
    expect(openButton('가람').closest('li')).toContainElement(confirmInput())
  })

  it('다른 줄의 삭제를 누르면 앞의 칸은 닫히고 쓴 글도 버린다', async () => {
    const { user } = renderSelect()
    await user.click(openButton('가람'))
    await user.type(confirmInput(), '찐짜로')

    await user.click(openButton('나래'))

    expect(confirmInput()).toHaveFocus()
    expect(confirmInput()).toHaveValue('')
    expect(confirmInput()).toHaveAccessibleName(/^나래를 지우면/)
    expect(openButton('가람')).toHaveAttribute('aria-expanded', 'false')
  })

  it.each(['', '찐짜', '진짜로', '찐짜로 ', ' 찐짜로'])(
    '글이 `%s`이면 삭제가 눌리지 않고 Enter로도 보내지 않는다',
    async (text) => {
      const { user, sent } = renderSelect()
      await user.click(openButton('가람'))
      fireEvent.change(confirmInput(), { target: { value: text } })

      expect(deleteButton()).toBeDisabled()
      await user.type(confirmInput(), '{Enter}')

      expect(sent('session:deleteCharacter')).toEqual([])
    },
  )

  it('찐짜로를 넣으면 한 번만 보내고, 답이 올 때까지 다시 눌리지 않는다', async () => {
    const { user, sent } = renderSelect()
    await user.click(openButton('나래'))
    await user.type(confirmInput(), '찐짜로')

    await user.dblClick(deleteButton())
    await user.type(confirmInput(), '{Enter}')
    await user.click(enterButton('가람'))
    await user.click(createButton())
    await user.click(cancelButton())
    await user.keyboard('{Escape}')
    await user.click(openButton('가람'))

    expect(sent('session:deleteCharacter')).toEqual([
      { type: 'session:deleteCharacter', characterId: 'c2', confirm: '찐짜로' },
    ])
    expect(sent('session:selectCharacter')).toEqual([])
    expect(sent('session:reply')).toEqual([])
    expect(title()).toBeInTheDocument()
    expect(deleteButton()).toHaveAttribute('aria-disabled', 'true')
    expect(confirmInput()).toHaveAccessibleName(/^나래를/)
  })

  it.each([
    ['상관 키가 없는', REJECTED],
    ['상관 키가 있는', { ...REJECTED, code: 'unauthorized', correlationId: 'x' }],
  ])('%s 오류로 거부되면 칸이 열린 채로 다시 누를 수 있다', async (_name, error) => {
    const { user, socket, sent } = renderSelect()
    await user.click(openButton('가람'))
    await user.type(confirmInput(), '찐짜로{Enter}')
    expect(sent('session:deleteCharacter')).toHaveLength(1)

    emit(socket, error)

    expect(confirmInput()).toHaveValue('찐짜로')
    expect(screen.getByRole('alert')).toHaveTextContent('안 됩니다.')
    await user.click(deleteButton())
    expect(sent('session:deleteCharacter')).toHaveLength(2)
  })

  it('지운 뒤에는 줄이 사라지고 초점이 제목으로 간다', async () => {
    const { user, socket } = renderSelect()
    await user.click(openButton('가람'))
    await user.type(confirmInput(), '찐짜로{Enter}')

    emit(socket, listOf([NARAE]))

    expect(screen.queryByText('가람')).not.toBeInTheDocument()
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
    expect(title()).toHaveFocus()
    expect(enterButton('나래')).not.toHaveAttribute('aria-disabled')
  })

  it('마지막 하나를 지워도 초점이 제목으로 간다', async () => {
    const { user, socket } = renderSelect([GARAM])
    await user.click(openButton('가람'))
    await user.type(confirmInput(), '찐짜로{Enter}')

    emit(socket, listOf([]))

    expect(screen.getByText('아직 캐릭터가 없습니다.')).toBeInTheDocument()
    expect(title()).toHaveFocus()
  })

  it.each([
    ['그만두기', () => fireEvent.click(cancelButton())],
    ['Esc', () => fireEvent.keyDown(confirmInput(), { key: 'Escape' })],
  ])('%s로 닫으면 초점이 그 줄의 삭제 버튼으로 돌아간다', async (_name, close) => {
    const { user, sent } = renderSelect()
    await user.click(openButton('나래'))
    await user.type(confirmInput(), '찐짜로')

    close()

    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
    expect(openButton('나래')).toHaveFocus()
    expect(sent('session:deleteCharacter')).toEqual([])
  })

  it('한글을 조합하는 중에 누른 Enter로 보내지 않고 Esc로 닫지 않는다', async () => {
    const { user } = renderSelect()
    await user.click(openButton('가람'))
    await user.type(confirmInput(), '찐짜로')

    for (const composing of [{ isComposing: true }, { keyCode: 229 }]) {
      // 막지 않은 Enter는 브라우저가 폼 제출로 잇는다.
      expect(fireEvent.keyDown(confirmInput(), { key: 'Enter', ...composing })).toBe(false)
      fireEvent.keyDown(confirmInput(), { key: 'Escape', ...composing })
    }

    expect(confirmInput()).toHaveValue('찐짜로')
    expect(fireEvent.keyDown(confirmInput(), { key: 'Enter' })).toBe(true)
  })
})
