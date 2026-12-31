import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { AliasEntry } from 'shared/protocol'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { App } from './App'
import { driveToEntered, emit, makeFakeSocket } from './test/appHarness.testutil'
import { inventorySnapshotEvent, makeItemView } from './test/inventoryFixtures.testutil'
import { noticeTexts } from './test/noticeRows.testutil'
import { makeRoom, roomEvent } from './test/roomFixtures.testutil'
import { invincibleStats, statsEvent } from './test/statsFixtures.testutil'
import { stubViewport } from './test/viewport.testutil'
import type { SocketLike } from './transport/wsClient'

// 입력줄 위의 추천 버튼(web-client-suggestions 스펙 §3.2·§3.3) — 이름은 입력줄을 채우고, 동작은 같은 글을 친 것과
// 같은지 본다. 어떤 추천이 나오는지는 suggestions.test.ts가, 줄의 모양은 SuggestionBar.test.tsx가 본다.

const PHONE = 390
const DESKTOP = 1440

const ROOM = makeRoom({
  creatures: [
    { instanceId: 'm1', name: '늙은 해적', level: 3, unkillable: false },
    { instanceId: 'm2', name: '늙은 해적', level: 3, unkillable: false },
  ],
  occupants: [
    { characterId: 'c1', name: '용사' },
    { characterId: 'c2', name: '타이' },
  ],
  items: [],
  trainingClass: 1,
})

beforeEach(() => {
  stubViewport(DESKTOP)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

function renderInRoom(entries: AliasEntry[] = []) {
  const user = userEvent.setup()
  const send = vi.fn<(data: string) => void>()
  const socket: SocketLike = { ...makeFakeSocket(), send }
  render(<App socketFactory={() => socket} />)
  driveToEntered(socket)
  emit(socket, { type: 'alias:table', reason: 'sync', entries })
  emit(socket, inventorySnapshotEvent('entry', [makeItemView({ id: 'o1', name: '단검' })]))
  emit(socket, statsEvent(invincibleStats()))
  emit(socket, roomEvent(ROOM))
  send.mockClear()
  const frames = () => send.mock.calls.map(([data]) => JSON.parse(data) as unknown)
  return { user, socket, frames }
}

const input = () => screen.getByRole<HTMLInputElement>('textbox', { name: '명령' })
const bar = () => screen.getByRole('group', { name: '이어 쓸 말' })
const button = (name: string) => within(bar()).getByRole('button', { name })
const labels = () =>
  within(bar())
    .getAllByRole('button')
    .map((it) => it.textContent)
const commandTexts = () =>
  [...screen.getByRole('log', { name: '기록' }).querySelectorAll('[data-command] code')].map(
    (code) => code.textContent,
  )
const write = (text: string) => fireEvent.change(input(), { target: { value: text } })
const disconnect = (socket: SocketLike) => act(() => socket.onclose?.(new CloseEvent('close')))

describe('App 이름 버튼', () => {
  it.each([DESKTOP, PHONE])('폭 %i: 부름말을 채우고 커서와 초점을 끝에 둔다', async (width) => {
    stubViewport(width)
    const { user, frames } = renderInRoom()

    await user.click(button('늙은 해적 2'))

    expect(input()).toHaveValue('늙은 2 ')
    expect(input()).toHaveFocus()
    expect([input().selectionStart, input().selectionEnd]).toEqual([5, 5])
    expect(frames()).toEqual([])
    expect(commandTexts()).toEqual([])
    // 좁은 화면의 `주문`은 메뉴에 있다.
    expect(labels()).toEqual(['도망', ...(width === PHONE ? [] : ['주문']), '공격', '봐'])
  })

  it('같은 이름을 다시 눌러도 초점과 커서를 끝에 둔다', async () => {
    const { user } = renderInRoom()
    write('도망수')
    await user.click(button('도망수치'))
    write('도망수')
    act(() => input().setSelectionRange(0, 0))

    await user.click(button('도망수치'))

    expect(input()).toHaveFocus()
    expect(input().selectionStart).toBe('도망수치 '.length)
  })

  it('이어서 글자를 치면 채운 글 뒤에 붙는다', async () => {
    const { user } = renderInRoom()

    await user.click(button('타이'))
    await user.keyboard('안녕')

    expect(input()).toHaveValue('타이 안녕')
  })

  // 끝이 공백인 줄은 말하기라, 그대로 보내면 고른 이름을 방에 말한다.
  it('채운 글을 고치지 않고 보내면 보내지 않고 글을 둔다', async () => {
    const { user, frames } = renderInRoom()

    await user.click(button('늙은 해적'))
    await user.keyboard('{Enter}')
    await user.click(screen.getByRole('button', { name: '보내기' }))

    expect(frames()).toEqual([])
    expect(commandTexts()).toEqual([])
    expect(input()).toHaveValue('늙은 ')
    expect(labels()).toEqual(['도망', '주문', '공격', '봐'])
  })

  it('이전 명령을 불렀다가 채운 글로 돌아와도 보내지 않는다', async () => {
    const { user, frames } = renderInRoom()
    await user.type(input(), '늙은 봐{Enter}')
    await user.click(button('늙은 해적'))

    await user.keyboard('{ArrowUp}')
    expect(input()).toHaveValue('늙은 봐')
    await user.keyboard('{ArrowDown}{Enter}')

    expect(input()).toHaveValue('늙은 ')
    expect(frames()).toHaveLength(1)
  })

  it('채운 글을 고치면 보낸다', async () => {
    const { user, frames } = renderInRoom()

    await user.click(button('늙은 해적'))
    await user.keyboard('봐{Enter}')

    expect(frames()).toHaveLength(1)
    expect(commandTexts()).toEqual(['늙은 봐'])
    expect(input()).toHaveValue('')
  })

  it('끝에 공백을 직접 친 줄은 원작처럼 말한다', async () => {
    const { user, frames } = renderInRoom()

    await user.type(input(), '늙은 {Enter}')

    expect(frames()).toEqual([{ type: 'chat:message', channel: 'say', text: '늙은' }])
  })
})

/** 같은 화면에서 한 일이 남긴 프레임과 명령 줄. */
async function traceOf(act: (user: ReturnType<typeof renderInRoom>['user']) => Promise<void>) {
  const { user, frames } = renderInRoom()
  await act(user)
  const trace = { frames: frames(), commands: commandTexts() }
  cleanup()
  return trace
}

describe('App 동작 버튼', () => {
  it.each([
    ['', '봐', '봐'],
    ['', '소지품', '소지품'],
    ['늙은 2 ', '공격', '늙은 2 공격'],
    ['타이', '따라', '타이 따라'],
    ['단검 버', '버려', '단검 버려'],
    ['도망수치 70', '70 설정', '도망수치 70 설정'],
    [' 다들 안녕하세요 ', '말', '다들 안녕하세요 말'],
    ['다들 안녕하세요', '잡담', '다들 안녕하세요 잡담'],
    ['타이 어디 가요', '타이에게 이야기', '타이 어디 가요 이야기'],
  ])('%j에서 %s: %s을(를) 친 것과 프레임과 명령 줄이 같다', async (written, label, text) => {
    const typed = await traceOf((user) => user.type(input(), `${text}{Enter}`))
    expect(typed.frames).toHaveLength(1)
    expect(typed.commands).toEqual([text])

    const pressed = await traceOf(async (user) => {
      write(written)
      await user.click(button(label))
      expect(input()).toHaveValue('')
      await user.click(input())
      await user.keyboard('{ArrowUp}')
      expect(input()).toHaveValue(text)
    })

    expect(pressed).toEqual(typed)
  })

  it.each([
    ['말', { type: 'chat:message', channel: 'say', text: '안녕 여러분' }],
    ['잡담', { type: 'chat:global', channel: 'broadcast', text: '안녕 여러분' }],
  ])('%s은(는) 자기 채팅 프레임을 보낸다', async (label, frame) => {
    const { user, frames } = renderInRoom()
    write('안녕 여러분')

    await user.click(button(label))

    expect(frames()).toEqual([frame])
  })

  it('이야기는 그 사람에게 보낸다', async () => {
    const { user, frames } = renderInRoom()
    await user.click(button('타이'))
    await user.keyboard('안녕')

    await user.click(button('타이에게 이야기'))

    expect(frames()).toEqual([{ type: 'chat:tell', target: '타이', text: '안녕' }])
  })

  it('이름으로 시작하는 문장도 말을 누르면 이름까지 방에 말한다', async () => {
    const { user, frames } = renderInRoom()
    write('타이 안녕')
    expect(labels()).toEqual(['도망', '주문', '타이에게 이야기', '말', '잡담'])

    await user.click(button('말'))

    expect(frames()).toEqual([{ type: 'chat:message', channel: 'say', text: '타이 안녕' }])
  })

  it('상한을 넘어 거부된 말도 입력줄을 비우고 위쪽 방향키로 돌아온다', async () => {
    const { user, frames } = renderInRoom()
    const long = '가'.repeat(600)
    write(long)

    await user.click(button('말'))

    expect(frames()).toEqual([])
    expect(noticeTexts()).toEqual(['너무 깁니다.'])
    expect(input()).toHaveValue('')
    await user.keyboard('{ArrowUp}')
    expect(input()).toHaveValue(`${long} 말`)
  })

  it('불러온 명령에서 눌러도 불러온 자리를 지운다', async () => {
    const { user } = renderInRoom()
    await user.type(input(), '타이{Enter}{ArrowUp}')
    expect(input()).toHaveValue('타이')
    await user.click(button('따라'))

    // 자리가 남아 있으면 그 다음 명령인 `타이 따라`가 나온다.
    await user.keyboard('{ArrowDown}')

    expect(input()).toHaveValue('')
  })

  it('이름을 두 번 눌러도 같은 자리에 온 동작은 나가지 않는다', () => {
    const { frames } = renderInRoom()
    write('늙')
    fireEvent.click(button('늙은 해적'), { detail: 1 })

    fireEvent.click(button('공격'), { detail: 2 })

    expect(frames()).toEqual([])
    expect(input()).toHaveValue('늙은 ')
  })
})

describe('App 도망 버튼', () => {
  it.each(['', '!', '늙은', '다들 안녕', '먹어'])('%j에서도 맨 앞에 있는 같은 버튼이다', (text) => {
    renderInRoom()
    const flee = button('도망')

    write(text)

    expect(within(bar()).getAllByRole('button')[0]).toBe(flee)
  })

  it('줄임말 조각이 도는 동안에도 바로 나가고, 추천은 친 것처럼 차례를 기다린다', async () => {
    const { frames } = renderInRoom([{ name: 'ㅂ', body: '사과 버려;배 버려' }])
    write('ㅂ')
    fireEvent.submit(input())
    const apple = { type: 'item:drop', target: '사과' }
    expect(frames()).toEqual([apple])

    fireEvent.click(button('소지품'))
    fireEvent.click(button('도망'))

    expect(frames()).toEqual([apple, { type: 'combat:flee' }])
    await waitFor(() => expect(frames()).toHaveLength(4))
    expect(frames().slice(2)).toEqual([
      { type: 'item:drop', target: '배' },
      { type: 'inventory:list' },
    ])
  })

  it('쓰던 글을 건드리지 않는다', async () => {
    const { user, frames } = renderInRoom()
    write('다들 안녕')

    await user.click(button('도망'))

    expect(frames()).toEqual([{ type: 'combat:flee' }])
    expect(input()).toHaveValue('다들 안녕')
  })
})

describe('App 버튼 줄의 구성', () => {
  it('숨어, 수련, 잠력격발은 입력줄이 비었을 때만 추천 뒤에 있다', () => {
    renderInRoom()
    expect(labels()).toEqual([
      ...['도망', '주문', '봐', '소지품', '도움말', '늙은 해적', '늙은 해적 2', '타이'],
      ...['숨어', '수련', '잠력격발'],
    ])

    write('타이')
    expect(labels()).toEqual(['도망', '주문', '봐', '따라'])
    expect(bar()).toHaveTextContent('할 말을 이어 쓰면 이야기로 보냅니다')

    write('  ')
    expect(labels().slice(-3)).toEqual(['숨어', '수련', '잠력격발'])
  })

  it('끊기면 보내는 버튼은 못 쓰고 이름 버튼은 쓸 수 있다', async () => {
    const { user, socket, frames } = renderInRoom()
    disconnect(socket)

    const names = ['늙은 해적', '늙은 해적 2', '타이']
    for (const it of within(bar()).getAllByRole('button')) {
      if (names.includes(it.textContent)) expect(it).toBeEnabled()
      else expect(it).toBeDisabled()
    }
    await user.click(button('타이'))
    expect(input()).toHaveValue('타이 ')
    expect(button('봐')).toBeDisabled()
    expect(frames()).toEqual([])
  })

  it('글쓰기 중에는 글이 있어도 없어도 도망만 있다', async () => {
    const { user, socket } = renderInRoom()
    emit(socket, { type: 'mail:composing', recipient: '철수' })
    expect(labels()).toEqual(['도망'])

    const body = screen.getByRole('textbox', { name: '내용' })
    await user.type(body, '다들 안녕')
    expect(labels()).toEqual(['도망'])
    expect(bar()).toHaveTextContent(/^도망$/)

    await user.type(body, '{Enter}.{Enter}')
    expect(labels()).toContain('봐')
  })

  it('채운 뒤 글쓰기가 열리면 채운 줄은 남아 있다가 칸을 닫으면 돌아오고, 그대로는 보내지 않는다', async () => {
    const { user, socket, frames } = renderInRoom()
    await user.click(button('타이'))
    emit(socket, { type: 'mail:composing', recipient: '철수' })

    expect(screen.getByRole('textbox', { name: '내용' })).toHaveValue('')
    await user.click(screen.getByRole('button', { name: '그만두기' }))

    expect(input()).toHaveValue('타이 ')
    expect(labels()).toContain('봐')
    await user.type(input(), '{Enter}')
    expect(input()).toHaveValue('타이 ')
    expect(frames()).toEqual([])
  })

  it('같은 방 정보를 다시 받으면 옮긴 스크롤을 두고, 바뀌면 처음으로 돌린다', () => {
    const { socket } = renderInRoom()
    fireEvent.scroll(bar(), { target: { scrollLeft: 80 } })

    emit(socket, roomEvent(ROOM))
    expect(bar().scrollLeft).toBe(80)

    emit(socket, roomEvent({ ...ROOM, creatures: [] }))
    expect(bar().scrollLeft).toBe(0)
  })
})

describe('App 동작 버튼을 누른 뒤의 초점', () => {
  it('넓은 화면에서 포인터로 누르면 입력란으로 간다', async () => {
    const { user } = renderInRoom()

    await user.click(button('봐'))

    expect(input()).toHaveFocus()
  })

  it.each([DESKTOP, PHONE])('폭 %i: 키보드로 누르면 입력란으로 간다', async (width) => {
    stubViewport(width)
    const { user, frames } = renderInRoom()
    act(() => button('봐').focus())

    await user.keyboard('{Enter}')

    expect(frames()).toHaveLength(1)
    expect(input()).toHaveFocus()
  })

  it('좁은 화면에서 포인터로 누르면 입력란으로 가지 않는다', async () => {
    stubViewport(PHONE)
    const { user, frames } = renderInRoom()

    await user.click(button('봐'))

    expect(frames()).toHaveLength(1)
    expect(input()).not.toHaveFocus()
  })

  it('처음 들어왔을 때는 초점을 가져가지 않는다', () => {
    renderInRoom()

    expect(input()).not.toHaveFocus()
  })
})
