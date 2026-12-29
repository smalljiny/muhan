import { act, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  ALLEY,
  FOUNTAIN,
  FOUNTAIN_ROOM,
  makeMapRoom,
  mapEvent,
  MARKET_REGION,
  SQUARE,
  STREET_REGION,
  streetMapEvent,
  unknownExit,
  unlocatedMapEvent,
} from '../test/mapFixtures.testutil'
import { RegionMap, type RegionMapProps } from './RegionMap'
import { CELL, MAX_SCALE, MIN_SCALE } from './regionMapGeometry'

const UNLOCATED = '지금 있는 곳을 알 수 없습니다'

// jsdom에는 레이아웃이 없어 그림의 크기를 흉내 낸다. 실제 배치와 손가락은 e2e/regionMap.spec.ts가 본다.
// 방 정보가 나오면 그만큼 그림이 좁아진다.
const FULL = { width: 800, height: 600 }
const INFO_WIDTH = 280
let body = FULL
let reportResize: () => void = () => undefined
const capture = vi.fn<(pointerId: number) => void>()

class FakeResizeObserver {
  constructor(private readonly callback: () => void) {}
  observe(element: Element) {
    if (element.getAttribute('role') === 'img') reportResize = this.callback
  }
  disconnect() {
    reportResize = () => undefined
  }
}

/** 창의 크기가 바뀐다. */
const resize = (size: typeof FULL) => {
  body = size
  act(() => reportResize())
}

beforeEach(() => {
  body = FULL
  vi.stubGlobal('ResizeObserver', FakeResizeObserver)
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(
    () => new DOMRect(0, 0, body.width - (info() === null ? 0 : INFO_WIDTH), body.height),
  )
  Element.prototype.setPointerCapture = capture
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  capture.mockReset()
})

function renderMap(map = mapEvent()) {
  const onClose = vi.fn()
  const onViewRegion = vi.fn()
  const onPickRegion = vi.fn()
  const propsOf = (props: Partial<RegionMapProps>): RegionMapProps => ({
    map,
    regionId: (props.map ?? map).region.id,
    homeSeq: 0,
    frameRef: { current: null },
    listShown: false,
    fullScreen: false,
    onClose,
    onViewRegion,
    onPickRegion,
    onToggleList: vi.fn(),
    ...props,
  })
  const { rerender } = render(<RegionMap {...propsOf({})} />)
  const update = (props: Partial<RegionMapProps>) => rerender(<RegionMap {...propsOf(props)} />)
  const frame = screen.getByRole('region', { name: '지역 지도' })
  const picture = within(frame).getByRole('img')
  const room = (roomId: number) => {
    const tile = picture.querySelector(`[data-room-id="${roomId}"]`)
    if (tile === null) throw new Error('방이 없다')
    return tile
  }
  /** 그림을 옮긴 거리(화면의 em)와 배율. */
  const view = () => {
    const { transform } = (picture.firstElementChild as HTMLElement).style
    const [x = NaN, y = NaN, scale = NaN] = (transform.match(/-?[\d.]+(e-?\d+)?/g) ?? []).map(
      Number,
    )
    return { x, y, scale }
  }
  return { onClose, onViewRegion, onPickRegion, update, frame, picture, room, view }
}

const info = () => screen.queryByRole('region', { name: '방 정보' })
const openInfo = () => screen.getByRole('region', { name: '방 정보' })
const exitTexts = () =>
  within(openInfo())
    .queryAllByRole('listitem')
    .map((it) => it.textContent)
const picker = () => screen.getByRole<HTMLSelectElement>('combobox', { name: '지역 선택' })
const button = (name: string) => screen.getByRole('button', { name })

describe('RegionMap', () => {
  it('지역 이름을 제목으로 두고, `닫기`를 누르면 닫는다', async () => {
    const { onClose, frame } = renderMap()
    expect(within(frame).getByRole('heading')).toHaveTextContent('상가 1층')

    await userEvent.click(within(frame).getByRole('button', { name: '닫기' }))

    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('그림은 이름 하나만 가지고, 초점은 그림에만 가고 안에는 가지 않는다', () => {
    const { picture } = renderMap()
    expect(picture).toHaveAccessibleName('상가 1층 지도. 화살표 키로 옮겨 봅니다.')
    expect(picture.tabIndex).toBe(0)
    expect(picture.querySelectorAll('button, a, [tabindex], [role], [aria-label]')).toHaveLength(0)
  })

  it('아는 방의 이름을 적고 지금 있는 방 하나만 표시한다', () => {
    const { picture, room } = renderMap()
    expect(room(SQUARE)).toHaveTextContent('광장')
    expect(room(FOUNTAIN)).toHaveTextContent('분수대')
    expect([...picture.querySelectorAll('[data-here]')]).toEqual([room(SQUARE)])
  })

  it('화면 전체로 열면 모달이다', () => {
    const { frame, update } = renderMap()
    expect(frame).not.toHaveAttribute('aria-modal')
    update({ fullScreen: true })
    expect(frame).toHaveRole('dialog')
    expect(frame).toHaveAttribute('aria-modal', 'true')
    expect(frame).toHaveAccessibleName('지역 지도')
  })

  it('이름이 빈 방은 `이름 없는 곳`이고, 이름의 태그는 글자 그대로다', () => {
    const { picture, room } = renderMap(
      mapEvent({ rooms: [makeMapRoom({ name: '' }), { ...FOUNTAIN_ROOM, name: '<b>분수</b>' }] }),
    )
    expect(room(SQUARE)).toHaveTextContent('이름 없는 곳')
    expect(room(FOUNTAIN)).toHaveTextContent('<b>분수</b>')
    expect(picture.querySelector('b')).toBeNull()
  })

  it('출구 표에 출구와 지역의 이름을 적고, 모르는 곳은 `?`다', () => {
    const { picture } = renderMap()
    const markers = [...picture.querySelectorAll('[data-region-exit]')]
    expect(markers.map((it) => it.textContent)).toEqual(['서 마을 거리', '밑 ?'])
    expect(markers.map((it) => it.hasAttribute('data-unknown'))).toEqual([false, true])
  })

  it('방 사이, 모르는 출구, 출구 표의 선을 하나씩 긋고 모르는 출구 끝에 `?`를 둔다', () => {
    const { picture } = renderMap()
    const kinds = [...picture.querySelectorAll('line')].map((it) => it.getAttribute('data-kind'))
    expect(kinds.sort()).toEqual(['path', 'toRegion', 'toUnknownRegion', 'unknown'])
    expect(
      [...picture.querySelectorAll('[data-unknown-exit]')].map((it) => it.textContent),
    ).toEqual(['?'])
  })

  it('지금 있는 방의 자리만큼 그림을 옮긴다', () => {
    const { picture } = renderMap()
    const layer = picture.firstElementChild as HTMLElement
    expect(layer.style.transform).toBe(`translate(${-2 * CELL.x}em, ${-3 * CELL.y}em) scale(1)`)
  })

  it('지금 있는 방의 번호가 없을 때만 알 수 없다고 알린다', () => {
    const { frame, picture } = renderMap(unlocatedMapEvent())
    expect(within(frame).getByRole('status')).toHaveTextContent(UNLOCATED)
    expect(frame).toHaveAccessibleDescription(`상가 1층 ${UNLOCATED}`)
    expect(picture.querySelector('[data-here]')).toBeNull()
  })

  it('지금 있는 방의 번호가 있으면 알림이 비어 있다', () => {
    const { frame } = renderMap()
    expect(within(frame).getByRole('status')).toBeEmptyDOMElement()
  })
})

describe('RegionMap 화살표 키', () => {
  it.each<[string, string, number, number]>([
    ['왼쪽', 'ArrowLeft', 1, 0],
    ['오른쪽', 'ArrowRight', -1, 0],
    ['위', 'ArrowUp', 0, 1],
    ['아래', 'ArrowDown', 0, -1],
  ])('그림에 초점이 있으면 %s을 더 보인다', (_name, key, dx, dy) => {
    const { picture, view } = renderMap()
    const before = view()
    act(() => picture.focus())

    expect(fireEvent.keyDown(picture, { key })).toBe(false)

    const after = view()
    expect([Math.sign(after.x - before.x), Math.sign(after.y - before.y)]).toEqual([dx, dy])
    expect(after.scale).toBe(before.scale)
  })

  it.each([
    ['다른 키', { key: 'a' }],
    ['함께 누른 키', { key: 'ArrowLeft', ctrlKey: true }],
    ['고르던 글자의 키', { key: 'ArrowLeft', shiftKey: true }],
  ])('%s로는 옮기지 않고 막지도 않는다', (_name, key) => {
    const { picture, view } = renderMap()
    const before = view()
    expect(fireEvent.keyDown(picture, key)).toBe(true)
    expect(view()).toEqual(before)
  })

  it('입력줄이나 지역 선택 창에 초점이 있으면 옮기지 않는다', async () => {
    const { view } = renderMap()
    render(<input aria-label="입력줄" defaultValue="사과" />)
    const before = view()
    for (const element of [screen.getByRole('textbox', { name: '입력줄' }), picker()]) {
      act(() => element.focus())
      await userEvent.keyboard('{ArrowLeft}{ArrowUp}')
    }
    expect(view()).toEqual(before)
  })

  it('계속 눌러도 그림이 다 나가지 않는다', () => {
    const { picture, view } = renderMap()
    for (let count = 0; count < 50; count += 1) fireEvent.keyDown(picture, { key: 'ArrowRight' })
    const stopped = view()
    fireEvent.keyDown(picture, { key: 'ArrowRight' })
    expect(view()).toEqual(stopped)
  })
})

describe('RegionMap 배율', () => {
  it('`확대`와 `축소`로 바꾸고, 끝에 닿으면 누를 수 없고 초점은 남은 버튼들의 틀로 옮긴다', () => {
    const { view } = renderMap()
    act(() => button('확대').focus())
    fireEvent.click(button('확대'))
    expect(view().scale).toBeGreaterThan(1)
    for (let count = 0; count < 20; count += 1) fireEvent.click(button('확대'))
    expect(view().scale).toBe(MAX_SCALE)
    expect(button('확대')).toBeDisabled()
    expect(screen.getByRole('group', { name: '지도 조작' })).toHaveFocus()

    for (let count = 0; count < 40; count += 1) fireEvent.click(button('축소'))
    expect(view().scale).toBe(MIN_SCALE)
    expect(button('축소')).toBeDisabled()
    expect(button('확대')).toBeEnabled()
  })

  it('바퀴로 바꾸고 페이지는 움직이지 않게 막는다', () => {
    const { picture, view } = renderMap()
    expect(fireEvent.wheel(picture, { deltaY: -100 })).toBe(false)
    expect(view().scale).toBeGreaterThan(1)
  })

  it('이름을 읽을 수 없게 작아지면 이름을 감춘다', () => {
    const { picture } = renderMap()
    const layer = picture.firstElementChild
    expect(layer).not.toHaveAttribute('data-far')
    for (let count = 0; count < 5; count += 1) fireEvent.click(button('축소'))
    expect(layer).toHaveAttribute('data-far')
  })
})

describe('RegionMap 끌기', () => {
  const at = (clientX: number, clientY = 0, pointerId = 1) => ({
    clientX,
    clientY,
    pointerId,
    button: 0,
    buttons: 1,
  })

  it('조금 움직인 것은 누른 것이고, 더 움직이면 끈 것이라 방을 고르지 않는다', () => {
    const { room, view } = renderMap()
    const before = view()
    fireEvent.pointerDown(room(SQUARE), at(100))
    fireEvent.pointerMove(room(SQUARE), at(103))
    expect(view()).toEqual(before)
    fireEvent.pointerMove(room(SQUARE), at(130))
    expect(view().x).toBeGreaterThan(before.x)
    fireEvent.pointerUp(room(SQUARE), at(130))
    fireEvent.click(room(SQUARE))
    expect(info()).toBeNull()

    fireEvent.pointerDown(room(SQUARE), at(100))
    fireEvent.pointerUp(room(SQUARE), at(100))
    fireEvent.click(room(SQUARE))
    expect(info()).not.toBeNull()
  })

  it.each<[string, (picture: Element) => void]>([
    ['손을 떼면', (it) => fireEvent.pointerUp(it, at(150))],
    ['끌기가 취소되면', (it) => fireEvent.pointerCancel(it, at(150))],
    ['창 밖에서 뗀 채 돌아오면', (it) => fireEvent.pointerMove(it, { ...at(300), buttons: 0 })],
  ])('%s 그만 따라간다', (_name, stop) => {
    const { picture, view } = renderMap()
    fireEvent.pointerDown(picture, at(100))
    fireEvent.pointerMove(picture, at(150))
    const dragged = view()

    stop(picture)
    fireEvent.pointerMove(picture, at(400))

    expect(view()).toEqual(dragged)
  })

  it('오른쪽 버튼으로는 끌지 않는다', () => {
    const { picture, view } = renderMap()
    const before = view()
    fireEvent.pointerDown(picture, { ...at(100), button: 2, buttons: 2 })
    fireEvent.pointerMove(picture, { ...at(200), buttons: 2 })
    expect(view()).toEqual(before)
  })

  it('끌기 시작하면 그림이 포인터를 잡고, 누르기만 하면 잡지 않는다', () => {
    const { picture, room } = renderMap()
    fireEvent.pointerDown(room(SQUARE), at(100, 0, 7))
    fireEvent.pointerMove(room(SQUARE), at(102, 0, 7))
    expect(capture).not.toHaveBeenCalled()

    fireEvent.pointerMove(room(SQUARE), at(150, 0, 7))
    expect(capture.mock.calls).toEqual([[7]])
    expect(capture.mock.contexts).toEqual([picture])
  })

  it('누른 방이 잡고 있던 것을 넘겨받아도 이어 끌고, 그림이 잃으면 그만 따라간다', () => {
    const { picture, room, view } = renderMap()
    fireEvent.pointerDown(room(SQUARE), at(100))
    fireEvent.pointerMove(room(SQUARE), at(150))
    fireEvent.lostPointerCapture(room(SQUARE), at(150))
    const before = view()
    fireEvent.pointerMove(picture, at(160))
    expect(view().x).toBeGreaterThan(before.x)

    fireEvent.lostPointerCapture(picture, at(160))
    const lost = view()
    fireEvent.pointerMove(picture, at(300))
    expect(view()).toEqual(lost)
  })

  it('두 손가락은 조금만 움직여도 키우고, 움직이지 않고 떼도 방을 고르지 않는다', () => {
    const { room, view } = renderMap()
    const before = view()
    fireEvent.pointerDown(room(SQUARE), at(300, 300, 1))
    fireEvent.pointerDown(room(SQUARE), at(340, 300, 2))
    fireEvent.pointerUp(room(SQUARE), at(340, 300, 2))
    fireEvent.pointerUp(room(SQUARE), at(300, 300, 1))
    fireEvent.click(room(SQUARE))
    expect(info()).toBeNull()

    fireEvent.pointerDown(room(SQUARE), at(300, 300, 1))
    fireEvent.pointerDown(room(SQUARE), at(340, 300, 2))
    fireEvent.pointerMove(room(SQUARE), at(342, 300, 2))
    expect(view().scale).toBeGreaterThan(before.scale)
  })

  it('뗀 것을 놓친 손가락은 그림이 잡지 못하면 잊고, 남은 손가락으로 끈다', () => {
    const { picture, view } = renderMap()
    const before = view()
    fireEvent.pointerDown(picture, at(100, 300, 1))
    capture.mockImplementation((id) => {
      if (id === 1) throw new DOMException('없는 포인터', 'NotFoundError')
    })

    fireEvent.pointerDown(picture, at(300, 300, 2))
    expect(capture).toHaveBeenLastCalledWith(2)
    fireEvent.pointerMove(picture, at(340, 300, 2))

    expect(view().scale).toBe(before.scale)
    expect(view().x).toBeGreaterThan(before.x)
  })

  it('손가락이 셋이면 움직이지 않는다', () => {
    const { picture, view } = renderMap()
    const before = view()
    for (const [id, x] of [
      [1, 300],
      [2, 400],
      [3, 500],
    ] as const) {
      fireEvent.pointerDown(picture, at(x, 300, id))
    }
    fireEvent.pointerMove(picture, at(350, 300, 1))
    expect(view()).toEqual(before)
  })

  it('두 손가락을 벌리면 커지고, 한 손가락을 떼면 남은 손가락으로 이어 끈다', () => {
    const { picture, view } = renderMap()
    fireEvent.pointerDown(picture, at(300, 300, 1))
    fireEvent.pointerDown(picture, at(500, 300, 2))
    fireEvent.pointerMove(picture, at(600, 300, 2))
    const pinched = view()
    expect(pinched.scale).toBeCloseTo(1.5)

    fireEvent.pointerUp(picture, at(600, 300, 2))
    fireEvent.pointerMove(picture, at(310, 300, 1))
    expect(view().scale).toBe(pinched.scale)
    expect(view().x).toBeGreaterThan(pinched.x)
  })
})

describe('RegionMap 방 정보', () => {
  it('방을 누르면 이름, 출구와 가는 곳, 설명이 보이고 아무 명령도 나가지 않는다', async () => {
    const square = makeMapRoom({
      exits: [...makeMapRoom().exits, unknownExit('문')],
    })
    const { room, onViewRegion, onClose } = renderMap(
      mapEvent({ rooms: [square, { ...FOUNTAIN_ROOM, name: '' }] }),
    )
    expect(info()).toBeNull()

    await userEvent.click(room(SQUARE))

    expect(within(openInfo()).getByRole('heading')).toHaveTextContent('광장')
    expect(openInfo()).toHaveTextContent('지금 있는 방')
    expect(exitTexts()).toEqual([
      '북 이름 없는 곳',
      '동 안 가 본 곳',
      '서 마을 거리 지역',
      '밑 안 가 본 곳',
      '문 안 가 본 곳',
    ])
    expect(openInfo()).toHaveTextContent('넓은 광장이다.')
    expect(room(SQUARE)).toHaveAttribute('data-selected')
    expect(onViewRegion).not.toHaveBeenCalled()
    expect(onClose).not.toHaveBeenCalled()
  })

  it('이름, 설명, 출구가 비었으면 비었다고 적고, 태그는 글자 그대로다', async () => {
    const { room } = renderMap(
      mapEvent({
        rooms: [
          makeMapRoom({ name: '', longDesc: ' \n ', exits: [] }),
          { ...FOUNTAIN_ROOM, longDesc: '<b>물</b>이 솟는다.' },
        ],
      }),
    )
    await userEvent.click(room(SQUARE))
    expect(within(openInfo()).getByRole('heading')).toHaveTextContent('이름 없는 곳')
    expect(openInfo()).toHaveTextContent('설명이 없다.')
    expect(openInfo()).toHaveTextContent('나갈 곳이 없다.')

    await userEvent.click(room(FOUNTAIN))
    expect(openInfo()).toHaveTextContent('<b>물</b>이 솟는다.')
    expect(openInfo()).not.toHaveTextContent('지금 있는 방')
    expect(openInfo().querySelector('b')).toBeNull()
  })

  it('고른 방의 선만 도드라진다', async () => {
    const { picture, room } = renderMap()
    await userEvent.click(room(FOUNTAIN))
    const lines = [...picture.querySelectorAll('line[data-selected]')]
    // 다른 선에 덮이지 않게 맨 뒤에 그린다.
    expect(lines.at(-1)).toBe([...picture.querySelectorAll('line')].at(-1))
    expect(lines.map((it) => it.getAttribute('data-kind'))).toEqual(['path'])
  })

  it('`정보 닫기`로 닫으면 초점을 그림에 둔다', async () => {
    const { picture, room } = renderMap()
    await userEvent.click(room(SQUARE))
    await userEvent.click(button('정보 닫기'))
    expect(info()).toBeNull()
    expect(picture).toHaveFocus()
    expect(room(SQUARE)).not.toHaveAttribute('data-selected')
  })

  it('빈 곳을 눌러도 고른 방은 그대로다', async () => {
    const { picture, room } = renderMap()
    await userEvent.click(room(SQUARE))
    await userEvent.click(picture)
    expect(info()).not.toBeNull()
  })
})

describe('RegionMap 지역 바꾸기', () => {
  it('아는 표를 누르면 그 지역을 청하고, 모르는 표와 `?`를 눌러도 아무것도 하지 않는다', async () => {
    const { picture, onViewRegion } = renderMap()
    const [known, unknown] = [...picture.querySelectorAll('[data-region-exit]')]
    const mark = picture.querySelector('[data-unknown-exit]')
    if (!known || !unknown || !mark) throw new Error('표가 없다')

    await userEvent.click(unknown)
    await userEvent.click(mark)
    expect(onViewRegion).not.toHaveBeenCalled()

    await userEvent.dblClick(known)
    expect(onViewRegion.mock.calls).toEqual([[STREET_REGION.id]])
    expect(info()).toBeNull()
  })

  it('선택 창에는 받은 지역만 이름의 차례로 있고, 고르면 그 지역을 청한다', async () => {
    const { onViewRegion, onPickRegion } = renderMap()
    expect([...picker().options].map((it) => it.textContent)).toEqual(['마을 거리', '상가 1층'])
    expect(picker().value).toBe(String(MARKET_REGION.id))

    await userEvent.selectOptions(picker(), '마을 거리')

    expect(onPickRegion.mock.calls).toEqual([[STREET_REGION.id]])
    expect(onViewRegion).not.toHaveBeenCalled()
  })

  it('답을 기다리는 동안 선택 창은 청한 지역을 보인다', () => {
    const { update } = renderMap()
    update({ regionId: STREET_REGION.id })
    expect(picker().value).toBe(String(STREET_REGION.id))
    expect(screen.getByRole('heading')).toHaveTextContent('상가 1층')
  })

  it('지금 방이 없는 지역은 전체가 보이게 줄이고 고른 방을 푼다. 돌아와도 고른 방은 없다', async () => {
    const { update, room, view } = renderMap()
    await userEvent.click(room(SQUARE))

    update({ map: streetMapEvent() })
    expect(view().scale).toBeLessThan(1)
    expect(info()).toBeNull()
    expect(room(ALLEY)).toHaveTextContent('골목길')

    update({ map: mapEvent() })
    expect(view().scale).toBe(1)
    expect(info()).toBeNull()
  })

  it('같은 지역을 다시 받으면 보던 자리, 배율, 고른 방이 그대로다', async () => {
    const { update, picture, room, view } = renderMap()
    await userEvent.click(room(FOUNTAIN))
    fireEvent.click(button('확대'))
    fireEvent.keyDown(picture, { key: 'ArrowLeft' })
    const before = view()

    update({ map: mapEvent({}, FOUNTAIN) })

    expect(view()).toEqual(before)
    expect(within(openInfo()).getByRole('heading')).toHaveTextContent('분수대')
    expect(openInfo()).toHaveTextContent('지금 있는 방')
  })

  it('고른 방을 거듭 누른 뒤 지역을 바꿔도 처음 자리가 어긋나지 않는다', async () => {
    const { update, room, view } = renderMap()
    update({ map: streetMapEvent() })
    const whole = view()
    update({ map: mapEvent() })

    await userEvent.dblClick(room(SQUARE))
    update({ map: streetMapEvent() })

    expect(view()).toEqual(whole)
  })

  it.each([
    ['지역이 바뀌어', streetMapEvent()],
    ['그 방이 없어져', mapEvent({ rooms: [makeMapRoom({ exits: [] })] })],
  ])('%s 정보가 저절로 사라지면 거기 있던 초점을 그림에 둔다', async (_name, map) => {
    const { update, picture, room } = renderMap()
    await userEvent.click(room(FOUNTAIN))
    act(() => openInfo().focus())

    update({ map })

    expect(info()).toBeNull()
    expect(picture).toHaveFocus()
  })

  it('정보가 저절로 사라져도 다른 곳에 있던 초점은 그대로다', async () => {
    const { update, room } = renderMap()
    await userEvent.click(room(FOUNTAIN))
    act(() => picker().focus())
    update({ map: streetMapEvent() })
    expect(picker()).toHaveFocus()
  })

  it('지역이 바뀔 때만 알리고, 열 때와 같은 지역을 다시 받을 때는 알리지 않는다', () => {
    const { frame, update } = renderMap()
    const status = within(frame).getByRole('status')
    expect(frame).toHaveAccessibleDescription(/^상가 1층\s*$/)
    update({ map: mapEvent({}, FOUNTAIN) })
    expect(status).toBeEmptyDOMElement()

    update({ map: streetMapEvent() })
    expect(status).toHaveTextContent(/^마을 거리 지도$/)
    update({ map: streetMapEvent(FOUNTAIN) })
    expect(status).toHaveTextContent(/^마을 거리 지도$/)

    update({ map: unlocatedMapEvent() })
    expect(status).toHaveTextContent(`상가 1층 지도. ${UNLOCATED}`)
  })

  it('다시 받은 지도에 고른 방이 없으면 푼다', async () => {
    const { update, room } = renderMap()
    await userEvent.click(room(FOUNTAIN))
    update({ map: mapEvent({ rooms: [makeMapRoom({ exits: [] })] }) })
    expect(info()).toBeNull()
  })

  it('지금 있는 지역을 다시 청했으면 같은 지역이어도 지금 방으로 돌아온다', () => {
    const { update, picture, view } = renderMap()
    const home = view()
    fireEvent.keyDown(picture, { key: 'ArrowLeft' })
    update({ map: mapEvent(), homeSeq: 1 })
    expect(view()).toEqual(home)
  })
})

describe('RegionMap 크기가 바뀔 때', () => {
  /** 화면의 왼쪽 위에서 광장의 가운데까지(em). */
  const squareAt = ({ x, y, scale }: ReturnType<ReturnType<typeof renderMap>['view']>) => ({
    x: body.width / EM / 2 + x + 2 * CELL.x * scale,
    y: body.height / EM / 2 + y + 3 * CELL.y * scale,
  })
  // 글자 크기를 읽지 못하면 쓰는 값이다.
  const EM = 14

  it('아직 옮기지 않았으면 지금 있는 방이 다시 가운데 온다', () => {
    // 휴대폰에서 명령으로 열면 화면 키보드가 내려가며 커진다.
    const { view } = renderMap()
    resize({ width: 390, height: 700 })
    const { x, y } = squareAt(view())
    expect(x).toBeCloseTo(390 / EM / 2)
    expect(y).toBeCloseTo(700 / EM / 2)
  })

  it('옮긴 뒤에는 보이던 것이 왼쪽 위에서 같은 자리에 있다', () => {
    const { picture, view } = renderMap()
    fireEvent.keyDown(picture, { key: 'ArrowLeft' })
    const before = squareAt(view())
    resize({ width: 700, height: 500 })
    const after = squareAt(view())
    expect(after.x).toBeCloseTo(before.x)
    expect(after.y).toBeCloseTo(before.y)
  })

  it('보이던 방이 모두 밀려나면 하나는 보이게 되돌린다', () => {
    const { picture, view } = renderMap()
    for (let count = 0; count < 50; count += 1) fireEvent.keyDown(picture, { key: 'ArrowLeft' })
    resize({ width: 200, height: 120 })
    const { x, y } = squareAt(view())
    // 칸(6×4)의 가운데가 가장자리에서 반 칸 안에 있다.
    const [width, height] = [200 / EM, 120 / EM]
    const tiles = [
      { x, y },
      { x, y: y - CELL.y },
      { x: x - CELL.x, y },
      { x, y: y + CELL.y },
    ]
    const shown = tiles.filter(
      (it) => it.x > 2.9 && it.x < width - 2.9 && it.y > 1.9 && it.y < height - 1.9,
    )
    expect(shown).not.toHaveLength(0)
  })
})
