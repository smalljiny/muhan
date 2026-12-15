import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import { App } from './App'
import { driveToEntered, emit, makeFakeSocket } from './test/appHarness.testutil'
import { inventorySnapshotEvent, makeItemView } from './test/inventoryFixtures.testutil'
import type { SocketLike } from './transport/wsClient'

// 소지품 패널 `버려` 버튼 → item:drop 프레임 → inventory:removed 반영 흐름(#224 G7 D11).
// App.test.tsx가 800줄 상한을 넘어 새 파일에 둔다(선례: App.test.tsx의 `주워` 버튼 describe).

const DAGGER = makeItemView({ id: 'obj-dagger', name: '단검' })
const HERB = makeItemView({ id: 'obj-herb', name: '약초' })
const SWORD = makeItemView({ id: 'obj-sword', name: '장검', equipped: true, slot: 19 })

function renderWithInventory() {
  const user = userEvent.setup()
  const send = vi.fn<(data: string) => void>()
  const socket: SocketLike = { ...makeFakeSocket(), send }
  render(<App socketFactory={() => socket} />)
  driveToEntered(socket)
  emit(socket, inventorySnapshotEvent('entry', [DAGGER, HERB, SWORD]))
  return { user, send, socket }
}

// 같은 이름 '소지품'인 행동 막대 버튼·구역 제목과 구분되게 region 역할로 한정한다.
function carriedList(): HTMLElement {
  const region = screen.getByRole('region', { name: '소지품' })
  return within(region).getByRole('list', { name: '소지품' })
}

function carriedRow(name: string): HTMLElement {
  const row = within(carriedList())
    .getAllByRole('listitem')
    .find((li) => li.textContent?.includes(name) === true)
  if (row === undefined) throw new Error(`소지품 행이 없다: ${name}`)
  return row
}

function sentFramesOfType(send: ReturnType<typeof vi.fn>, type: string): unknown[] {
  return send.mock.calls
    .map((call) => JSON.parse(String(call[0])) as { type?: unknown })
    .filter((frame) => frame.type === type)
}

describe('App 소지품 버려 버튼', () => {
  it('미착용 행의 버려를 누르면 그 항목 objectId로 item:drop을 보낸다', async () => {
    const { user, send } = renderWithInventory()

    await user.click(within(carriedRow('약초')).getByRole('button', { name: '버려' }))

    expect(sentFramesOfType(send, 'item:drop')).toEqual([
      { type: 'item:drop', objectId: 'obj-herb' },
    ])
  })

  it('착용 장비 행에는 버려 버튼이 없다', () => {
    renderWithInventory()

    const region = screen.getByRole('region', { name: '소지품' })
    const equipped = within(region).getByRole('list', { name: '착용 장비' })
    expect(within(equipped).queryByRole('button', { name: '버려' })).not.toBeInTheDocument()
    expect(within(region).getAllByRole('button', { name: '버려' })).toHaveLength(2)
  })

  it('inventory:removed를 받으면 그 행이 목록에서 빠진다', async () => {
    const { user, socket } = renderWithInventory()

    await user.click(within(carriedRow('단검')).getByRole('button', { name: '버려' }))
    emit(socket, { type: 'inventory:removed', ids: ['obj-dagger'] })

    const rows = within(carriedList()).getAllByRole('listitem')
    expect(rows).toHaveLength(1)
    expect(rows[0]).toHaveTextContent('약초')
  })

  it('연결이 끊기면 버려 버튼이 비활성이 되고 눌러도 프레임을 보내지 않는다', async () => {
    const { user, send, socket } = renderWithInventory()
    const buttons = () => within(carriedList()).getAllByRole('button', { name: '버려' })
    for (const button of buttons()) expect(button).toBeEnabled()

    act(() => socket.onclose?.(new CloseEvent('close')))

    for (const button of buttons()) expect(button).toBeDisabled()
    const [first] = buttons()
    if (first === undefined) throw new Error('버려 버튼이 없다')
    await user.click(first)
    expect(sentFramesOfType(send, 'item:drop')).toEqual([])
  })
})
