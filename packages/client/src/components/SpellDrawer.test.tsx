import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import { BOLT, HEAL, makeSpell } from '../test/spellFixtures.testutil'
import { SpellDrawer, type SpellDrawerProps } from './SpellDrawer'
import styles from './SpellDrawer.module.css'

const WARD = makeSpell({ name: '수호', group: 'aid', manaCost: 10 })
const FLAME = makeSpell({ name: '화염', group: 'attack', manaCost: 7 })

function renderDrawer(overrides: Partial<SpellDrawerProps> = {}) {
  const props: SpellDrawerProps = {
    spells: [HEAL, WARD, BOLT, FLAME],
    mana: null,
    text: '',
    onFill: vi.fn(),
    ...overrides,
  }
  const { rerender } = render(<SpellDrawer {...props} />)
  return {
    props,
    update: (next: Partial<SpellDrawerProps>) => rerender(<SpellDrawer {...props} {...next} />),
  }
}

const drawer = () => screen.getByRole('group', { name: '주문 고르기' })
const groupNames = () =>
  within(drawer())
    .queryAllByRole('group')
    .map((it) => document.getElementById(it.getAttribute('aria-labelledby') ?? '')?.textContent)
const spellsIn = (name: string) =>
  within(within(drawer()).getByRole('group', { name }))
    .getAllByRole('button')
    .map((it) => it.textContent)
const spell = (name: string) =>
  within(drawer()).getByRole('button', { name: new RegExp(`^${name} \\d+$`) })
const pressed = () =>
  within(drawer())
    .queryAllByRole('button', { pressed: true })
    .map((it) => it.textContent)

describe('SpellDrawer의 묶음', () => {
  it('공격, 회복, 보조 차례로 묶고, 묶음 안에서는 받은 차례다', () => {
    renderDrawer()

    expect(groupNames()).toEqual(['공격', '회복', '보조'])
    expect(spellsIn('공격')).toEqual(['삭풍 3', '화염 7'])
    expect(spellsIn('회복')).toEqual(['회복 2'])
    expect(spellsIn('보조')).toEqual(['수호 10'])
  })

  it('배운 주문이 없는 묶음은 그리지 않는다', () => {
    renderDrawer({ spells: [WARD, BOLT] })

    expect(groupNames()).toEqual(['공격', '보조'])
    expect(drawer()).not.toHaveTextContent('배운 주문이 없습니다')
  })

  it('배운 주문이 없으면 묶음 없이 그렇다고 적는다', () => {
    renderDrawer({ spells: [] })

    expect(groupNames()).toEqual([])
    expect(within(drawer()).queryByRole('button')).not.toBeInTheDocument()
    expect(within(drawer()).getByText('배운 주문이 없습니다')).toBeVisible()
  })

  it('끝에 숫자의 뜻을 적는다', () => {
    renderDrawer()

    expect(drawer().lastElementChild).toHaveTextContent(
      /^숫자는 쓰는 도력입니다\. 도력이 모자란 주문은 고를 수 없습니다\.$/,
    )
  })

  it('드는 도력을 작은 글자로 이름 옆에 적는다', () => {
    renderDrawer()

    expect(within(spell('화염')).getByText('7')).toHaveClass(styles.cost!)
  })
})

describe('SpellDrawer의 도력', () => {
  it('드는 도력과 같으면 누를 수 있고 하나 모자라면 못 쓰는 버튼으로 남는다', () => {
    const { update } = renderDrawer({ mana: 7 })
    expect(spell('화염')).toBeEnabled()
    expect(spell('수호')).toBeDisabled()

    update({ mana: 6 })
    expect(spell('화염')).toBeDisabled()
    expect(spell('삭풍')).toBeEnabled()

    update({ mana: 10 })
    expect(spell('화염')).toBeEnabled()
    expect(spell('수호')).toBeEnabled()
  })

  it('도력을 모르면 막지 않는다', () => {
    renderDrawer({ mana: null })

    for (const it of within(drawer()).getAllByRole('button')) expect(it).toBeEnabled()
  })

  it('고른 주문은 모자라도 누를 수 있다', async () => {
    const { props } = renderDrawer({ mana: 0, text: '화염 ' })
    expect(spell('삭풍')).toBeDisabled()
    expect(spell('화염')).toBeEnabled()

    await userEvent.click(spell('화염'))

    expect(props.onFill).toHaveBeenCalledWith('', true)
  })
})

describe('SpellDrawer의 고른 주문', () => {
  it.each([
    ['화염', ['화염 7']],
    ['화염 ', ['화염 7']],
    ['화염 해적', ['화염 7']],
    [' 화염', ['화염 7']],
    ['화', []],
    ['화염검', []],
    ['해적 화염', []],
    ['', []],
  ])('입력줄이 %j이면 눌린 것은 %j이다', (text, expected) => {
    renderDrawer({ text })

    expect(pressed()).toEqual(expected)
  })

  it('이름의 앞부분이 같은 주문 가운데 고른 것만 눌린 것으로 보인다', () => {
    const spells = ['화염', '화염구', '화염 폭풍'].map((name) => makeSpell({ name }))
    const { update } = renderDrawer({ spells, text: '화염 ' })
    expect(pressed()).toEqual(['화염 2'])

    update({ spells, text: '화염구 해적' })
    expect(pressed()).toEqual(['화염구 2'])

    update({ spells, text: '화염 폭풍 ' })
    expect(pressed()).toEqual(['화염 폭풍 2'])
  })

  it('누르면 이름과 공백을, 고른 것을 누르면 빈 글을 채운다', async () => {
    const { props, update } = renderDrawer()
    await userEvent.click(spell('삭풍'))
    expect(props.onFill).toHaveBeenLastCalledWith('삭풍 ', true)

    update({ text: '삭풍 ' })
    await userEvent.click(spell('화염'))
    expect(props.onFill).toHaveBeenLastCalledWith('화염 ', true)
    await userEvent.click(spell('삭풍'))
    expect(props.onFill).toHaveBeenLastCalledWith('', true)
  })

  it('키보드로 누른 것을 포인터와 가른다', () => {
    const { props } = renderDrawer()

    fireEvent.click(spell('삭풍'), { detail: 0 })

    expect(props.onFill).toHaveBeenCalledWith('삭풍 ', false)
  })
})

describe('SpellDrawer를 이어 누르기', () => {
  it('더블클릭의 둘째 click은 고른 주문을 도로 비우지 않는다', () => {
    const { props, update } = renderDrawer()
    fireEvent.click(spell('삭풍'), { detail: 1 })
    update({ text: '삭풍 ' })

    fireEvent.click(spell('삭풍'), { detail: 2 })

    expect(props.onFill).toHaveBeenCalledTimes(1)
    expect(props.onFill).toHaveBeenCalledWith('삭풍 ', true)
  })
})

describe('SpellDrawer의 닫기', () => {
  const close = () => within(drawer()).queryByRole('button', { name: '닫기' })

  it('onClose를 주지 않으면 없다', () => {
    renderDrawer()
    expect(close()).not.toBeInTheDocument()
  })

  it.each([
    ['주문이 있으면', [BOLT, HEAL]],
    ['주문이 없어도', []],
  ])('%s 맨 앞에 있고, 누르면 알린다', async (_name, spells) => {
    const onClose = vi.fn()
    const { props } = renderDrawer({ spells, onClose })
    expect(within(drawer()).getAllByRole('button')[0]).toBe(close())

    await userEvent.click(close()!)

    expect(onClose).toHaveBeenCalledTimes(1)
    expect(props.onFill).not.toHaveBeenCalled()
  })

  it('이어 누른 클릭은 세지 않는다', () => {
    const onClose = vi.fn()
    renderDrawer({ onClose })
    fireEvent.click(close()!, { detail: 2 })
    expect(onClose).not.toHaveBeenCalled()
  })
})
