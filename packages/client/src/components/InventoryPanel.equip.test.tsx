import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { InventoryItemView, ItemEquipVerb } from 'shared'
import { describe, expect, it } from 'vitest'

import { makeItemView } from '../test/inventoryFixtures.testutil'
import { InventoryPanel, type InventoryPanelProps } from './InventoryPanel'

// 소지품 행의 착용 버튼(equip-buttons 스펙 §3.3) — 뷰의 equipVerb로 `입어`, `무장`, `쥐어` 가운데 하나를 둔다.

const ITEMS: readonly InventoryItemView[] = [
  makeItemView({ id: 'a1', name: '금반지', equipVerb: 'wear' }),
  makeItemView({ id: 'a2', name: '금반지', equipVerb: 'wear' }),
  makeItemView({ id: 'b', name: '장검', equipVerb: 'wield' }),
  makeItemView({ id: 'c', name: '등불', equipVerb: 'hold' }),
]
const BLADE_POTION = makeItemView({
  id: 'd',
  name: '독 묻은 칼',
  equipVerb: 'wield',
  useVerb: 'drink',
})

type EquipCall = readonly [ItemEquipVerb, string]

function renderPanel(
  inventory: readonly InventoryItemView[],
  props: Partial<InventoryPanelProps> = {},
) {
  const calls: EquipCall[] = []
  render(
    <InventoryPanel
      inventory={inventory}
      onDropItem={() => undefined}
      onRemoveItem={() => undefined}
      onEquipItem={(verb, id) => calls.push([verb, id])}
      onUseItem={() => undefined}
      {...props}
    />,
  )
  return calls
}

function rowButtons(name: string): (string | null)[] {
  const row = screen.getByText(name).closest('li')
  if (row === null) throw new Error(`행이 없다: ${name}`)
  return within(row)
    .getAllByRole('button')
    .map((it) => it.textContent)
}

const equipButtons = () => screen.queryAllByRole('button', { name: /입어|무장|쥐어/ })

describe('InventoryPanel 착용 버튼', () => {
  it('종류마다 버튼 하나를 버려 뒤에 둔다', () => {
    renderPanel(ITEMS)

    expect(rowButtons('금반지 2개')).toEqual(['버려', '입어'])
    expect(rowButtons('장검')).toEqual(['버려', '무장'])
    expect(rowButtons('등불')).toEqual(['버려', '쥐어'])
  })

  it('사용 동사도 있으면 착용 버튼이 사용 버튼의 앞이다', () => {
    renderPanel([BLADE_POTION])

    expect(rowButtons('독 묻은 칼')).toEqual(['버려', '무장', '마셔'])
  })

  it('누르면 그 행의 착용 동사와 묶음 첫 항목의 id를 넘긴다', async () => {
    const user = userEvent.setup()
    const calls = renderPanel(ITEMS)

    await user.click(screen.getByRole('button', { name: '입어' }))
    await user.click(screen.getByRole('button', { name: '무장' }))
    await user.click(screen.getByRole('button', { name: '쥐어' }))

    expect(calls).toEqual([
      ['wear', 'a1'],
      ['wield', 'b'],
      ['hold', 'c'],
    ])
  })

  it('disabled면 누를 수 없다', async () => {
    const user = userEvent.setup()
    const calls = renderPanel(ITEMS, { disabled: true })

    expect(equipButtons()).toHaveLength(3)
    for (const it of equipButtons()) {
      expect(it).toBeDisabled()
      await user.click(it)
    }
    expect(calls).toEqual([])
  })
})

// 처음부터 통과하는 회귀 시험이다.
describe('InventoryPanel 착용 버튼이 없는 때', () => {
  it('착용 동사가 없는 물건', () => {
    renderPanel([
      makeItemView({ id: 'k', name: '열쇠' }),
      makeItemView({ id: 'p', name: '회복약', useVerb: 'drink' }),
    ])

    expect(rowButtons('열쇠')).toEqual(['버려'])
    expect(rowButtons('회복약')).toEqual(['버려', '마셔'])
  })

  it('동작을 주지 않은 패널', () => {
    renderPanel(ITEMS, { onEquipItem: undefined })

    expect(equipButtons()).toEqual([])
  })

  it('이미 착용한 물건', () => {
    renderPanel(ITEMS.map((item, index) => ({ ...item, equipped: true, slot: index })))

    expect(screen.getAllByRole('button', { name: '벗어' })).toHaveLength(ITEMS.length)
    expect(equipButtons()).toEqual([])
  })
})
