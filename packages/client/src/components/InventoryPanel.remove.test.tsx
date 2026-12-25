import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { InventoryItemView } from 'shared'
import { describe, expect, it } from 'vitest'

import { makeItemView } from '../test/inventoryFixtures.testutil'
import { InventoryPanel } from './InventoryPanel'

// 착용 행 `벗어` 버튼(스펙 D16·§3.4 T-C5) — 착용 행마다 그 항목 id를 넘긴다. onRemoveItem이 없으면 읽기 전용이다.
// 입기·무장·쥐기는 소지품 뷰에 wearflag가 없어 버튼으로 고르지 않는다(명령 입력란).

function carried(id: string, name: string): InventoryItemView {
  return makeItemView({ id, name, equipped: false, slot: null })
}

function worn(id: string, name: string, slot: number): InventoryItemView {
  return makeItemView({ id, name, equipped: true, slot })
}

const ITEMS = [worn('s', '장검', 19), carried('a', '단검'), worn('h', '투구', 6)]

function equippedRows(): HTMLElement[] {
  return within(screen.getByRole('list', { name: '착용 장비' })).getAllByRole('listitem')
}

function removeButtonOf(row: HTMLElement | undefined): HTMLElement {
  if (row === undefined) throw new Error('착용 행이 없다')
  return within(row).getByRole('button', { name: '벗어' })
}

describe('InventoryPanel 벗어 버튼', () => {
  it('착용 행마다 라벨·이름 span과 벗어 버튼을 두고 소지품 행에는 두지 않는다', () => {
    render(<InventoryPanel inventory={ITEMS} onRemoveItem={() => undefined} disabled={false} />)

    const rows = equippedRows()
    expect(rows.map(removeButtonOf)).toHaveLength(2)
    // 라벨·이름은 span 하나에 있어 getByText('머리 투구')가 맞는다(App.panels.test 선례).
    expect(within(rows[0] ?? document.body).getByText('머리 투구').tagName).toBe('SPAN')
    expect(within(rows[1] ?? document.body).getByText('무기 장검').tagName).toBe('SPAN')
    const carriedList = screen.getByRole('list', { name: '소지품' })
    expect(within(carriedList).queryByRole('button', { name: '벗어' })).not.toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: '벗어' })).toHaveLength(2)
  })

  it('클릭하면 그 착용 항목 id로 onRemoveItem을 부른다', async () => {
    const user = userEvent.setup()
    const removed: string[] = []
    render(
      <InventoryPanel inventory={ITEMS} onRemoveItem={(id) => removed.push(id)} disabled={false} />,
    )

    await user.click(removeButtonOf(equippedRows()[1]))
    await user.click(removeButtonOf(equippedRows()[0]))

    expect(removed).toEqual(['s', 'h'])
  })

  it('disabled면 벗어 버튼이 비활성이고 눌러도 onRemoveItem을 부르지 않는다', async () => {
    const user = userEvent.setup()
    const removed: string[] = []
    render(<InventoryPanel inventory={ITEMS} onRemoveItem={(id) => removed.push(id)} disabled />)

    for (const button of screen.getAllByRole('button', { name: '벗어' })) {
      expect(button).toBeDisabled()
    }
    await user.click(removeButtonOf(equippedRows()[0]))
    expect(removed).toEqual([])
  })

  it('onRemoveItem이 없으면 착용 행에 버튼이 없다', () => {
    render(<InventoryPanel inventory={ITEMS} onDropItem={() => undefined} disabled={false} />)

    const equipped = screen.getByRole('list', { name: '착용 장비' })
    expect(within(equipped).queryByRole('button')).not.toBeInTheDocument()
    expect(equippedRows().map((li) => li.textContent)).toEqual(['머리 투구', '무기 장검'])
  })

  it('착용품이 없으면 벗어 버튼이 없다', () => {
    render(
      <InventoryPanel
        inventory={[carried('a', '단검')]}
        onRemoveItem={() => undefined}
        disabled={false}
      />,
    )

    expect(screen.queryByRole('button', { name: '벗어' })).not.toBeInTheDocument()
  })
})
