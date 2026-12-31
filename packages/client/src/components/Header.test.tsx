import { render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { makeRoom } from '../test/roomFixtures.testutil'
import { stubViewport } from '../test/viewport.testutil'
import type { RoomState } from '../transport/roomState'
import { Header } from './Header'

function renderHeader(room: RoomState | null) {
  render(<Header room={room} status="ready" onReconnect={vi.fn()} onDisconnect={vi.fn()} />)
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
})
