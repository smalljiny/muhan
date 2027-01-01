import { render, screen } from '@testing-library/react'
import type { InventoryItemView, ItemEquipVerb, ItemUseVerb } from 'shared'
import { describe, expect, it } from 'vitest'

import { ITEM_EQUIP_VERBS, ITEM_USE_VERBS, SHOP_VERBS } from '../commandLine/commandText'
import { alignClocks } from '../test/alignedClock.testutil'
import { makeItemView } from '../test/inventoryFixtures.testutil'
import { enterAt, tapAt } from '../test/suggestionBar.testutil'
import { InventoryPanel, type InventoryPanelProps } from './InventoryPanel'

// 누르던 자리로 온 다른 일의 버튼을 누른 것을 본다. 자리를 재는 기준은 ExitRow.test.tsx가 더 본다.
// 한 화면에 이름이 같은 버튼이 하나뿐이게 소지품을 준다.

type Items = readonly InventoryItemView[]

const at = (x: number, y = 0) => ({ x, y })

const carried = (name: string, ids: readonly string[], useVerb?: ItemUseVerb): Items =>
  ids.map((id) => makeItemView({ id, name, useVerb }))
const wearable = (name: string, ids: readonly string[], equipVerb: ItemEquipVerb): Items =>
  ids.map((id) => makeItemView({ id, name, equipVerb }))
const worn = (name: string, id: string, slot: number): Items => [
  makeItemView({ id, name, equipped: true, slot }),
]

const RED = carried('빨간 물약', ['p1'], 'drink')
const BLUE = carried('파란 물약', ['p2'], 'drink')
const DAGGER = carried('단검', ['d1'])
const SHIELD = carried('방패', ['s1'])
const RING = wearable('금반지', ['e1'], 'wear')
const SWORD = wearable('장검', ['e2'], 'wield')
const LAMP = wearable('등불', ['e3'], 'hold')
const HELMET = worn('투구', 'h1', 6)
const ARMOR = worn('갑옷', 'a1', 0)

/** 소지품 패널을 그린다. sent는 보낸 일이다. */
function renderPanel(
  first: Items,
  guardsTaps?: boolean,
  place: Pick<InventoryPanelProps, 'facility' | 'appraisal'> = {},
) {
  const sent: string[] = []
  const send = (kind: string) => (id: string) => void sent.push(`${kind} ${id}`)
  const panel = (inventory: Items) => (
    <InventoryPanel
      inventory={inventory}
      onDropItem={send('버려')}
      onRemoveItem={send('벗어')}
      onEquipItem={(verb, id) => send(ITEM_EQUIP_VERBS[verb])(id)}
      onUseItem={(verb, id) => send(ITEM_USE_VERBS[verb])(id)}
      onTradeItem={(action, id) => {
        sent.push(`${SHOP_VERBS[action]} ${id}`)
        return true
      }}
      guardsTaps={guardsTaps}
      {...place}
    />
  )
  const { rerender } = render(panel(first))
  return { sent, show: (next: Items) => rerender(panel(next)) }
}

/** 5000에 (0, 0)에서 `빨간 물약`을 마시고, 그 자리에 `파란 물약`이 온 소지품으로 바꾼다. */
function renderDrunk(guardsTaps?: boolean) {
  const view = renderPanel(RED, guardsTaps)
  tapAt(5000, '마셔')
  view.show(BLUE)
  return view
}

alignClocks(0)

describe('InventoryPanel의 누르던 자리로 온 다른 일', () => {
  it.each<[string, [Items, string], [Items, string], string]>([
    ['마셔 뒤 다른 물약의 마셔', [RED, '마셔'], [BLUE, '마셔'], '마셔 p1'],
    ['버려 뒤 다른 물건의 버려', [DAGGER, '버려'], [SHIELD, '버려'], '버려 d1'],
    ['벗어 뒤 다른 장비의 벗어', [HELMET, '벗어'], [ARMOR, '벗어'], '벗어 h1'],
    ['마셔 뒤 다른 물건의 버려', [RED, '마셔'], [SHIELD, '버려'], '마셔 p1'],
    ['마셔 뒤 같은 물약의 버려', [RED, '마셔'], [RED, '버려'], '마셔 p1'],
    [
      '읽어 뒤 다른 두루마리의 읽어',
      [carried('귀환 두루마리', ['r1'], 'read'), '읽어'],
      [carried('해독 두루마리', ['r2'], 'read'), '읽어'],
      '읽어 r1',
    ],
    [
      '사용 뒤 다른 막대의 사용',
      [carried('불 막대', ['z1'], 'zap'), '사용'],
      [carried('얼음 막대', ['z2'], 'zap'), '사용'],
      '사용 z1',
    ],
    ['버려 뒤 착용 장비의 벗어', [DAGGER, '버려'], [HELMET, '벗어'], '버려 d1'],
    [
      '입어 뒤 다른 물건의 입어',
      [RING, '입어'],
      [wearable('은반지', ['e4'], 'wear'), '입어'],
      '입어 e1',
    ],
    [
      '무장 뒤 다른 무기의 무장',
      [SWORD, '무장'],
      [wearable('도끼', ['e5'], 'wield'), '무장'],
      '무장 e2',
    ],
    [
      '쥐어 뒤 다른 물건의 쥐어',
      [LAMP, '쥐어'],
      [wearable('횃불', ['e6'], 'hold'), '쥐어'],
      '쥐어 e3',
    ],
    ['입어 뒤 다른 물건의 버려', [RING, '입어'], [SHIELD, '버려'], '입어 e1'],
    ['무장 뒤 다른 물건의 버려', [SWORD, '무장'], [SHIELD, '버려'], '무장 e2'],
    ['쥐어 뒤 다른 물건의 버려', [LAMP, '쥐어'], [SHIELD, '버려'], '쥐어 e3'],
    ['입어 뒤 물약의 마셔', [RING, '입어'], [RED, '마셔'], '입어 e1'],
    ['무장 뒤 물약의 마셔', [SWORD, '무장'], [RED, '마셔'], '무장 e2'],
    ['쥐어 뒤 물약의 마셔', [LAMP, '쥐어'], [RED, '마셔'], '쥐어 e3'],
    ['입어 뒤 같은 물건의 버려', [RING, '입어'], [RING, '버려'], '입어 e1'],
    ['입어 뒤 착용 장비의 벗어', [RING, '입어'], [HELMET, '벗어'], '입어 e1'],
    ['버려 뒤 다른 물건의 입어', [DAGGER, '버려'], [RING, '입어'], '버려 d1'],
  ])('막는다: %s', (_name, [before, pressed], [after, arrived], expected) => {
    const { sent, show } = renderPanel(before, true)
    tapAt(5000, pressed)
    show(after)
    tapAt(5100, arrived)
    expect(sent).toEqual([expected])
  })

  it.each<[string, number, number, { x: number; y: number }]>([
    ['699ms에 누른 것', 5699, 1, at(0)],
    ['옆으로 23px 떨어진 것', 5100, 1, at(23)],
    ['아래로 23px 떨어진 것', 5100, 1, at(0, 23)],
    ['detail이 2인 것', 5100, 2, at(0)],
  ])('%s은 보내지 않는다', (_name, ms, detail, spot) => {
    const { sent } = renderDrunk(true)
    tapAt(ms, '마셔', detail, spot)
    expect(sent).toEqual(['마셔 p1'])
  })

  it.each<[string, number, { x: number; y: number }]>([
    ['700ms에 누른 것', 5700, at(0)],
    ['옆으로 24px 떨어진 것', 5100, at(24)],
    ['아래로 24px 떨어진 것', 5100, at(0, 24)],
  ])('%s은 보낸다', (_name, ms, spot) => {
    const { sent } = renderDrunk(true)
    tapAt(ms, '마셔', 1, spot)
    expect(sent).toEqual(['마셔 p1', '마셔 p2'])
  })

  it('막은 누름부터 다시 재어 700ms를 쉬어야 보낸다', () => {
    const { sent } = renderDrunk(true)
    tapAt(5699, '마셔')
    tapAt(6398, '마셔')
    expect(sent).toEqual(['마셔 p1'])

    tapAt(7098, '마셔')
    expect(sent).toEqual(['마셔 p1', '마셔 p2'])
  })
})

describe('InventoryPanel의 막지 않는 누름', () => {
  it('첫 누름은 바로 보낸다', () => {
    const { sent } = renderPanel(RED, true)
    tapAt(0, '마셔')
    expect(sent).toEqual(['마셔 p1'])
  })

  // 누를 때마다 objectId와 행의 글(개수나 부위)이 바뀐다.
  it.each<[string, string, readonly Items[], string[]]>([
    [
      '묶음의 마셔',
      '마셔',
      [['p1', 'p2', 'p3'], ['p2', 'p3'], ['p3']].map((ids) => carried('빨간 물약', ids, 'drink')),
      ['마셔 p1', '마셔 p2', '마셔 p3'],
    ],
    [
      '묶음의 버려',
      '버려',
      [['d1', 'd2'], ['d2']].map((ids) => carried('단검', ids)),
      ['버려 d1', '버려 d2'],
    ],
    [
      '묶음의 입어',
      '입어',
      [['e1', 'e2'], ['e2']].map((ids) => wearable('금반지', ids, 'wear')),
      ['입어 e1', '입어 e2'],
    ],
    [
      '묶음의 무장',
      '무장',
      [['e1', 'e2'], ['e2']].map((ids) => wearable('장검', ids, 'wield')),
      ['무장 e1', '무장 e2'],
    ],
    [
      '묶음의 쥐어',
      '쥐어',
      [['e1', 'e2'], ['e2']].map((ids) => wearable('등불', ids, 'hold')),
      ['쥐어 e1', '쥐어 e2'],
    ],
    [
      '이름은 같고 부위가 다른 장비의 벗어',
      '벗어',
      [worn('염주', 'n1', 3), worn('염주', 'n2', 16)],
      ['벗어 n1', '벗어 n2'],
    ],
  ])('%s는 이어 눌러도 보낸다', (_name, pressed, [first = [], ...rest], expected) => {
    const { sent, show } = renderPanel(first, true)
    tapAt(5000, pressed)
    rest.forEach((next, index) => {
      show(next)
      tapAt(5100 + index * 100, pressed)
    })
    expect(sent).toEqual(expected)
  })

  it('키보드로 누른 것은 막는 동안에도 보내고, 손가락의 누름은 그대로 막는다', async () => {
    const { sent } = renderDrunk(true)
    await enterAt(5100, '마셔')
    expect(sent).toEqual(['마셔 p1', '마셔 p2'])

    tapAt(5200, '마셔')
    expect(sent).toEqual(['마셔 p1', '마셔 p2'])
  })

  it('막는 속성을 주지 않으면 바로 보낸다', () => {
    const { sent } = renderDrunk()
    tapAt(5100, '마셔')
    expect(sent).toEqual(['마셔 p1', '마셔 p2'])
  })
})

// 마우스로 쓰는 화면이라 막으라고 하지 않아도(guardsTaps가 거짓) 전당포와 수리점에서는 막는다. 줄이 닫히며 아래 행이
// 누르던 자리로 올라온다.
describe('InventoryPanel의 전당포와 수리점에서 누르던 자리로 온 다른 일', () => {
  /** 5000에 `가치`를 눌러, 이미 받은 값으로 묻는 줄을 연다. */
  const renderAsked = (facility: 'pawn' | 'repair' = 'pawn') => {
    const appraisal = { objectId: 'e2', kind: facility, amount: 50 }
    const view = renderPanel(SWORD, false, { facility, appraisal })
    tapAt(5000, '가치')
    expect(view.sent).toEqual(['가치 e2'])
    return view
  }

  it.each<['pawn' | 'repair', string, string[]]>([
    ['pawn', '팔아', ['가치 e2', '팔아 e2']],
    ['repair', '수리', ['가치 e2', '수리 e2']],
    ['pawn', '그만두기', ['가치 e2']],
  ])('%s: %s 뒤 다음 행의 버려를 막고, 700ms를 쉬면 보낸다', (facility, pressed, expected) => {
    const { sent, show } = renderAsked(facility)
    tapAt(6000, pressed)
    expect(sent).toEqual(expected)
    show(SHIELD)

    tapAt(6100, '버려')
    expect(sent).toEqual(expected)

    tapAt(6800, '버려')
    expect(sent).toEqual([...expected, '버려 s1'])
  })

  it('가치 뒤 같은 자리로 온 그만두기를 막고, 700ms를 쉬면 닫는다', () => {
    renderAsked()
    tapAt(5100, '그만두기')
    expect(screen.getByRole('group', { name: '장검' })).toBeInTheDocument()

    tapAt(5800, '그만두기')
    expect(screen.queryByRole('group', { name: '장검' })).toBeNull()
  })

  it.each<['pawn' | 'repair', string]>([
    ['pawn', '팔아'],
    ['repair', '수리'],
  ])('%s: 가치 뒤 같은 자리로 온 %s를 막는다', (facility, label) => {
    const { sent } = renderAsked(facility)
    tapAt(5100, label)

    expect(sent).toEqual(['가치 e2'])
  })

  it('같은 행의 가치는 이어 눌러도 보낸다', () => {
    const { sent } = renderAsked()
    tapAt(5100, '가치')

    expect(sent).toEqual(['가치 e2', '가치 e2'])
  })

  // 처음부터 통과하는 회귀 시험이다.
  it('시설이 없으면 막으라고 하지 않은 패널은 막지 않는다', () => {
    const { sent, show } = renderPanel(DAGGER, false, { facility: null, appraisal: null })
    tapAt(5000, '버려')
    show(SHIELD)
    tapAt(5100, '버려')

    expect(sent).toEqual(['버려 d1', '버려 s1'])
  })
})
