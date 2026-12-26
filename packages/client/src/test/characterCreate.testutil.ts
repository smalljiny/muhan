// 캐릭터 만들기 화면 테스트 공용 — 선택 단계까지 온 App, 만들기 화면 열기, 다 고르기.
import { act, fireEvent, render, screen } from '@testing-library/react'
import type { UserEvent } from '@testing-library/user-event'
import { createElement } from 'react'
import { PROTOCOL_VERSION } from 'shared/protocol'
import { vi } from 'vitest'

import { App, type AppProps } from '../App'
import type { SocketLike } from '../transport/wsClient'
import { emit, makeFakeSocket, sentFramesOfType } from './appHarness.testutil'

export const SELECT_PROMPT = {
  type: 'session:prompt',
  promptId: 'session:select-character',
  kind: 'selectCharacter',
}

/** 캐릭터가 count명인 목록. */
export const listOf = (count: number) => ({
  type: 'session:characterList',
  characters: ['가람', '나래', '다온', '라온', '마루'].slice(0, count).map((name, index) => ({
    characterId: `c${index + 1}`,
    name,
    class: 1,
    race: 1,
    level: 1,
  })),
})

export function hello(socket: SocketLike): void {
  act(() => socket.onopen?.(new Event('open')))
  emit(socket, { type: 'system:hello', protocolVersion: PROTOCOL_VERSION })
}

export function driveToSelect(socket: SocketLike, count = 1): void {
  hello(socket)
  emit(socket, listOf(count))
  emit(socket, SELECT_PROMPT)
}

const newSocket = () => ({ ...makeFakeSocket(), send: vi.fn<(data: string) => void>() })

/** 선택 화면까지 온 App. socket과 sent는 마지막에 만든 소켓의 것이다. */
export function createHarness(count = 1) {
  const sockets: ReturnType<typeof newSocket>[] = []
  const last = () => sockets.at(-1)!
  const socketFactory = () => {
    sockets.push(newSocket())
    return last()
  }
  render(createElement<AppProps>(App, { socketFactory }))
  driveToSelect(last(), count)
  const sent = (type: string) => sentFramesOfType(last().send, type)
  /** 종류를 가리지 않고 지금까지 보낸 프레임의 수. */
  const sentCount = () => last().send.mock.calls.length
  return { socket: last, sent, sentCount }
}

export const createButton = () => screen.getByRole('button', { name: '새 캐릭터 만들기' })
export const openCreate = () => fireEvent.click(createButton())
export const nameInput = () => screen.getByRole('textbox', { name: '이름' })
export const radio = (name: string) => screen.getByRole('radio', { name })
export const startButton = () => screen.getByRole('button', { name: '이 캐릭터로 시작' })

/** 정한 능력치 다섯. */
export const statValues = () =>
  ['힘', '민첩', '맷집', '지식', '신앙심'].map(
    (stat) => screen.getByLabelText(`${stat} 정한 값`).textContent,
  )

/** chooseAll이 고르는 것. */
export const CHOSEN = ['여자', '검사', '인간족', '검', '선함']

export async function chooseAll(user: UserEvent, name = '한별'): Promise<void> {
  await user.type(nameInput(), name)
  for (const choice of CHOSEN) await user.click(radio(choice))
}
