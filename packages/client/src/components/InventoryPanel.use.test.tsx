import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { InventoryItemView, ItemUseVerb } from 'shared'
import { describe, expect, it } from 'vitest'

import { makeItemView } from '../test/inventoryFixtures.testutil'
import { InventoryPanel } from './InventoryPanel'

// 소지품 행 종류별 사용 버튼(#205 G7·T12.2) — 뷰의 useVerb(v29)로 물약 `마셔`·두루마리 `읽어`·막대 `사용`을 단다.
// 그 밖의 종류(무기·방어구·열쇠 등, useVerb 생략)에는 사용 버튼이 없다. 대상 없는 버튼이다(objectId만 넘긴다).

function carried(id: string, name: string, useVerb?: ItemUseVerb): InventoryItemView {
  const base = makeItemView({ id, name })
  return useVerb === undefined ? base : { ...base, useVerb }
}

const ITEMS: readonly InventoryItemView[] = [
  carried('p1', '회복약', 'drink'),
  carried('p2', '회복약', 'drink'),
  makeItemView({ id: 's', name: '장검', equipped: true, slot: 19 }),
  carried('r', '귀환서', 'read'),
  carried('w', '목탁', 'zap'),
  carried('k', '열쇠'),
]

type UseCall = readonly [ItemUseVerb, string]

function renderPanel(calls: UseCall[], disabled = false) {
  render(
    <InventoryPanel
      inventory={ITEMS}
      onDropItem={() => undefined}
      onUseItem={(verb, id) => calls.push([verb, id])}
      disabled={disabled}
    />,
  )
}

function rowButtons(name: string): (string | null)[] {
  const row = within(screen.getByRole('list', { name: '소지품' }))
    .getAllByRole('listitem')
    .find((li) => li.textContent?.includes(name) === true)
  if (row === undefined) throw new Error(`소지품 행이 없다: ${name}`)
  return within(row)
    .getAllByRole('button')
    .map((b) => b.textContent)
}

describe('InventoryPanel 종류별 사용 버튼', () => {
  it('물약 마셔·두루마리 읽어·막대 사용을 버려 뒤에 달고 그 밖의 종류에는 달지 않는다', () => {
    renderPanel([])

    expect(rowButtons('회복약')).toEqual(['버려', '마셔'])
    expect(rowButtons('귀환서')).toEqual(['버려', '읽어'])
    expect(rowButtons('목탁')).toEqual(['버려', '사용'])
    expect(rowButtons('열쇠')).toEqual(['버려'])
  })

  it('착용 장비 구역에는 사용 버튼을 두지 않는다', () => {
    renderPanel([])

    const equipped = screen.getByRole('list', { name: '착용 장비' })
    expect(within(equipped).queryAllByRole('button')).toEqual([])
  })

  it('클릭하면 그 행의 사용 동사와 묶음 첫 항목 id로 onUseItem을 부른다', async () => {
    const user = userEvent.setup()
    const calls: UseCall[] = []
    renderPanel(calls)

    await user.click(screen.getByRole('button', { name: '마셔' }))
    await user.click(screen.getByRole('button', { name: '읽어' }))
    await user.click(screen.getByRole('button', { name: '사용' }))

    expect(calls).toEqual([
      ['drink', 'p1'],
      ['read', 'r'],
      ['zap', 'w'],
    ])
  })

  it('행 문구는 버튼과 나뉜 span이고 textContent는 이름·버튼 라벨을 공백으로 잇는다', () => {
    renderPanel([])

    const potion = screen.getByText('회복약 2개')
    expect(potion.tagName).toBe('SPAN')
    expect(potion.closest('li')?.textContent).toBe('회복약 2개 버려 마셔')
  })

  it('disabled면 사용 버튼이 비활성이고 눌러도 onUseItem을 부르지 않는다', async () => {
    const user = userEvent.setup()
    const calls: UseCall[] = []
    renderPanel(calls, true)

    const drink = screen.getByRole('button', { name: '마셔' })
    expect(drink).toBeDisabled()
    await user.click(drink)
    expect(calls).toEqual([])
  })

  it('onUseItem을 주지 않으면 사용 버튼이 없다', () => {
    render(<InventoryPanel inventory={ITEMS} onDropItem={() => undefined} />)

    expect(screen.queryByRole('button', { name: /마셔|읽어|사용/ })).not.toBeInTheDocument()
  })
})
