import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import { App } from './App'
import { driveToEntered, emit, makeFakeSocket, sentFramesOfType } from './test/appHarness.testutil'
import { noticeTexts } from './test/noticeRows.testutil'
import type { SocketLike } from './transport/wsClient'

// 명령 입력란 몬스터 상점 명령 → item:merchant 프레임 → 선택 목록·구입 결과·관찰 로그 문구 흐름
// (monster-shop-purchase 스펙 §3.6·T4.6). App.shop.test.tsx 선례를 따른다. 문구 표 전체는
// describeMerchantEvent.test.ts가 단정한다.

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

function emitTransientError(socket: SocketLike): void {
  emit(socket, { type: 'error', code: 'internal', message: '잠시 뒤 다시 하세요.' })
  expect(screen.getByRole('alert')).toBeInTheDocument()
}

const ACTOR = { characterId: 'c2', name: '무한도사' }

describe('App 몬스터 상점 명령', () => {
  it('선택 입력은 item:merchant{list}를 보내고, 받은 목록을 머리와 행으로 줄을 나눠 정렬 공백째 보인다', async () => {
    const { user, send, socket } = renderEntered()

    await user.type(commandInput(), '문주 2 선택{Enter}')
    expect(sentFramesOfType(send, 'item:merchant')).toEqual([
      { type: 'item:merchant', action: 'list', merchant: '문주', merchantOrdinal: 2 },
    ])

    emitTransientError(socket)
    emit(socket, {
      type: 'merchant:list',
      merchant: '문주',
      items: [{ name: '단검', price: 30 }, null],
    })

    const text = `문주의 물건들:\n1) 단검${' '.repeat(18)}    30냥\n2) 매진.`
    expect(logRowCode(text)).toHaveStyle({ whiteSpace: 'pre-wrap' })
    // 본인 조작 결과라 transient 오류를 해제한다.
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('구입 입력은 item:merchant{buy}를 보내고, 결과를 받으면 원문 문구가 보인다', async () => {
    const { user, send, socket } = renderEntered()

    await user.type(commandInput(), '문주 단검 2 구입{Enter}')
    expect(sentFramesOfType(send, 'item:merchant')).toEqual([
      { type: 'item:merchant', action: 'buy', merchant: '문주', target: '단검', ordinal: 2 },
    ])

    emitTransientError(socket)
    emit(socket, { type: 'merchant:result', merchant: '문주', item: '단검', amount: 30 })

    // logRowCode는 행이 없으면 던지므로 존재와 공백 미보존을 함께 단정한다.
    expect(
      logRowCode(
        '당신은 문주에게 30냥을 줍니다. 문주가 "고맙습니다. 여기 단검이 있습니다."라고 말합니다.',
      ).style.whiteSpace,
    ).toBe('')
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('물건 서수가 범위 밖인 구입은 보내지 않고 원문으로 로컬 거부한다', async () => {
    const { user, send } = renderEntered()

    await user.type(commandInput(), '문주 단검 0 구입{Enter}')

    expect(sentFramesOfType(send, 'item:merchant')).toEqual([])
    expect(noticeTexts()).toEqual(['그것은 여기 없습니다.'])
  })

  it('관찰 통지를 받으면 로그에 행위자 문구가 보이고 transient 오류는 남는다', () => {
    const { socket } = renderEntered()

    emitTransientError(socket)
    emit(socket, {
      type: 'merchant:observed',
      actor: ACTOR,
      merchant: '문주',
      item: '단검',
      amount: 30,
    })

    expect(
      screen.getByText('무한도사가 문주에게 단검을 구입할 돈 30냥을 줍니다.'),
    ).toBeInTheDocument()
    expect(screen.getByRole('alert')).toHaveTextContent('잠시 뒤 다시 하세요.')
  })
})
