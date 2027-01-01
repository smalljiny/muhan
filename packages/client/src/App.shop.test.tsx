import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import { App } from './App'
import { driveToEntered, emit, makeFakeSocket, sentFramesOfType } from './test/appHarness.testutil'
import type { SocketLike } from './transport/wsClient'

// 명령 입력란 상점 명령 → item:shop 프레임 → 품목 표와 결과·관찰 로그 문구 흐름(shop-commands 스펙 §3.6·T9.3).
// App.door.test.tsx 선례를 따른다. 문구 표 전체는 describeShopEvent.test.ts가 단정한다.

function renderEntered() {
  const user = userEvent.setup()
  const send = vi.fn<(data: string) => void>()
  const socket: SocketLike = { ...makeFakeSocket(), send }
  render(<App socketFactory={() => socket} />)
  driveToEntered(socket)
  send.mockClear()
  return { user, send, socket }
}

function commandInput(): HTMLElement {
  return screen.getByLabelText('명령')
}

function logRowCode(text: string): HTMLElement {
  const code = screen
    .getAllByRole('listitem')
    .map((item) => item.querySelector('code'))
    .find((node) => node?.textContent === text)
  if (!code) throw new Error(`로그 행을 찾지 못했다: ${text}`)
  return code
}

const ACTOR = { characterId: 'c2', name: '무한도사' }

describe('App 상점 명령', () => {
  it('품목 입력은 item:shop{list}를 보내고, 받은 품목을 표로 보인다', async () => {
    const { user, send, socket } = renderEntered()

    await user.type(commandInput(), '품목{Enter}')
    expect(sentFramesOfType(send, 'item:shop')).toEqual([{ type: 'item:shop', action: 'list' }])

    emit(socket, { type: 'shop:list', items: [{ name: '단검', price: 30, kind: null }] })

    const table = screen.getByRole('region', { name: '상품들' })
    const rows = within(table).getAllByRole('listitem')
    expect(rows.map((row) => row.textContent)).toEqual(['단검 30냥'])
  })

  it('사 입력은 item:shop{buy}를 보내고, 결과를 받으면 원문 문구가 보인다', async () => {
    const { user, send, socket } = renderEntered()

    await user.type(commandInput(), '단검 2 사{Enter}')
    expect(sentFramesOfType(send, 'item:shop')).toEqual([
      { type: 'item:shop', action: 'buy', target: '단검', ordinal: 2 },
    ])

    emit(socket, { type: 'shop:result', action: 'buy', item: '단검', amount: 30 })

    // logRowCode는 행이 없으면 던지므로 존재와 공백 미보존을 함께 단정한다.
    expect(logRowCode('당신은 단검을 샀습니다').style.whiteSpace).toBe('')
  })

  it('팔아 결과가 lucky면 두 배 문구가 함께 보인다', async () => {
    const { user, send, socket } = renderEntered()

    await user.type(commandInput(), '단검 팔아{Enter}')
    expect(sentFramesOfType(send, 'item:shop')).toEqual([
      { type: 'item:shop', action: 'sell', target: '단검' },
    ])

    emit(socket, { type: 'shop:result', action: 'sell', item: '단검', amount: 80, lucky: true })

    expect(
      screen.getByText(
        '제가 단검을 사죠. 오늘은 기분이 좋으니 두배로 드리죠. 전당포주인이 당신에게 80냥을 줍니다.',
      ),
    ).toBeInTheDocument()
  })

  it('수리 결과가 하향이면 c8:278 대사를 포함한 문구가 보인다', async () => {
    const { user, send, socket } = renderEntered()

    await user.type(commandInput(), '단검 수리{Enter}')
    expect(sentFramesOfType(send, 'item:shop')).toEqual([
      { type: 'item:shop', action: 'repair', target: '단검' },
    ])

    emit(socket, {
      type: 'shop:result',
      action: 'repair',
      item: '단검',
      amount: 20,
      downgraded: true,
    })

    expect(
      screen.getByText(
        '당신은 수리점 주인에게 수리비 20냥을 건네주었습니다. 수리점 주인이 "수리가 다되었네."라고 말합니다. 수리점 주인이 당신에게 단검을 되돌려 줍니다. 그것은 거의 새것처럼 보입니다.',
      ),
    ).toBeInTheDocument()
  })

  it('관찰 통지를 받으면 로그에 행위자 문구가 보인다', () => {
    const { socket } = renderEntered()

    emit(socket, { type: 'shop:observed', action: 'value', actor: ACTOR, item: '단검' })

    expect(screen.getByText('무한도사가 단검의 가치를 알아봅니다.')).toBeInTheDocument()
  })
})
