import { render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { makeRoom } from '../test/roomFixtures.testutil'
import { makeStats } from '../test/statsFixtures.testutil'
import { stubViewport } from '../test/viewport.testutil'
import type { RoomState } from '../transport/roomState'
import type { StatsState } from '../transport/wsClient'
import { Header } from './Header'

function renderHeader(room: RoomState | null) {
  render(<Header room={room} status="ready" onReconnect={vi.fn()} onDisconnect={vi.fn()} />)
  return within(screen.getByRole('banner'))
}

function renderWithStats(width: number, stats: StatsState | null, statsStale = false) {
  stubViewport(width)
  render(
    <Header
      room={null}
      status="ready"
      stats={stats}
      statsStale={statsStale}
      onReconnect={vi.fn()}
      onDisconnect={vi.fn()}
    />,
  )
  return within(screen.getByRole('banner'))
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('Header', () => {
  it('로고가 제목이고 방 이름과 연결 상태를 보인다', () => {
    const header = renderHeader(makeRoom())

    expect(header.getByRole('heading', { level: 1, name: '무한대전' })).toBeInTheDocument()
    expect(header.getByText('무한의 광장')).toBeInTheDocument()
    expect(header.getByRole('status', { name: '연결 상태' })).toHaveTextContent('연결됨')
  })

  it('빈 방 이름은 이름 없는 곳으로 쓴다', () => {
    expect(renderHeader(makeRoom({ name: '' })).getByText('이름 없는 곳')).toBeInTheDocument()
  })

  it.each([
    ['방이 없으면', null],
    ['가려진 방이면', makeRoom({ name: '', obscured: 'dark' })],
    ['이름이 있어도 가려진 방이면', makeRoom({ obscured: 'blind' })],
  ])('%s 방 이름을 비운다', (_name, room) => {
    const header = renderHeader(room)

    expect(header.queryByText('무한의 광장')).not.toBeInTheDocument()
    expect(header.queryByText('이름 없는 곳')).not.toBeInTheDocument()
  })

  it('좁은 화면에서는 연결 상태를 아이콘 버튼 하나로 보인다', () => {
    stubViewport(390)
    render(
      <Header room={null} status="disconnected" onReconnect={vi.fn()} onDisconnect={vi.fn()} />,
    )
    const header = within(screen.getByRole('banner'))

    expect(header.getByRole('button')).toHaveAccessibleName('끊김, 눌러서 다시 연결')
    expect(header.getByRole('status', { name: '연결 상태' })).toHaveTextContent('끊김')
  })

  it('넓은 화면에서는 글자와 `재연결` 버튼 그대로다', () => {
    stubViewport(1440)
    render(
      <Header room={null} status="disconnected" onReconnect={vi.fn()} onDisconnect={vi.fn()} />,
    )
    const header = within(screen.getByRole('banner'))

    expect(header.getByRole('button')).toHaveAccessibleName('재연결')
    expect(header.getByRole('status', { name: '연결 상태' })).toHaveTextContent('끊김')
  })

  it('좁은 화면에서는 로고와 연결 아이콘 사이에 체력과 도력을 보인다', () => {
    const header = renderWithStats(390, makeStats({ hpCurrent: 95, hpMax: 380 }))

    const vitals = header.getByRole('group', { name: '체력과 도력' })
    expect(vitals).toHaveTextContent('체력 95/380')
    expect(vitals).not.toHaveAccessibleDescription()
    const logo = header.getByRole('heading', { name: '무한대전' })
    expect(logo.compareDocumentPosition(vitals)).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
    expect(vitals.compareDocumentPosition(header.getByRole('button'))).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    )
  })

  it('좁은 화면의 체력과 도력이 지금 값이 아니면 그렇다고 설명한다', () => {
    const header = renderWithStats(390, makeStats(), true)

    expect(header.getByRole('group', { name: '체력과 도력' })).toHaveAccessibleDescription(
      '연결이 끊겨 지금 값이 아닙니다',
    )
  })

  it.each([
    ['스탯이 없으면', 390, null],
    ['넓은 화면이면', 1440, makeStats()],
  ])('%s 체력과 도력이 없다', (_name, width, stats) => {
    const header = renderWithStats(width, stats)

    expect(header.queryByRole('group', { name: '체력과 도력' })).not.toBeInTheDocument()
  })
})
