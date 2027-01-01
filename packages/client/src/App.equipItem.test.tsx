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

// 소지품 패널의 착용 버튼 → 명령 프레임과 명령 줄 → inventory:updated로 착용 장비에 옮겨 가는 흐름(equip-buttons 스펙
// §3.2·§3.3).

const ARMOR = makeItemView({ id: 'obj-armor', name: '가죽갑옷', equipVerb: 'wear' })
const SWORD = makeItemView({ id: 'obj-sword', name: '장검', equipVerb: 'wield' })
const LAMP = makeItemView({ id: 'obj-lamp', name: '등불', equipVerb: 'hold' })
const ITEMS = [ARMOR, SWORD, LAMP]

function renderWithInventory() {
  const user = userEvent.setup()
  const send = vi.fn<(data: string) => void>()
  const socket: SocketLike = { ...makeFakeSocket(), send }
  render(<App socketFactory={() => socket} />)
  driveToEntered(socket)
  emit(socket, inventorySnapshotEvent('entry', ITEMS))
  return { user, send, socket }
}

const commandTexts = () =>
  [...screen.getByRole('log', { name: '기록' }).querySelectorAll('[data-command] code')].map(
    (code) => code.textContent,
  )

// 같은 이름 '소지품'인 추천 버튼과 구분되게 region 역할로 한정한다.
function rowTexts(name: string): string[] {
  const region = screen.getByRole('region', { name: '소지품' })
  return within(within(region).getByRole('list', { name }))
    .getAllByRole('listitem')
    .map((li) => within(li).getByText(/\S/, { selector: 'span' }).textContent ?? '')
}

describe('App 소지품 착용 버튼', () => {
  it.each([
    { item: ARMOR, label: '입어', type: 'item:wear', slot: 0, worn: '몸 가죽갑옷' },
    { item: SWORD, label: '무장', type: 'item:wield', slot: 19, worn: '무기 장검' },
    { item: LAMP, label: '쥐어', type: 'item:hold', slot: 16, worn: '쥔물건 등불' },
  ])(
    '$label: 프레임 하나와 명령 줄이 나가고, 결과를 받으면 착용 장비로 옮겨 간다',
    async ({ item, label, type, slot, worn }) => {
      const { user, send, socket } = renderWithInventory()

      await user.click(within(carriedRow(item.name)).getByRole('button', { name: label }))

      expect(sentFramesOfType(send, type)).toEqual([{ type, objectId: item.id }])
      expect(commandTexts()).toEqual([`${item.name} ${label}`])

      emit(socket, { type: 'inventory:updated', items: [{ ...item, equipped: true, slot }] })

      expect(rowTexts('착용 장비')).toEqual([worn])
      expect(rowTexts('소지품')).toEqual(ITEMS.filter((it) => it !== item).map(({ name }) => name))
    },
  )
})
