import { fireEvent, render } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import { alignClocks } from '../test/alignedClock.testutil'
import { makeRoom } from '../test/roomFixtures.testutil'
import { button, enterAt, tapAt } from '../test/suggestionBar.testutil'
import { ExitRow } from './ExitRow'

// 누르던 자리로 온 다른 출구의 누름을 본다. 방이 바뀐 화면 전체는 App.exitTapGuard.test.tsx가 본다.

const at = (x: number, y = 0) => ({ x, y })

/** 출구 줄을 그린다. sent는 보낸 출구와 누른 `메뉴`다. */
function renderRow({ guardsTaps }: { guardsTaps?: boolean } = { guardsTaps: true }) {
  const sent: string[] = []
  const row = (exits: string[]) => (
    <ExitRow
      room={makeRoom({ exits })}
      onMove={(direction) => void sent.push(direction)}
      disabled={false}
      menu={
        <button type="button" onClick={() => void sent.push('메뉴')}>
          메뉴
        </button>
      }
      covered={false}
      inert={false}
      guardsTaps={guardsTaps}
    />
  )
  const { rerender } = render(row(['북', '동']))
  return { sent, moveTo: (...exits: string[]) => rerender(row(exits)) }
}

/** 5000에 (0, 0)의 `북`을 보내고, 그 자리에 `동`이 온 방으로 옮긴다. */
function renderMoved(props?: { guardsTaps?: boolean }) {
  const row = renderRow(props)
  tapAt(5000, '북')
  row.moveTo('동', '남')
  return row
}

alignClocks(0)

describe('ExitRow의 누르던 자리로 온 다른 출구', () => {
  it.each<[string, number, number, { x: number; y: number }]>([
    ['699ms에 누른 것', 5699, 1, at(0)],
    ['옆으로 23px 떨어진 것', 5100, 1, at(23)],
    ['아래로 23px 떨어진 것', 5100, 1, at(0, 23)],
    ['detail이 2인 것', 5100, 2, at(0)],
  ])('%s은 보내지 않는다', (_name, ms, detail, spot) => {
    const { sent } = renderMoved()
    tapAt(ms, '동', detail, spot)
    expect(sent).toEqual(['북'])
  })

  it.each<[string, number, { x: number; y: number }]>([
    ['700ms에 누른 것', 5700, at(0)],
    ['옆으로 24px 떨어진 것', 5100, at(24)],
    ['아래로 24px 떨어진 것', 5100, at(0, 24)],
  ])('%s은 보낸다', (_name, ms, spot) => {
    const { sent } = renderMoved()
    tapAt(ms, '동', 1, spot)
    expect(sent).toEqual(['북', '동'])
  })

  it('첫 누름은 바로 보낸다', () => {
    const { sent } = renderRow()
    tapAt(0, '동')
    expect(sent).toEqual(['동'])
  })

  it('막은 누름부터 다시 재어 700ms를 쉬어야 보낸다', () => {
    const { sent } = renderMoved()
    tapAt(5699, '동')
    tapAt(6398, '동')
    expect(sent).toEqual(['북'])

    tapAt(7098, '동')
    expect(sent).toEqual(['북', '동'])
  })

  it('막은 누름의 자리가 어긋나도 보낸 누름의 자리에서 잰다', () => {
    const { sent } = renderMoved()
    tapAt(5100, '동', 1, at(20))
    expect(sent).toEqual(['북'])

    tapAt(5200, '동', 1, at(-20))
    expect(sent).toEqual(['북'])

    tapAt(5300, '동', 1, at(24))
    expect(sent).toEqual(['북', '동'])
  })

  it('이어 누른 마지막 누름부터 잰다', () => {
    const { sent, moveTo } = renderRow()
    for (const ms of [5000, 5400, 5800]) tapAt(ms, '북')
    moveTo('동', '남')
    tapAt(6499, '동')
    expect(sent).toEqual(['북', '북', '북'])
  })

  it('떨어진 자리의 다른 출구를 보내면 그 출구와 자리가 기준이 된다', () => {
    const { sent, moveTo } = renderRow()
    tapAt(5000, '북')
    tapAt(5100, '동', 1, at(60))
    moveTo('북', '남')
    tapAt(5200, '남', 1, at(60))
    tapAt(5300, '북', 1, at(60))
    expect(sent).toEqual(['북', '동'])
  })

  it('막은 뒤에도 보낸 출구와 이름이 같은 것은 보낸다', () => {
    const { sent, moveTo } = renderMoved()
    tapAt(5100, '동')
    moveTo('북')
    tapAt(5200, '북')
    expect(sent).toEqual(['북', '북'])
  })

  it('화면이 밀려 늦게 처리한 누름은 누른 때로 잰다', () => {
    const { sent } = renderMoved()
    vi.setSystemTime(5100)
    const press = new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 })
    vi.setSystemTime(9000)

    fireEvent(button('동'), press)

    expect(sent).toEqual(['북'])
  })
})

describe('ExitRow의 막지 않는 누름', () => {
  it.each([
    ['방이 그대로여도', ['북', '동']],
    ['방이 바뀌어도', ['북', '남']],
  ])('이름이 같은 출구는 %s 누를 때마다 보낸다', (_name, exits) => {
    const { sent, moveTo } = renderRow()
    tapAt(5000, '북', 1)
    moveTo(...exits)
    tapAt(5100, '북', 2)
    tapAt(5200, '북', 3)
    tapAt(5300, '북', 1)
    expect(sent).toEqual(['북', '북', '북', '북'])
  })

  it('키보드로 누른 것은 막는 동안에도 보내고, 손가락의 누름은 그대로 막는다', async () => {
    const { sent } = renderMoved()
    await enterAt(5100, '동')
    expect(sent).toEqual(['북', '동'])

    tapAt(5200, '동')
    expect(sent).toEqual(['북', '동'])
  })

  it('막는 속성을 주지 않으면 바로 보낸다', () => {
    const { sent } = renderMoved({})
    tapAt(5100, '동')
    expect(sent).toEqual(['북', '동'])
  })

  it('메뉴는 막는 동안에도 같은 자리에서 눌린다', () => {
    const { sent } = renderMoved()
    tapAt(5100, '동')
    tapAt(5200, '메뉴')
    expect(sent).toEqual(['북', '메뉴'])
  })
})
