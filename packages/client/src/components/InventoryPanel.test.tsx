import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { InventoryItemView } from 'shared'
import { describe, expect, it } from 'vitest'

import { inventorySnapshotEvent, makeItemView } from '../test/inventoryFixtures.testutil'
import { describeEvent } from './describeEvent'
import { InventoryPanel } from './InventoryPanel'

function carried(id: string, name: string): InventoryItemView {
  return makeItemView({ id, name, equipped: false, slot: null })
}

function worn(id: string, name: string, slot: number): InventoryItemView {
  return makeItemView({ id, name, equipped: true, slot })
}

function itemTexts(listName: string): string[] {
  const list = screen.getByRole('list', { name: listName })
  return within(list)
    .getAllByRole('listitem')
    .map((li) => li.textContent ?? '')
}

// 구역 제목 바로 뒤 요소의 텍스트 — 빈 문구가 어느 구역에 붙었는지 확인한다.
function sectionBodyText(headingName: string): string {
  const heading = screen.getByRole('heading', { name: headingName })
  return heading.nextElementSibling?.textContent ?? ''
}

describe('InventoryPanel', () => {
  it('region "소지품"이고 라이브 영역이 아니며 listbox·grid 역할이 없다', () => {
    const { container } = render(
      <InventoryPanel inventory={[worn('w', '투구', 6), carried('c', '단검')]} />,
    )

    const panel = screen.getByRole('region', { name: '소지품' })
    expect(panel).not.toHaveAttribute('aria-live')
    expect(container.querySelector('[aria-live]')).toBeNull()
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
    expect(screen.queryByRole('grid')).not.toBeInTheDocument()
  })

  it('inventory가 null이면 대기 문구만 보이고 목록이 없다', () => {
    render(<InventoryPanel inventory={null} />)

    const panel = screen.getByRole('region', { name: '소지품' })
    expect(within(panel).getByText('소지품 정보를 기다리는 중…')).toBeInTheDocument()
    expect(within(panel).queryByRole('list')).not.toBeInTheDocument()
  })

  it('착용품이 없으면 착용 구역에 "걸치고 있는 것이 없습니다."를 보인다', () => {
    render(<InventoryPanel inventory={[carried('c', '단검')]} />)

    expect(screen.getByText('걸치고 있는 것이 없습니다.')).toBeInTheDocument()
    expect(screen.queryByRole('list', { name: '착용 장비' })).not.toBeInTheDocument()
    expect(itemTexts('소지품')).toEqual(['단검'])
  })

  it('소지품이 없으면 소지품 구역에 "없음."을 보인다', () => {
    render(<InventoryPanel inventory={[worn('w', '투구', 6)]} />)

    expect(screen.getByText('없음.')).toBeInTheDocument()
    expect(screen.queryByRole('list', { name: '소지품' })).not.toBeInTheDocument()
    expect(itemTexts('착용 장비')).toEqual(['머리 투구'])
  })

  it('빈 인벤이면 두 빈 문구를 각 구역에 착용 장비 → 소지품 순으로 보인다', () => {
    render(<InventoryPanel inventory={[]} />)

    expect(screen.getAllByRole('heading').map((h) => h.textContent)).toEqual([
      '착용 장비',
      '소지품',
    ])
    expect(sectionBodyText('착용 장비')).toBe('걸치고 있는 것이 없습니다.')
    expect(sectionBodyText('소지품')).toBe('없음.')
  })

  it('구역 제목 "착용 장비"·"소지품"을 heading으로 둔다', () => {
    render(<InventoryPanel inventory={[]} />)

    expect(screen.getByRole('heading', { name: '착용 장비' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: '소지품' })).toBeInTheDocument()
  })

  it('착용 장비 listitem은 오라클 순서의 라벨 + 이름이다', () => {
    render(
      <InventoryPanel
        inventory={[
          worn('w1', '장검', 19),
          carried('c', '단검'),
          worn('w2', '갑옷', 0),
          worn('w3', '투구', 6),
          worn('w4', '반지', 8),
        ]}
      />,
    )

    expect(itemTexts('착용 장비')).toEqual(['머리 투구', '몸 갑옷', '손가락 반지', '무기 장검'])
  })

  it('착용품 이름은 소지품 목록에 나오지 않는다', () => {
    render(<InventoryPanel inventory={[worn('w', '투구', 6), carried('c', '단검')]} />)

    const texts = itemTexts('소지품')
    expect(texts).toEqual(['단검'])
    expect(texts.some((text) => text.includes('투구'))).toBe(false)
  })

  describe('소지품 묶음은 describeEvent reason:list 문구와 같다', () => {
    it.each<[string, InventoryItemView[], string[]]>([
      [
        '이웃한 같은 이름 묶음',
        [carried('a', '단검'), carried('b', '단검'), carried('c', '물약')],
        ['단검 2개', '물약'],
      ],
      [
        '떨어진 같은 이름은 따로',
        [carried('a', '단검'), carried('b', '물약'), carried('c', '단검')],
        ['단검', '물약', '단검'],
      ],
      [
        '착용품 사이의 같은 이름은 묶인다',
        [carried('a', '단검'), worn('w', '투구', 6), carried('b', '단검'), carried('c', '물약')],
        ['단검 2개', '물약'],
      ],
    ])('%s', (_, items, expected) => {
      render(<InventoryPanel inventory={items} />)

      const texts = itemTexts('소지품')
      expect(texts).toEqual(expected)
      expect(describeEvent(inventorySnapshotEvent('list', items))).toBe(
        `소지품: ${texts.join(', ')}.`,
      )
    })

    it('소지품이 없으면 describeEvent "소지품: 없음." ↔ 패널 "없음."', () => {
      const items = [worn('w', '투구', 6)]
      render(<InventoryPanel inventory={items} />)

      const panel = screen.getByRole('region', { name: '소지품' })
      expect(within(panel).getByText('없음.')).toBeInTheDocument()
      expect(describeEvent(inventorySnapshotEvent('list', items))).toBe('소지품: 없음.')
    })
  })
})

// 미착용 행 `버려` 버튼(#224 G7 D11) — 묶음 행은 첫 항목 하나만 버린다. onDropItem이 없으면 읽기 전용이다.
describe('InventoryPanel 버려 버튼', () => {
  const items = [
    carried('a', '단검'),
    carried('b', '단검'),
    worn('w', '투구', 6),
    carried('c', '물약'),
  ]

  function carriedRows(): HTMLElement[] {
    return within(screen.getByRole('list', { name: '소지품' })).getAllByRole('listitem')
  }

  function dropButtonOf(row: HTMLElement | undefined): HTMLElement {
    if (row === undefined) throw new Error('소지품 행이 없다')
    return within(row).getByRole('button', { name: '버려' })
  }

  it('미착용 행마다 버려 버튼을 두고 착용 구역에는 두지 않는다', () => {
    render(<InventoryPanel inventory={items} onDropItem={() => undefined} disabled={false} />)

    expect(carriedRows().map(dropButtonOf)).toHaveLength(2)
    const equipped = screen.getByRole('list', { name: '착용 장비' })
    expect(within(equipped).queryByRole('button')).not.toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: '버려' })).toHaveLength(2)
  })

  it('클릭하면 그 행 묶음의 첫 항목 id로 onDropItem을 부른다', async () => {
    const user = userEvent.setup()
    const dropped: string[] = []
    render(
      <InventoryPanel inventory={items} onDropItem={(id) => dropped.push(id)} disabled={false} />,
    )

    await user.click(dropButtonOf(carriedRows()[0]))
    await user.click(dropButtonOf(carriedRows()[1]))

    expect(dropped).toEqual(['a', 'c'])
  })

  it('disabled면 버려 버튼이 비활성이고 눌러도 onDropItem을 부르지 않는다', async () => {
    const user = userEvent.setup()
    const dropped: string[] = []
    render(<InventoryPanel inventory={items} onDropItem={(id) => dropped.push(id)} disabled />)

    for (const button of screen.getAllByRole('button', { name: '버려' })) {
      expect(button).toBeDisabled()
    }
    await user.click(dropButtonOf(carriedRows()[0]))
    expect(dropped).toEqual([])
  })

  it('소지품이 없으면 버려 버튼이 없다', () => {
    render(
      <InventoryPanel
        inventory={[worn('w', '투구', 6)]}
        onDropItem={() => undefined}
        disabled={false}
      />,
    )

    expect(screen.queryByRole('button', { name: '버려' })).not.toBeInTheDocument()
  })

  it('onDropItem을 주지 않으면 버튼 없는 읽기 전용 목록이다', () => {
    render(<InventoryPanel inventory={items} />)

    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })
})
