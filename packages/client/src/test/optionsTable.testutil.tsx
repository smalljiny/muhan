// 설정 표 App 테스트 공용 하네스 — 진입해 방을 받은 화면을 그리고, 로그의 설정 표에서 줄과 값을 찾는다.
import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ServerEvent } from 'shared/protocol'
import { vi } from 'vitest'

import { App } from '../App'
import type { SocketLike } from '../transport/wsClient'
import { driveToEntered, emit, makeFakeSocket } from './appHarness.testutil'
import { makeRoom, roomEvent } from './roomFixtures.testutil'

export type OptionsEvent = Extract<ServerEvent, { type: 'character:options' }>

export const OPTIONS: OptionsEvent = {
  type: 'character:options',
  tells: true,
  broadcast: true,
  cheer: true,
  wimpy: 50,
  familyRecall: false,
}
export const RECALL_SET = { type: 'character:optionSet', option: 'familyRecall', outcome: 'set' }
export const cleared = (option: string) => ({ type: 'character:optionCleared', option })

export const SHOP = { type: 'shop:list', items: [{ name: '단검', price: 30, kind: null }] }

export function renderWith(...events: readonly unknown[]) {
  const user = userEvent.setup()
  const send = vi.fn<(data: string) => void>()
  const socket: SocketLike = { ...makeFakeSocket(), send }
  render(<App socketFactory={() => socket} />)
  driveToEntered(socket)
  emit(socket, roomEvent(makeRoom()))
  for (const event of events) emit(socket, event)
  send.mockClear()
  const frames = () => send.mock.calls.map(([data]) => JSON.parse(data) as unknown)
  return { user, socket, frames }
}

export type User = ReturnType<typeof renderWith>['user']

export const NAMES = ['이야기듣기', '잡담듣기', '환호듣기', '도망수치', '패거리귀환'] as const
export type Name = (typeof NAMES)[number]
export const TOGGLES = NAMES.filter((name) => name !== '도망수치')

export const input = () => screen.getByRole<HTMLInputElement>('textbox', { name: '명령' })
export const gameLog = () => screen.getByRole('log', { name: '기록' })
export const tables = () => within(gameLog()).queryAllByRole('region', { name: '현재 설정 상태' })
export const tableAt = (index: number) => {
  const table = tables().at(index)
  if (table === undefined) throw new Error('설정 표가 없다')
  return table
}
/** 표의 줄. 정하지 않으면 가장 최근 표다. */
export const row = (name: Name, index = -1) =>
  within(tableAt(index)).getByRole<HTMLButtonElement>('button', { name: new RegExp(`^${name} `) })
export const rowsOf = (index: number) => NAMES.map((name) => row(name, index))
export const valueCell = (name: Name, index = -1) => {
  const cell = row(name, index).lastElementChild
  if (cell === null) throw new Error('값의 칸이 없다')
  return cell
}
export const valuesOf = (index: number) => NAMES.map((name) => valueCell(name, index).textContent)
export const commandTexts = () =>
  [...gameLog().querySelectorAll('[data-command] code')].map((code) => code.textContent)
/** 표가 아닌 이벤트 줄의 글. */
export const lineTexts = () =>
  [...gameLog().querySelectorAll('[data-event-type] > code')].map((code) => code.textContent)
export const suggestionLabels = () =>
  within(screen.getByRole('group', { name: '이어 쓸 말' }))
    .getAllByRole('button')
    .map((it) => it.textContent)
export const disconnect = (socket: SocketLike) =>
  act(() => socket.onclose?.(new CloseEvent('close')))
