import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import { App } from './App'
import { driveToEntered, emit, makeFakeSocket } from './test/appHarness.testutil'
import { inventorySnapshotEvent, makeItemView } from './test/inventoryFixtures.testutil'
import type { SocketLike } from './transport/wsClient'

// 소지품 패널 착용 행 `벗어` 버튼 → item:remove 프레임 → inventory:updated 반영 흐름(스펙 D16·§3.4 T-C5).
// App.drop.test.tsx(`버려` 버튼) 선례를 따른다.

const DAGGER = makeItemView({ id: 'obj-dagger', name: '단검' })
const SWORD = makeItemView({ id: 'obj-sword', name: '장검', equipped: true, slot: 19 })
const HELM = makeItemView({ id: 'obj-helm', name: '투구', equipped: true, slot: 6 })

function renderWithInventory() {
  const user = userEvent.setup()
  const send = vi.fn<(data: string) => void>()
  const socket: SocketLike = { ...makeFakeSocket(), send }
  render(<App socketFactory={() => socket} />)
  driveToEntered(socket)
  emit(socket, inventorySnapshotEvent('entry', [DAGGER, SWORD, HELM]))
  return { user, send, socket }
}

// 같은 이름 '소지품'인 행동 막대 버튼과 구분되게 region 역할로 한정한다.
function listIn(name: string): HTMLElement {
  const region = screen.getByRole('region', { name: '소지품' })
  return within(region).getByRole('list', { name })
}

function rowTexts(name: string): string[] {
  return within(listIn(name))
    .getAllByRole('listitem')
    .map((li) => within(li).getByText(/\S/, { selector: 'span' }).textContent ?? '')
}

function equippedRow(text: string): HTMLElement {
  const row = within(listIn('착용 장비'))
    .getAllByRole('listitem')
    .find((li) => li.textContent?.includes(text) === true)
  if (row === undefined) throw new Error(`착용 행이 없다: ${text}`)
  return row
}

function sentFramesOfType(send: ReturnType<typeof vi.fn>, type: string): unknown[] {
  return send.mock.calls
    .map((call) => JSON.parse(String(call[0])) as { type?: unknown })
    .filter((frame) => frame.type === type)
}

describe('App 착용 장비 벗어 버튼', () => {
  it('착용 행의 벗어를 누르면 그 항목 objectId로 item:remove를 보낸다', async () => {
    const { user, send } = renderWithInventory()

    await user.click(within(equippedRow('무기 장검')).getByRole('button', { name: '벗어' }))

    expect(sentFramesOfType(send, 'item:remove')).toEqual([
      { type: 'item:remove', objectId: 'obj-sword' },
    ])
  })

  it('inventory:updated를 받으면 그 항목이 착용 장비에서 소지품 구역으로 옮겨 보인다', async () => {
    const { user, socket } = renderWithInventory()

    await user.click(within(equippedRow('무기 장검')).getByRole('button', { name: '벗어' }))
    emit(socket, {
      type: 'inventory:updated',
      items: [{ ...SWORD, equipped: false, slot: null }],
    })

    expect(rowTexts('착용 장비')).toEqual(['머리 투구'])
    expect(rowTexts('소지품')).toEqual(['단검', '장검'])
  })
})
