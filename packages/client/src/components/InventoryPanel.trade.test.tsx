import { fireEvent, render, screen, within } from '@testing-library/react'
import type { InventoryItemView } from 'shared'
import { StrictMode } from 'react'
import { describe, expect, it } from 'vitest'

import { makeItemView } from '../test/inventoryFixtures.testutil'
import type { Appraisal } from '../transport/appraisalState'
import { InventoryPanel, type InventoryPanelProps } from './InventoryPanel'

// 전당포와 수리점의 소지품 행에서 값을 묻고 팔거나 고치는 줄(pawn-repair-buttons 스펙 §3.4). 여기서는 막음에 걸리지 않게
// 키보드로 누른 click만 낸다. 누르던 자리의 막음은 InventoryPanel.tapGuard.test.tsx가 본다.

type Props = Partial<InventoryPanelProps>

const DAGGERS = ['d1', 'd2'].map((id) => makeItemView({ id, name: '단검', equipVerb: 'wield' }))
const ARMOR = makeItemView({ id: 'a1', name: '가죽갑옷', equipVerb: 'wear' })
const POTION = makeItemView({ id: 'p1', name: '회복약', useVerb: 'drink' })
const HELMET = makeItemView({ id: 'h1', name: '투구', equipped: true, slot: 6, equipVerb: 'wear' })
const ITEMS: readonly InventoryItemView[] = [...DAGGERS, ARMOR, POTION, HELMET]

const WAITING = '값을 묻는 중…'
const PAWN_TEXT = '50냥에 팔까요?'
const REPAIR_TEXT = '수리비는 50냥입니다. 고치다 부서질 수 있습니다.'

const valueOf = (objectId: string, kind: Appraisal['kind'] = 'pawn', amount = 50): Appraisal => ({
  objectId,
  kind,
  amount,
})

/** 전당포의 소지품 패널을 그린다. calls는 보낸 일이고, 거절할 일을 rejected에 넣으면 보내지 못한 것이 된다. */
function renderTrade(first: Props = {}) {
  const calls: string[] = []
  const rejected = new Set<string>()
  const send = (action: string, id: string) => {
    calls.push(`${action} ${id}`)
    return !rejected.has(action)
  }
  let props: InventoryPanelProps = {
    inventory: ITEMS,
    onDropItem: (id) => void send('drop', id),
    onRemoveItem: () => undefined,
    onEquipItem: () => undefined,
    onUseItem: () => undefined,
    onTradeItem: send,
    facility: 'pawn',
    appraisal: null,
    ...first,
  }
  const { rerender } = render(<InventoryPanel {...props} />, { wrapper: StrictMode })
  const update = (next: Props) => {
    props = { ...props, ...next }
    rerender(<InventoryPanel {...props} />)
  }
  return { calls, rejected, update }
}

const row = (text: string) => {
  const found = screen.getByText(text).closest('li')
  if (found === null) throw new Error(`행이 없다: ${text}`)
  return found
}
const rowButton = (text: string, name: string) => within(row(text)).getByRole('button', { name })
const labels = (root: HTMLElement) =>
  within(root)
    .queryAllByRole('button')
    .map((it) => it.textContent)
const groups = () => screen.queryAllByRole('group')
/** 하나뿐인 묻는 줄. */
const line = () => screen.getByRole('group')
const lineText = () => within(line()).getByText(/\S/, { selector: 'span' }).textContent
const press = (button: HTMLElement) => fireEvent.click(button)
const ask = (text: string) => press(rowButton(text, '가치'))
const answer = (name: string) => press(within(line()).getByRole('button', { name }))

describe('InventoryPanel의 가치 버튼', () => {
  it('전당포에서는 모든 소지품 행의 마지막에 있고 착용 장비에는 없다', () => {
    renderTrade()

    expect(labels(row('단검 2개'))).toEqual(['버려', '무장', '가치'])
    expect(labels(row('가죽갑옷'))).toEqual(['버려', '입어', '가치'])
    expect(labels(row('회복약'))).toEqual(['버려', '마셔', '가치'])
    expect(labels(row('머리 투구'))).toEqual(['벗어'])
  })

  it('수리점에서는 착용 동사가 있는 소지품 행에만 있다', () => {
    renderTrade({ facility: 'repair' })

    expect(labels(row('단검 2개'))).toEqual(['버려', '무장', '가치'])
    expect(labels(row('가죽갑옷'))).toEqual(['버려', '입어', '가치'])
    expect(labels(row('회복약'))).toEqual(['버려', '마셔'])
    expect(labels(row('머리 투구'))).toEqual(['벗어'])
  })

  // 처음부터 통과하는 회귀 시험이다.
  it.each<[string, Props]>([
    ['시설이 없으면', { facility: null }],
    ['시설을 주지 않으면', { facility: undefined }],
    ['동작을 주지 않으면', { onTradeItem: undefined }],
  ])('%s 없다', (_name, props) => {
    renderTrade({ ...props, appraisal: valueOf('d1') })

    expect(screen.queryByRole('button', { name: '가치' })).toBeNull()
    expect(groups()).toEqual([])
  })
})

describe('InventoryPanel의 묻는 줄 — 글', () => {
  it('값을 받기 전에는 묻는 중이고 그만두기만 있다', () => {
    renderTrade()
    ask('단검 2개')

    expect(lineText()).toBe(WAITING)
    expect(labels(line())).toEqual(['그만두기'])
  })

  it.each<[string, Props, string, string, string]>([
    ['전당포의 묶음', {}, '단검 2개', `하나를 ${PAWN_TEXT}`, '팔아'],
    ['전당포의 하나', {}, '가죽갑옷', PAWN_TEXT, '팔아'],
    ['수리점의 묶음', { facility: 'repair' }, '단검 2개', REPAIR_TEXT, '수리'],
    ['수리점의 하나', { facility: 'repair' }, '가죽갑옷', REPAIR_TEXT, '수리'],
  ])('%s: 값을 받으면 값과 버튼이 나온다', (_name, props, text, expected, action) => {
    const { update } = renderTrade(props)
    ask(text)
    expect(lineText()).toBe(WAITING)

    const objectId = text === '가죽갑옷' ? 'a1' : 'd1'
    update({ appraisal: valueOf(objectId, props.facility ?? 'pawn') })

    expect(lineText()).toBe(expected)
    expect(labels(line())).toEqual([action, '그만두기'])
  })

  it('큰 값도 로그처럼 받은 그대로 적는다', () => {
    renderTrade({ appraisal: valueOf('a1', 'pawn', 1234567) })
    ask('가죽갑옷')

    expect(lineText()).toBe('1234567냥에 팔까요?')
  })

  it.each<[string, Props]>([
    ['다른 물건의 값', { appraisal: valueOf('a1') }],
    ['묶음 둘째 물건의 값', { appraisal: valueOf('d2') }],
    ['전당포에서 수리점의 값', { appraisal: valueOf('d1', 'repair') }],
    ['수리점에서 전당포의 값', { facility: 'repair', appraisal: valueOf('d1') }],
  ])('%s은 쓰지 않고 묻는 중이다', (_name, props) => {
    renderTrade(props)
    ask('단검 2개')

    expect(lineText()).toBe(WAITING)
    expect(labels(line())).toEqual(['그만두기'])
  })

  it('값을 본 뒤 다른 물건의 값이 오면 다시 묻는 중이다', () => {
    const { update } = renderTrade({ appraisal: valueOf('d1') })
    ask('단검 2개')
    expect(labels(line())).toEqual(['팔아', '그만두기'])

    update({ appraisal: valueOf('a1') })

    expect(lineText()).toBe(WAITING)
    expect(labels(line())).toEqual(['그만두기'])
  })
})

describe('InventoryPanel의 묻는 줄 — 여닫기', () => {
  it('묶음 첫 물건의 id로 묻고, 그 행에 물건의 이름을 가진 줄을 연다', () => {
    const { calls } = renderTrade()
    expect(rowButton('단검 2개', '가치')).toHaveAttribute('aria-expanded', 'false')

    ask('단검 2개')

    expect(calls).toEqual(['value d1'])
    expect(row('단검 2개')).toContainElement(screen.getByRole('group', { name: '단검' }))
    expect(rowButton('단검 2개', '가치')).toHaveAttribute('aria-expanded', 'true')
    expect(rowButton('가죽갑옷', '가치')).toHaveAttribute('aria-expanded', 'false')
  })

  it('보내지 못하면 열지 않고, 열려 있던 줄은 그대로다', () => {
    const { calls, rejected } = renderTrade()
    rejected.add('value')
    ask('단검 2개')
    expect(calls).toEqual(['value d1'])
    expect(groups()).toEqual([])

    rejected.clear()
    ask('단검 2개')
    rejected.add('value')
    ask('가죽갑옷')

    expect(row('단검 2개')).toContainElement(line())
  })

  it('열린 행에서 다시 누르면 다시 보내고 줄은 열린 채다', () => {
    const { calls } = renderTrade()
    ask('단검 2개')
    ask('단검 2개')

    expect(calls).toEqual(['value d1', 'value d1'])
    expect(row('단검 2개')).toContainElement(line())
  })

  it('다른 행에서 누르면 그 행으로 옮기고, 전 물건의 값은 쓰지 않는다', () => {
    const { calls } = renderTrade({ appraisal: valueOf('d1') })
    ask('단검 2개')
    ask('가죽갑옷')

    expect(calls).toEqual(['value d1', 'value a1'])
    expect(row('가죽갑옷')).toContainElement(screen.getByRole('group', { name: '가죽갑옷' }))
    expect(lineText()).toBe(WAITING)
  })
})

describe('InventoryPanel의 묻는 줄 — 보내기', () => {
  it.each(['pawn', 'repair'] as const)(
    '%s: 버튼을 이어 눌러도 연 물건의 id로 한 번만 나가고 줄이 닫힌다',
    (facility) => {
      const [label, action] = facility === 'pawn' ? ['팔아', 'sell'] : ['수리', 'repair']
      const { calls } = renderTrade({ facility, appraisal: valueOf('d1', facility) })
      ask('단검 2개')
      const button = within(line()).getByRole('button', { name: label })

      press(button)
      press(button)

      expect(calls).toEqual(['value d1', `${action} d1`])
      expect(groups()).toEqual([])
    },
  )

  it('보내지 못하면 줄이 남는다', () => {
    const { calls, rejected } = renderTrade({ appraisal: valueOf('d1') })
    rejected.add('sell')
    ask('단검 2개')
    answer('팔아')

    expect(calls).toEqual(['value d1', 'sell d1'])
    expect(labels(line())).toEqual(['팔아', '그만두기'])
  })

  it('그만두기는 보내지 않고 줄을 닫는다', () => {
    const { calls } = renderTrade({ appraisal: valueOf('d1') })
    ask('단검 2개')
    answer('그만두기')

    expect(calls).toEqual(['value d1'])
    expect(groups()).toEqual([])
  })
})

describe('InventoryPanel의 묻는 줄 — 물건이나 시설이 바뀐 때', () => {
  const given = makeItemView({ id: 'd0', name: '단검', equipVerb: 'wield' })

  it.each<[string, Props]>([
    ['첫 물건이 없어지면', { inventory: ITEMS.slice(1) }],
    [
      '첫 물건을 착용하면',
      { inventory: ITEMS.map((it) => (it.id === 'd1' ? { ...it, equipped: true, slot: 19 } : it)) },
    ],
    ['묶음 앞에 이름이 같은 물건이 오면', { inventory: [given, ...ITEMS] }],
    ['시설이 바뀌면', { facility: 'repair' }],
    ['시설이 없어지면', { facility: null }],
  ])('%s 닫히고, 되돌아와도 나오지 않는다', (_name, next) => {
    const { calls, update } = renderTrade({ appraisal: valueOf('d1') })
    ask('단검 2개')
    expect(groups()).toHaveLength(1)

    update(next)
    expect(groups()).toEqual([])

    update({ inventory: ITEMS, facility: 'pawn' })
    expect(groups()).toEqual([])
    expect(calls).toEqual(['value d1'])
  })

  it('다른 사람이 준 물건이 앞이나 묶음 뒤에 와도 같은 물건을 판다', () => {
    const { calls, update } = renderTrade({ appraisal: valueOf('d1') })
    ask('단검 2개')

    update({ inventory: [makeItemView({ id: 'x1', name: '횃불' }), ...DAGGERS, given, ARMOR] })
    expect(row('단검 3개')).toContainElement(line())
    answer('팔아')

    expect(calls).toEqual(['value d1', 'sell d1'])
  })

  it('수리점에서 연 물건의 착용 동사가 없어져 가치가 사라지면 줄도 닫힌다', () => {
    const { update } = renderTrade({ facility: 'repair', appraisal: valueOf('a1', 'repair') })
    ask('가죽갑옷')

    update({ inventory: [{ ...ARMOR, equipVerb: undefined }] })
    expect(groups()).toEqual([])
    update({ inventory: ITEMS })

    expect(groups()).toEqual([])
  })
})

describe('InventoryPanel의 묻는 줄 — 초점과 미연결', () => {
  it.each<['pawn' | 'repair', string]>([
    ['pawn', '팔아'],
    ['pawn', '그만두기'],
    ['repair', '수리'],
  ])('%s: %s로 닫으면 그 행의 가치에 초점이 있다', (facility, name) => {
    renderTrade({ facility, appraisal: valueOf('a1', facility) })
    ask('가죽갑옷')
    within(line()).getByRole('button', { name }).focus()
    answer(name)

    expect(groups()).toEqual([])
    expect(rowButton('가죽갑옷', '가치')).toHaveFocus()
  })

  it('Enter를 누르고 있어도, 초점을 받은 가치가 거듭 눌리지 않는다', () => {
    renderTrade()
    const value = rowButton('가죽갑옷', '가치')

    expect(fireEvent.keyDown(value, { key: 'Enter' })).toBe(true)
    expect(fireEvent.keyDown(value, { key: 'Enter', repeat: true })).toBe(false)
  })

  it('보내지 못해 줄이 남으면 초점도 그대로다', () => {
    const { rejected } = renderTrade({ appraisal: valueOf('a1') })
    rejected.add('sell')
    ask('가죽갑옷')
    const sell = within(line()).getByRole('button', { name: '팔아' })
    sell.focus()
    press(sell)

    expect(sell).toHaveFocus()
  })

  it.each(['pawn', 'repair'] as const)('%s: 미연결이면 그만두기만 누를 수 있다', (facility) => {
    const { calls, update } = renderTrade({ facility, appraisal: valueOf('a1', facility) })
    ask('가죽갑옷')
    update({ disabled: true })

    for (const it of screen.getAllByRole('button', { name: '가치' })) expect(it).toBeDisabled()
    const trade = within(line()).getByRole('button', { name: /팔아|수리/ })
    expect(trade).toBeDisabled()
    press(trade)
    expect(groups()).toHaveLength(1)

    answer('그만두기')
    expect(groups()).toEqual([])
    expect(calls).toEqual(['value a1'])
  })
})
