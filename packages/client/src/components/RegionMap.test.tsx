import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import {
  FOUNTAIN,
  FOUNTAIN_ROOM,
  makeMapRoom,
  mapEvent,
  SQUARE,
  unlocatedMapEvent,
} from '../test/mapFixtures.testutil'
import { RegionMap } from './RegionMap'
import { CELL } from './regionMapGeometry'

const UNLOCATED = '지금 있는 곳을 알 수 없습니다'

function renderMap(map = mapEvent()) {
  const onClose = vi.fn()
  render(<RegionMap map={map} onClose={onClose} frameRef={{ current: null }} />)
  const frame = screen.getByRole('region', { name: '지역 지도' })
  const picture = within(frame).getByRole('img')
  const room = (roomId: number) => picture.querySelector(`[data-room-id="${roomId}"]`)
  return { onClose, frame, picture, room }
}

describe('RegionMap', () => {
  it('지역 이름을 제목으로 두고, `닫기`를 누르면 닫는다', async () => {
    const { onClose, frame } = renderMap()
    expect(within(frame).getByRole('heading')).toHaveTextContent('상가 1층')

    await userEvent.click(within(frame).getByRole('button', { name: '닫기' }))

    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('그림은 이름 하나만 가지고, 안에 누르거나 초점이 갈 것이 없다', () => {
    const { picture } = renderMap()
    expect(picture).toHaveAccessibleName('상가 1층 지도')
    expect(picture.querySelectorAll('button, a, [tabindex], [role], [aria-label]')).toHaveLength(0)
  })

  it('아는 방의 이름을 적고 지금 있는 방 하나만 표시한다', () => {
    const { picture, room } = renderMap()
    expect(room(SQUARE)).toHaveTextContent('광장')
    expect(room(FOUNTAIN)).toHaveTextContent('분수대')
    expect([...picture.querySelectorAll('[data-here]')]).toEqual([room(SQUARE)])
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
    expect(layer.style.transform).toBe(`translate(${-2 * CELL.x}em, ${-3 * CELL.y}em)`)
  })

  it('지금 있는 방의 번호가 없을 때만 알 수 없다고 알린다', () => {
    const { frame, picture } = renderMap(unlocatedMapEvent())
    expect(within(frame).getByRole('status')).toHaveTextContent(UNLOCATED)
    expect(frame).toHaveAccessibleDescription(UNLOCATED)
    expect(picture.querySelector('[data-here]')).toBeNull()
  })

  it('지금 있는 방의 번호가 있으면 알림이 비어 있다', () => {
    const { frame } = renderMap()
    expect(within(frame).getByRole('status')).toBeEmptyDOMElement()
  })
})
