// 지역 지도 App 테스트 공용 하네스 — 게임에 들어간 화면에서 지도를 청하고, 답하고, 거부한다.
import { act, fireEvent, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, vi } from 'vitest'

import { emit } from './appHarness.testutil'
import { menuItem } from './gameMenu.testutil'
import { mapEvent, MARKET_REGION, STREET_REGION } from './mapFixtures.testutil'
import { input, renderWith } from './optionsTable.testutil'
import { makeRoom, roomEvent } from './roomFixtures.testutil'

export const REFUSED_TEXT = '그런 지역은 알지 못합니다.'

/** 넓은 화면에서는 region이고, 화면 전체를 덮는 좁은 화면에서는 dialog다. */
export const map = () =>
  screen.queryByRole('region', { name: '지역 지도' }) ??
  screen.queryByRole('dialog', { name: '지역 지도' })
export const openMap = () => {
  const frame = map()
  if (frame === null) throw new Error('지도가 열려 있지 않다')
  return frame
}
/** 넓은 화면의 `지도`와, 좁은 화면에서 연 방 패널의 `지도`. */
export const mapButton = () => screen.getByRole('button', { name: '지도' })
/** 지도를 여는 버튼. 좁은 화면에서 방 패널을 열지 않았으면 메뉴를 열어 찾는다. */
export const mapOpener = () => screen.queryByRole('button', { name: '지도' }) ?? menuItem('지도')
const mapHead = () => {
  const head = within(openMap()).getByRole('heading', { level: 2 }).parentElement
  if (head === null) throw new Error('지도의 제목 줄이 없다')
  return head
}
/** 지도를 닫는 버튼. 지도 위에 겹친 배너와 안내에도 `닫기`가 있다. */
export const closeButton = () => within(mapHead()).getByRole('button', { name: '닫기' })
/** 지도 위에 겹친 배너와 안내의 `닫기`. 위에서부터다. 방 정보를 열면 그 `닫기`도 든다. */
export const overlayDismissals = () => {
  const close = closeButton()
  return within(openMap())
    .getAllByRole('button', { name: '닫기' })
    .filter((it) => it !== close)
}
/** 그 `닫기`가 든 배너나 안내의 role과 글. */
export const overlayOf = ({ parentElement }: HTMLElement) => ({
  role: parentElement?.getAttribute('role') ?? null,
  text: parentElement?.firstElementChild?.textContent,
})
/** 지도 위에 겹친 배너와 안내의 role과 글. 위에서부터다. */
export const mapOverlays = () => overlayDismissals().map(overlayOf)
export const hereId = () => openMap().querySelector('[data-here]')?.getAttribute('data-room-id')

export function renderGame() {
  const world = renderWith()
  const { user, socket, frames } = world
  const sent = () =>
    (frames() as { type: string; id: string; regionId?: number }[]).filter(
      ({ type }) => type === 'map:view',
    )
  const requestIds = () => sent().map(({ id }) => id)
  const requests = () => sent().length
  /** 청한 지역의 번호. 지금 있는 지역을 청했으면 undefined다. */
  const regions = () => sent().map(({ regionId }) => regionId)
  const byCommand = async () => {
    await user.type(input(), '지도{Enter}')
  }
  const byButton = () => user.click(mapOpener())
  const answer = (...args: Parameters<typeof mapEvent>) => emit(socket, mapEvent(...args))
  /** 몇 번째 청을 거부한다. 정하지 않으면 마지막 청이다. */
  const refuse = (index = -1) =>
    emit(socket, {
      type: 'error',
      code: 'rule_rejected',
      message: REFUSED_TEXT,
      correlationId: requestIds().at(index),
    })
  const enterRoom = (roomId: number) => emit(socket, roomEvent(makeRoom({ roomId })))
  return { ...world, requests, regions, enterRoom, byCommand, byButton, answer, refuse }
}

export const STREET = STREET_REGION.id
export const MARKET = MARKET_REGION.id
export const picker = () => within(openMap()).getByRole<HTMLSelectElement>('combobox')
export const title = () => within(openMap()).getByRole('heading', { level: 2 }).textContent
export const pick = (regionId: number) =>
  fireEvent.change(picker(), { target: { value: regionId } })

/** describe 안에서 시계를 가짜로 바꾸고, 시간을 보내는 함수를 돌려준다. user-event는 기다리다 멈추므로 fireEvent를 쓴다. */
export function useFakeClock() {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] })
  })
  afterEach(() => {
    vi.useRealTimers()
  })
  return (ms: number) =>
    act(() => {
      vi.advanceTimersByTime(ms)
    })
}
