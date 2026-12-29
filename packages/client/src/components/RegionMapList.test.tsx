import { act, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  FOUNTAIN,
  FOUNTAIN_ROOM,
  makeMapRoom,
  mapEvent,
  SQUARE,
  streetMapEvent,
  unknownExit,
  unlocatedMapEvent,
} from '../test/mapFixtures.testutil'
import { RegionMap, type RegionMapProps } from './RegionMap'

// 지역 지도의 목록과 두 보기를 바꾸는 버튼. 문장은 regionMapText.test.ts가, 실제 스크롤은 e2e/regionMap.spec.ts가 본다.

type Shown = Partial<Pick<RegionMapProps, 'map' | 'homeSeq'>>

function Harness({ map = mapEvent(), homeSeq = 0 }: Shown) {
  const [listShown, setListShown] = useState(false)
  return (
    <RegionMap
      map={map}
      regionId={map.region.id}
      homeSeq={homeSeq}
      listShown={listShown}
      fullScreen={false}
      frameRef={{ current: null }}
      onClose={vi.fn()}
      onViewRegion={vi.fn()}
      onPickRegion={vi.fn()}
      onToggleList={() => setListShown((it) => !it)}
    />
  )
}

const toggle = () => screen.getByRole('button', { name: '목록' })
const picture = () => screen.queryByRole('img')
const list = () => screen.queryByRole('region', { name: /방 목록$/ })
const openList = () => screen.getByRole('region', { name: /방 목록$/ })
const items = () => within(openList()).getAllByRole('listitem')
const texts = () => items().map((it) => it.textContent)
const button = (name: string) => screen.getByRole('button', { name })

/** 지도를 그리고 목록으로 바꾼다. */
async function renderList(props: Shown = {}) {
  const { rerender } = render(<Harness {...props} />)
  await userEvent.click(toggle())
  return (next: Shown) => rerender(<Harness {...next} />)
}

const setOf = (values: readonly string[]) => [...new Set(values)].sort()

describe('RegionMapList', () => {
  it('받은 방마다 항목이 하나씩, 받은 차례로 있다', async () => {
    await renderList()
    expect(texts()).toEqual([
      '광장, 지금 있는 방. 북: 분수대. 동: 안 가 본 곳. 서: 마을 거리 지역. 밑: 안 가 본 곳.',
      '분수대. 남: 광장.',
    ])
    expect(openList()).toHaveAccessibleName('상가 1층 방 목록')
  })

  it('초점은 목록 칸 하나에만 가고, 안에는 멈추는 곳이 없다', async () => {
    await renderList()
    expect(openList().tabIndex).toBe(0)
    expect(openList().querySelectorAll('button, a, input, [tabindex]')).toHaveLength(0)
  })

  it('이름의 태그는 글자 그대로다', async () => {
    await renderList({
      map: mapEvent({ rooms: [makeMapRoom({ name: '<b>광장</b>', exits: [unknownExit('<i>')] })] }),
    })
    expect(texts()).toEqual(['<b>광장</b>, 지금 있는 방. <i>: 안 가 본 곳.'])
    expect(openList().querySelector('b, i')).toBeNull()
  })

  it('지금 있는 곳을 모르거나 이 지역이 아니면 지금 있는 방이 없다', async () => {
    const update = await renderList({ map: unlocatedMapEvent() })
    expect(openList()).not.toHaveTextContent('지금 있는 방')
    update({ map: streetMapEvent() })
    expect(openList()).not.toHaveTextContent('지금 있는 방')
  })

  // 그림은 두 방을 오가는 출구를 선 하나로 잇고, 방위가 없는 모르는 출구를 그리지 않는다. 그래서 방 사이는 이어진 방의
  // 짝으로 견주고, 방위가 없는 모르는 출구는 목록에만 있는 수로 따로 센다.
  it.each([
    ['방위가 있는 출구만 있으면', [], 0],
    ['방위가 없는 모르는 출구가 있으면', [unknownExit('문'), unknownExit('틈')], 2],
  ])('%s 방, 출구, 모름의 수가 그림과 같다', async (_name, extra, onlyInList) => {
    const square = makeMapRoom()
    const alley = makeMapRoom({
      roomId: 7,
      name: '골목길',
      x: 3,
      exits: [{ kind: 'room', name: '문', roomId: FOUNTAIN }, unknownExit('남'), ...extra],
    })
    const { container } = render(
      <Harness map={mapEvent({ rooms: [square, FOUNTAIN_ROOM, alley] })} />,
    )
    const count = (selector: string) =>
      container.querySelectorAll(`[role="img"] ${selector}`).length
    const drawn = {
      rooms: count('[data-room-id]'),
      here: count('[data-here]'),
      links: count('line[data-kind="path"]') + count('line[data-kind="loosePath"]'),
      regions: count('[data-region-id]'),
      unknown: count('[data-unknown-exit]') + count('[data-region-exit][data-unknown]'),
    }
    await userEvent.click(toggle())

    const names = ['광장', '분수대', '골목길']
    const rows = texts().map((text) => (text ?? '').split(/\. ?/).filter(Boolean))
    const exits = rows.flatMap(([room = '', ...rest]) =>
      rest.map((exit) => ({ from: room.split(',')[0] ?? '', to: exit.split(': ')[1] ?? '' })),
    )
    const links = exits.filter(({ to }) => names.includes(to))
    expect({
      rooms: rows.length,
      here: rows.filter(([room]) => room?.endsWith('지금 있는 방')).length,
      links: setOf(links.map(({ from, to }) => [from, to].sort().join('-'))).length,
      regions: exits.filter(({ to }) => to === '마을 거리 지역').length,
      unknown: exits.filter(({ to }) => to === '안 가 본 곳').length - onlyInList,
    }).toEqual(drawn)
    expect(drawn).toEqual({ rooms: 3, here: 1, links: 2, regions: 1, unknown: 3 })
  })
})

describe('RegionMap 그림과 목록 바꾸기', () => {
  it('`목록`은 켜졌는지를 알리고, 초점은 누른 버튼에 남고, 보이지 않는 쪽은 읽히지 않는다', async () => {
    render(<Harness />)
    expect(toggle()).toHaveAttribute('aria-pressed', 'false')
    expect(picture()).not.toBeNull()
    expect(list()).toBeNull()

    toggle().focus()
    await userEvent.keyboard('{Enter}')
    expect(toggle()).toHaveAttribute('aria-pressed', 'true')
    expect(toggle()).toHaveFocus()
    expect(picture()).toBeNull()
    expect(list()).not.toBeNull()

    await userEvent.keyboard('{Enter}')
    expect(toggle()).toHaveAttribute('aria-pressed', 'false')
    expect(picture()).not.toBeNull()
    expect(list()).toBeNull()
  })

  it('목록에서는 `확대`와 `축소`를 누를 수 없다', async () => {
    await renderList()
    expect(button('확대')).toBeDisabled()
    expect(button('축소')).toBeDisabled()
    await userEvent.click(toggle())
    expect(button('확대')).toBeEnabled()
    expect(button('축소')).toBeEnabled()
  })

  it('목록에서는 방 정보도 감추고, 돌아오면 보던 자리, 배율, 고른 방이 그대로다', async () => {
    const { container } = render(<Harness />)
    const view = () =>
      container.querySelector<HTMLElement>('[role="img"] > div')?.style.transform ?? ''
    const square = container.querySelector(`[role="img"] [data-room-id="${SQUARE}"]`)
    if (square === null) throw new Error('방이 없다')
    await userEvent.click(square)
    fireEvent.click(button('확대'))
    const before = view()
    expect(before).not.toBe('')

    await userEvent.click(toggle())
    expect(screen.queryByRole('region', { name: '방 정보' })).toBeNull()

    await userEvent.click(toggle())
    expect(view()).toBe(before)
    expect(screen.getByRole('region', { name: '방 정보' })).toHaveTextContent('광장')
  })

  it('지역이 바뀌어도 목록이고, 지금 있는 방이 없으면 맨 위에서 시작하고, 알림은 한 번이다', async () => {
    const update = await renderList()
    openList().scrollTop = 50
    act(() => openList().focus())

    update({ map: streetMapEvent() })

    expect(texts()).toEqual(['골목길. 나갈 곳이 없다.', '막다른 길. 나갈 곳이 없다.'])
    expect(openList().scrollTop).toBe(0)
    expect(openList()).toHaveFocus()
    expect(screen.getAllByRole('status').map((it) => it.textContent)).toEqual(['마을 거리 지도'])
  })

  it('같은 지역을 다시 받으면 읽던 자리가 그대로고, 지금 있는 방만 옮긴다', async () => {
    const update = await renderList()
    openList().scrollTop = 50
    const before = items()

    update({ map: mapEvent({}, FOUNTAIN) })

    expect(openList().scrollTop).toBe(50)
    expect(items()).toEqual(before)
    expect(items().map((it) => it.textContent?.includes('지금 있는 방'))).toEqual([false, true])
    expect(screen.getByRole('status')).toBeEmptyDOMElement()
  })
})

describe('RegionMapList 처음 자리', () => {
  // jsdom에는 레이아웃이 없어 자리를 흉내 낸다. 목록 칸은 창의 100px 아래에 있고, 항목은 같은 높이로 쌓인다.
  const LIST = { top: 100, height: 200 }
  let itemHeight = 40

  beforeEach(() => {
    itemHeight = 40
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: Element,
    ) {
      const scroller = this.closest('section[aria-label$="방 목록"]')
      if (scroller === null) return new DOMRect()
      if (this === scroller) return new DOMRect(0, LIST.top, 300, LIST.height)
      const index = [...scroller.querySelectorAll('li')].findIndex((it) => it === this)
      return new DOMRect(0, LIST.top + index * itemHeight - scroller.scrollTop, 300, itemHeight)
    })
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  const rooms = Array.from({ length: 20 }, (_, index) =>
    makeMapRoom({ roomId: index, name: `방 ${index}`, exits: [] }),
  )
  const at = (currentRoomId: number) => mapEvent({ rooms }, currentRoomId)
  /** 그 차례의 항목이 칸의 가운데 오는 자리. */
  const centered = (index: number) => index * itemHeight - (LIST.height - itemHeight) / 2

  it('목록으로 바꾸면 지금 있는 방이 칸의 가운데 오고, 초점은 옮기지 않는다', async () => {
    await renderList({ map: at(10) })
    expect(openList().scrollTop).toBe(centered(10))
    expect(toggle()).toHaveFocus()
  })

  it('항목이 칸보다 크면 항목의 위를 맞춘다', async () => {
    itemHeight = 300
    await renderList({ map: at(10) })
    expect(openList().scrollTop).toBe(3000)
  })

  it('그림을 보는 사이 옮겼으면 다시 목록으로 바꿀 때 새 자리를 보인다', async () => {
    const update = await renderList({ map: at(10) })
    await userEvent.click(toggle())
    update({ map: at(15) })
    await userEvent.click(toggle())
    expect(openList().scrollTop).toBe(centered(15))
  })

  it('목록을 보는 사이 옮겼으면 읽던 자리를 지키고, 지금 있는 지역을 다시 청하면 새 자리로 간다', async () => {
    const update = await renderList({ map: at(10) })
    openList().scrollTop = 50
    update({ map: at(15) })
    expect(openList().scrollTop).toBe(50)

    update({ map: at(15), homeSeq: 1 })
    expect(openList().scrollTop).toBe(centered(15))
  })

  it('바꾼 지역에 지금 있는 방이 있으면 그 방을 보이고, 없으면 맨 위다', async () => {
    const update = await renderList({ map: at(10) })
    const street = streetMapEvent()
    const away = { ...street, region: { ...street.region, rooms } }
    update({ map: away })
    expect(openList().scrollTop).toBe(0)

    update({ map: at(12) })
    expect(openList().scrollTop).toBe(centered(12))
  })

  it('지금 있는 곳을 모르면 맨 위다', async () => {
    const { currentRoomId: _currentRoomId, ...unlocated } = at(10)
    const update = await renderList({ map: at(10) })
    update({ map: unlocated, homeSeq: 1 })
    expect(openList().scrollTop).toBe(0)
  })
})
