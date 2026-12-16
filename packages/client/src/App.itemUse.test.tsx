import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import { App } from './App'
import {
  carriedRow,
  driveToEntered,
  emit,
  makeFakeSocket,
  sentFramesOfType,
} from './test/appHarness.testutil'
import { inventorySnapshotEvent, makeItemView } from './test/inventoryFixtures.testutil'
import type { SocketLike } from './transport/wsClient'

// 소지품 패널 종류별 사용 버튼 → 명령 프레임 → 소비 결과 로그·inventory:removed 반영 흐름(#205 G7·T12.2).
// App.remove.test.tsx(`벗어` 버튼) 선례를 따른다.

const POTION = { ...makeItemView({ id: 'obj-potion', name: '회복단' }), useVerb: 'drink' as const }
const SCROLL = { ...makeItemView({ id: 'obj-scroll', name: '귀환서' }), useVerb: 'read' as const }
const WAND = { ...makeItemView({ id: 'obj-wand', name: '목탁' }), useVerb: 'zap' as const }
const DAGGER = makeItemView({ id: 'obj-dagger', name: '단검' })

function renderWithInventory() {
  const user = userEvent.setup()
  const send = vi.fn<(data: string) => void>()
  const socket: SocketLike = { ...makeFakeSocket(), send }
  render(<App socketFactory={() => socket} />)
  driveToEntered(socket)
  emit(socket, inventorySnapshotEvent('entry', [POTION, SCROLL, WAND, DAGGER]))
  return { user, send, socket }
}

describe('App 소지품 종류별 사용 버튼', () => {
  it.each([
    ['회복단', '마셔', 'item:drink', 'obj-potion'],
    ['귀환서', '읽어', 'item:read', 'obj-scroll'],
    ['목탁', '사용', 'item:use', 'obj-wand'],
  ])('%s 행의 %s를 누르면 %s{objectId}를 보낸다', async (name, label, type, objectId) => {
    const { user, send } = renderWithInventory()

    await user.click(within(carriedRow(name)).getByRole('button', { name: label }))

    expect(sentFramesOfType(send, type)).toEqual([{ type, objectId }])
  })

  it('소비 결과를 받으면 로그에 원문 소비 문구가 보이고 소지품에서 빠진다', async () => {
    const { user, socket } = renderWithInventory()

    await user.click(within(carriedRow('회복단')).getByRole('button', { name: '마셔' }))
    emit(socket, { type: 'item:consumed', action: 'drink', itemName: '회복단' })
    emit(socket, { type: 'inventory:removed', ids: ['obj-potion'] })

    expect(screen.getByText('당신은 회복단을(를) 먹었습니다.')).toBeInTheDocument()
    const region = screen.getByRole('region', { name: '소지품' })
    expect(within(region).queryByText('회복단')).not.toBeInTheDocument()
  })
})
