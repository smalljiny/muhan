import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { App } from './App'
import { driveToEntered, emit, makeFakeSocket } from './test/appHarness.testutil'
import { inventorySnapshotEvent, makeItemView } from './test/inventoryFixtures.testutil'
import { makeRoom, roomEvent } from './test/roomFixtures.testutil'
import { makeStats, statsEvent } from './test/statsFixtures.testutil'
import { stubViewport } from './test/viewport.testutil'
import type { SocketLike } from './transport/wsClient'

// 품목 표에서 골라 사기(web-client-log-tables 스펙 §3.3) — 줄을 누르면 입력줄과 추천이 어떻게 바뀌고, `사`가 친 것과
// 같은지, 언제 풀리는지 본다. 줄의 표시와 다시 그리기는 GameLog.shopTable.test.tsx가 본다.

const SHOP = {
  type: 'shop:list',
  items: [
    { name: '단검', price: 30, kind: null },
    { name: '긴 칼', price: 40, kind: null },
    { name: '긴 창', price: 80, kind: null },
    { name: '30 백금 조각들', price: 10, kind: null },
  ],
}

beforeEach(() => {
  stubViewport(1440)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

function renderAtShop(shop: object = SHOP) {
  const user = userEvent.setup()
  const send = vi.fn<(data: string) => void>()
  const socket: SocketLike = { ...makeFakeSocket(), send }
  render(<App socketFactory={() => socket} />)
  driveToEntered(socket)
  emit(socket, roomEvent(makeRoom()))
  // 고른 상품과 이름이 같은 소지품이다.
  emit(socket, inventorySnapshotEvent('entry', [makeItemView({ id: 'o1', name: '단검' })]))
  emit(socket, statsEvent(makeStats({ gold: 50 })))
  emit(socket, shop)
  send.mockClear()
  const frames = () => send.mock.calls.map(([data]) => JSON.parse(data) as unknown)
  return { user, socket, frames }
}

type User = ReturnType<typeof renderAtShop>['user']

const input = () => screen.getByRole<HTMLInputElement>('textbox', { name: '명령' })
const bar = () => screen.getByRole('group', { name: '이어 쓸 말' })
const buy = () => within(bar()).getByRole('button', { name: '사' })
const labels = () =>
  within(bar())
    .getAllByRole('button')
    .map((it) => it.textContent)
const gameLog = () => screen.getByRole('log', { name: '기록' })
const table = () => within(gameLog()).getByRole('region', { name: '상품들' })
const row = (name: string) => within(table()).getByRole('button', { name: new RegExp(`^${name} `) })
const pressedRows = () =>
  within(table())
    .queryAllByRole('button', { pressed: true })
    .map((it) => it.textContent)
const commandTexts = () =>
  [...gameLog().querySelectorAll('[data-command] code')].map((code) => code.textContent)
const disconnect = (socket: SocketLike) => act(() => socket.onclose?.(new CloseEvent('close')))

/** 같은 화면에서 한 일이 남긴 프레임, 명령 줄, 입력줄. */
async function traceOf(run: (user: User) => Promise<void>) {
  const { user, frames } = renderAtShop()
  await run(user)
  const trace = { frames: frames(), commands: commandTexts(), left: input().value }
  cleanup()
  return trace
}

describe('App 품목에서 고르기', () => {
  it('줄을 누르면 프레임 없이 부름말을 채우고 `도망`, `주문`과 `사`만 보인다', async () => {
    const { user, frames } = renderAtShop()

    await user.click(row('긴 창'))

    expect(input()).toHaveValue('긴 2 ')
    expect(input()).toHaveFocus()
    expect([input().selectionStart, input().selectionEnd]).toEqual([4, 4])
    expect(labels()).toEqual(['도망', '주문', '사'])
    expect(bar().textContent).toBe('도망주문사')
    expect(pressedRows()).toEqual(['긴 창 80냥'])
    expect(frames()).toEqual([])
    expect(commandTexts()).toEqual([])
  })

  it('쓰던 글이 있어도 부름말로 바꾸고, 다른 줄을 누르면 그 상품으로 옮긴다', async () => {
    const { user } = renderAtShop()
    await user.type(input(), '쓰던 글')

    await user.click(row('단검'))
    expect(input()).toHaveValue('단검 ')
    await user.click(row('긴 칼'))

    expect(input()).toHaveValue('긴 ')
    expect(pressedRows()).toEqual(['긴 칼 40냥'])
  })

  it('같은 이름의 소지품이 있어도 `사`만 보인다', async () => {
    const { user } = renderAtShop()
    await user.type(input(), '단검')
    expect(labels()).toContain('버려')

    await user.click(row('단검'))

    expect(labels()).toEqual(['도망', '주문', '사'])
  })

  it('고른 줄을 다시 눌러도 초점과 커서를 글 끝에 둔다', async () => {
    const { user } = renderAtShop()
    await user.click(row('단검'))
    act(() => {
      input().setSelectionRange(0, 0)
      input().blur()
    })

    await user.click(row('단검'))

    expect(input()).toHaveFocus()
    expect(input().selectionStart).toBe('단검 '.length)
    expect(pressedRows()).toEqual(['단검 30냥'])
  })

  it('부를 수 없는 이름의 줄은 누르지 못한다', async () => {
    const { user } = renderAtShop()
    expect(row('30 백금 조각들')).toBeDisabled()

    await user.click(row('30 백금 조각들'))

    expect(input()).toHaveValue('')
    expect(labels()).not.toContain('사')
  })
})

describe('App 고른 상품 사기', () => {
  it.each([
    ['단검', '단검 사', { type: 'item:shop', action: 'buy', target: '단검' }],
    ['긴 칼', '긴 사', { type: 'item:shop', action: 'buy', target: '긴' }],
    ['긴 창', '긴 2 사', { type: 'item:shop', action: 'buy', target: '긴', ordinal: 2 }],
  ])('%s: `사`는 `%s`를 친 것과 같고 입력줄을 비운다', async (name, text, frame) => {
    const typed = await traceOf((user) => user.type(input(), `${text}{Enter}`))
    expect(typed).toEqual({ frames: [frame], commands: [text], left: '' })

    const pressed = await traceOf(async (user) => {
      await user.click(row(name))
      await user.click(buy())
      expect(pressedRows()).toEqual([])
      expect(labels()).toContain('소지품')
    })

    expect(pressed).toEqual(typed)
  })

  it('종류가 있는 상품도 이름으로만 부른다', async () => {
    const { user, frames } = renderAtShop({
      type: 'shop:list',
      items: [{ name: '단검', price: 30, kind: 'thrust' }],
    })

    await user.click(within(table()).getByRole('button', { name: '단검 검 30냥' }))
    expect(input()).toHaveValue('단검 ')
    await user.click(buy())

    expect(frames()).toEqual([{ type: 'item:shop', action: 'buy', target: '단검' }])
  })

  it('채운 그대로 보내면 보내지 않고 고른 것을 둔다', async () => {
    const { user, frames } = renderAtShop()
    await user.click(row('단검'))

    await user.keyboard('{Enter}')
    await user.click(screen.getByRole('button', { name: '보내기' }))

    expect(frames()).toEqual([])
    expect(commandTexts()).toEqual([])
    expect(input()).toHaveValue('단검 ')
    expect(labels()).toEqual(['도망', '주문', '사'])
    expect(pressedRows()).toEqual(['단검 30냥'])
  })

  it('`도망`을 눌러도 고른 것을 둔다', async () => {
    const { user, frames } = renderAtShop()
    await user.click(row('단검'))

    await user.click(within(bar()).getByRole('button', { name: '도망' }))

    expect(frames()).toEqual([{ type: 'combat:flee' }])
    expect(pressedRows()).toEqual(['단검 30냥'])
  })
})

describe('App 고른 상품 풀기', () => {
  it.each<[string, (user: User) => Promise<void>, string]>([
    ['글자를 이어 치면', (user) => user.keyboard('버'), '단검 버'],
    ['한 글자를 지우면', (user) => user.keyboard('{Backspace}'), '단검'],
    ['모두 지우면', (user) => user.clear(input()), ''],
    ['Esc로 비우면', (user) => user.keyboard('{Escape}'), ''],
    ['위쪽 방향키로 이전 명령을 부르면', (user) => user.keyboard('{ArrowUp}'), '단검 봐'],
  ])('%s 풀리고 추천이 보통의 규칙으로 돌아간다', async (_name, leave, left) => {
    const { user } = renderAtShop()
    await user.type(input(), '단검 봐{Enter}')
    await user.click(row('단검'))
    expect(pressedRows()).toEqual(['단검 30냥'])

    await leave(user)

    expect(input()).toHaveValue(left)
    expect(pressedRows()).toEqual([])
    const after = labels()
    expect(after).not.toContain('사')
    // 같은 글을 처음부터 친 것과 같다.
    fireEvent.change(input(), { target: { value: '다른 글' } })
    fireEvent.change(input(), { target: { value: left } })
    expect(labels()).toEqual(after)
  })

  it('방을 옮기면 풀리고, 같은 방의 정보가 다시 오면 그대로 둔다', async () => {
    const { user, socket } = renderAtShop()
    await user.click(row('긴 창'))

    emit(socket, roomEvent(makeRoom({ occupants: [] })))
    expect(pressedRows()).toEqual(['긴 창 80냥'])
    expect(labels()).toEqual(['도망', '주문', '사'])

    // 다른 상점에서는 같은 부름말이 다른 물건을 부를 수 있다.
    emit(socket, roomEvent(makeRoom({ roomId: 2 })))
    expect(pressedRows()).toEqual([])
    expect(labels()).not.toContain('사')
    expect(input()).toHaveValue('긴 2 ')
  })

  it('풀린 뒤에 같은 줄을 누르면 다시 고른다', async () => {
    const { user } = renderAtShop()
    await user.click(row('단검'))
    await user.keyboard('{Escape}')

    await user.click(row('단검'))

    expect(input()).toHaveValue('단검 ')
    expect(labels()).toEqual(['도망', '주문', '사'])
  })
})

describe('App 품목의 줄을 못 쓰는 때', () => {
  it('글을 쓰는 동안에는 줄을 못 쓰고 `도망`만 보이며, 칸을 닫으면 고른 것과 채운 줄이 돌아온다', async () => {
    const { user, socket } = renderAtShop()
    await user.click(row('단검'))

    emit(socket, { type: 'board:composing' })

    for (const name of ['단검', '긴 칼', '긴 창']) expect(row(name)).toBeDisabled()
    expect(labels()).toEqual(['도망'])

    await user.click(screen.getByRole('button', { name: '그만두기' }))
    expect(pressedRows()).toEqual(['단검 30냥'])
    expect(input()).toHaveValue('단검 ')
    expect(labels()).toEqual(['도망', '주문', '사'])
  })

  it('연결이 끊기면 줄은 쓸 수 있고 `사`는 못 쓴다', async () => {
    const { user, socket, frames } = renderAtShop()
    disconnect(socket)

    await user.click(row('단검'))

    expect(input()).toHaveValue('단검 ')
    expect(pressedRows()).toEqual(['단검 30냥'])
    expect(buy()).toBeDisabled()
    fireEvent.click(buy())
    expect(frames()).toEqual([])
  })
})

describe('App 품목의 가진 돈', () => {
  it('가진 돈이 바뀌면 흐림과 머리의 말이 바뀌고, 고른 것은 남는다', async () => {
    const { user, socket } = renderAtShop()
    await user.click(row('긴 창'))
    const faded = row('긴 창').className
    expect(faded).not.toBe(row('단검').className)

    emit(socket, statsEvent(makeStats({ gold: 80 })))

    expect(row('긴 창').className).toBe(row('단검').className)
    expect(within(table()).getByText('가진 돈 80냥')).toHaveAttribute('aria-live', 'off')
    expect(pressedRows()).toEqual(['긴 창 80냥'])
  })
})
