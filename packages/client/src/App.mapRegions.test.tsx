import { act, fireEvent, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { SETTLE_MS } from './components/useRegionMap'
import { emit } from './test/appHarness.testutil'
import { FOUNTAIN, RATE_LIMITED, streetMapEvent } from './test/mapFixtures.testutil'
import { noticeTexts } from './test/noticeRows.testutil'
import { commandTexts, input } from './test/optionsTable.testutil'
import {
  REFUSED_TEXT,
  map,
  openMap,
  mapButton,
  mapOverlays,
  renderGame,
  STREET,
  MARKET,
  picker,
  title,
  pick,
  useFakeClock,
} from './test/regionMapApp.testutil'
import { stubViewport } from './test/viewport.testutil'

// 연 지역 지도에서 다른 지역으로 바꾸기(region-map-exploration 스펙 §3.6). 여닫음과 다시 청하기는 App.map.test.tsx가 본다.

beforeEach(() => {
  stubViewport(1440)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('App 지역 지도의 지역 바꾸기', () => {
  const wait = useFakeClock()

  function renderOpen() {
    const world = renderGame()
    fireEvent.click(mapButton())
    world.answer()
    const answerStreet = () => emit(world.socket, streetMapEvent())
    return { ...world, answerStreet }
  }
  /** 고르고 멈춘다. */
  const choose = (regionId: number) => {
    pick(regionId)
    wait(SETTLE_MS)
  }
  const typeMap = () => {
    fireEvent.change(input(), { target: { value: '지도' } })
    fireEvent.submit(input())
  }
  const escape = () => fireEvent.keyDown(document.body, { key: 'Escape' })
  const pressMarker = () => {
    const marker = openMap().querySelector(`[data-region-id="${STREET}"]`)
    if (marker === null) throw new Error('표가 없다')
    fireEvent.click(marker)
  }

  it('선택 창에서 고른 지역은 잠시 멈춘 뒤 청하고, 답이 오면 바꾼다. 로그에는 남기지 않는다', () => {
    const { regions, answerStreet } = renderOpen()

    pick(STREET)
    expect(picker().value).toBe(String(STREET))
    wait(SETTLE_MS - 1)
    expect(regions()).toEqual([undefined])
    wait(1)
    expect(regions()).toEqual([undefined, STREET])
    expect(title()).toBe('상가 1층')
    expect(picker().value).toBe(String(STREET))
    answerStreet()

    expect(title()).toBe('마을 거리')
    expect(picker().value).toBe(String(STREET))
    expect(commandTexts()).toEqual(['지도'])
  })

  it('화살표 키를 누르고 있는 것처럼 잇달아 고르면, 답이 곧바로 와도 마지막 것만 청한다', () => {
    const { regions, answer } = renderOpen()
    for (let count = 0; count < 20; count += 1) {
      const regionId = count % 2 === 0 ? STREET : MARKET
      pick(regionId)
      expect(picker().value).toBe(String(regionId))
      wait(30)
      answer()
    }
    expect(regions()).toEqual([undefined])
    pick(STREET)
    wait(SETTLE_MS)
    expect(regions()).toEqual([undefined, STREET])
  })

  it('고르다가 보던 지역으로 돌아오면 청하지 않는다', () => {
    const { regions } = renderOpen()
    pick(STREET)
    choose(MARKET)
    expect(regions()).toEqual([undefined])
    expect(picker().value).toBe(String(MARKET))
  })

  it('출구 표를 누르면 바로 청하고, 기다리는 지역의 표를 거듭 눌러도 다시 청하지 않는다', () => {
    const { regions, answerStreet } = renderOpen()
    pressMarker()
    expect(regions()).toEqual([undefined, STREET])
    pressMarker()

    answerStreet()
    wait(SETTLE_MS)

    expect(title()).toBe('마을 거리')
    expect(regions()).toEqual([undefined, STREET])
  })

  it('거부되면 보던 지도를 그대로 두고 선택 창도 되돌린다', () => {
    const { refuse, regions } = renderOpen()
    choose(STREET)

    refuse()

    expect(title()).toBe('상가 1층')
    expect(picker().value).toBe(String(MARKET))
    expect(mapOverlays()).toEqual([{ role: null, text: REFUSED_TEXT }])
    expect(noticeTexts()).toEqual([REFUSED_TEXT])
    choose(STREET)
    expect(regions()).toEqual([undefined, STREET, STREET])
  })

  it('기다리는 사이 거듭 고르면 겹쳐 보내지 않고, 답이 온 뒤 마지막에 고른 지역만 청한다', () => {
    const { regions, answer, answerStreet } = renderOpen()
    choose(STREET)
    choose(MARKET)
    expect(regions()).toEqual([undefined, STREET])
    expect(picker().value).toBe(String(MARKET))

    answerStreet()
    expect(regions()).toEqual([undefined, STREET, MARKET])
    answer()

    expect(title()).toBe('상가 1층')
    expect(picker().value).toBe(String(MARKET))
  })

  it('기다리는 지역으로 되돌아 고르면 앞의 청으로 바꾼다', () => {
    const { regions, answerStreet } = renderOpen()
    choose(STREET)
    pick(MARKET)
    choose(STREET)

    answerStreet()
    wait(SETTLE_MS)

    expect(regions()).toEqual([undefined, STREET])
    expect(title()).toBe('마을 거리')
  })

  it('버려진 명령이 있은 뒤에 다른 지역을 청하면, 앞에 고른 지역의 늦은 답으로 바뀌지 않는다', () => {
    const { socket, answer, answerStreet, regions } = renderOpen()
    choose(STREET)
    emit(socket, RATE_LIMITED)
    expect(picker().value).toBe(String(MARKET))
    fireEvent.click(mapButton())
    expect(regions()).toEqual([undefined, STREET, undefined])

    answerStreet()
    expect(title()).toBe('상가 1층')

    answer()
    expect(title()).toBe('상가 1층')
  })

  it('버려졌을 수 있는 청 뒤에 보던 지역으로 되돌아 고르면, 늦은 답으로 바뀌지 않게 그 지역을 청한다', () => {
    const { socket, answerStreet, regions } = renderOpen()
    choose(STREET)
    emit(socket, RATE_LIMITED)
    pick(STREET)
    choose(MARKET)
    expect(regions()).toEqual([undefined, STREET, MARKET])

    answerStreet()
    expect(title()).toBe('상가 1층')
  })

  it('지역을 기다리다 `지도`를 치면, 답이 온 뒤 지금 있는 지역을 청해 돌아온다', () => {
    const { answer, answerStreet, regions } = renderOpen()
    choose(STREET)
    typeMap()
    expect(regions()).toEqual([undefined, STREET])

    answerStreet()
    expect(regions()).toEqual([undefined, STREET, undefined])
    answer()

    expect(title()).toBe('상가 1층')
    // 명령은 친 때에 한 번만 남는다.
    expect(commandTexts()).toEqual(['지도', '지도'])
  })

  it('다른 곳을 보다가 `지도`를 치면 지금 있는 방으로 돌아온다', () => {
    const { answer } = renderOpen()
    const layer = () =>
      (openMap().querySelector('[role="img"] > div') as HTMLElement).style.transform
    const home = layer()
    fireEvent.click(within(openMap()).getByRole('button', { name: '확대' }))
    expect(layer()).not.toBe(home)

    typeMap()
    answer()

    expect(layer()).toBe(home)
  })

  it('고르고 멈추기 전에 닫으면 청하지 않고, 다시 열면 지금 있는 지역이다', () => {
    const { answer, regions } = renderOpen()
    pick(STREET)
    escape()
    wait(SETTLE_MS * 4)
    expect(regions()).toEqual([undefined])

    fireEvent.click(mapButton())
    answer()
    expect(regions()).toEqual([undefined, undefined])
    expect(title()).toBe('상가 1층')
    expect(picker().value).toBe(String(MARKET))
  })

  it('닫았다가 다시 열면 바꿔 보던 지역이 아니라 지금 있는 지역이다', () => {
    const { answer, answerStreet, regions } = renderOpen()
    choose(STREET)
    answerStreet()
    escape()
    fireEvent.click(mapButton())
    expect(regions()).toEqual([undefined, STREET, undefined])
    answer()
    expect(title()).toBe('상가 1층')
  })

  it('목록을 고르면 지역을 바꾸거나 닫았다가 다시 열어도 목록이고, Esc 한 번에 닫힌다', () => {
    const { answer, answerStreet } = renderOpen()
    const toggle = () => within(openMap()).getByRole('button', { name: '목록' })
    const firstItem = () =>
      within(within(openMap()).getByRole('region', { name: /방 목록$/ })).getAllByRole(
        'listitem',
      )[0]
    expect(toggle()).toHaveAttribute('aria-pressed', 'false')
    fireEvent.click(toggle())
    choose(STREET)
    answerStreet()
    expect(firstItem()).toHaveTextContent(/^골목길\./)

    escape()
    expect(map()).toBeNull()
    fireEvent.click(mapButton())
    answer()

    expect(toggle()).toHaveAttribute('aria-pressed', 'true')
    expect(firstItem()).toHaveTextContent(/^광장, 지금 있는 방\./)
  })

  it('방을 누르고 정보가 보여도 Esc 한 번에 지도까지 닫고, 방을 눌러 보낸 것은 없다', () => {
    const { frames } = renderOpen()
    const before = frames().length
    const room = openMap().querySelector(`[data-room-id="${FOUNTAIN}"]`)
    if (room === null) throw new Error('방이 없다')
    fireEvent.click(room)
    const info = screen.getByRole('region', { name: '방 정보' })
    act(() => info.focus())
    expect(frames()).toHaveLength(before)

    escape()
    expect(map()).toBeNull()
  })
})
