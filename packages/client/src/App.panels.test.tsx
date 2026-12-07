import { render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { App } from './App'
import { driveToEntered, driveToResumed, emit, makeFakeSocket } from './test/appHarness.testutil'
import { makeRoom, roomEvent } from './test/roomFixtures.testutil'
import { makeStats, statsEvent } from './test/statsFixtures.testutil'

// App의 진입 분기 패널 배치 테스트 — App.test.tsx가 800줄 상한을 넘어 새 파일에 둔다.
// 소켓 구동 헬퍼와 스탯·방 픽스처는 testutil을 공유한다.

function renderEntered() {
  const socket = makeFakeSocket()
  render(<App socketFactory={() => socket} />)
  driveToEntered(socket)
  return socket
}

describe('App 스탯 패널 배치', () => {
  it('entered 직후 스탯 영역에 대기 문구를 보인다', () => {
    renderEntered()

    const panel = screen.getByRole('region', { name: '스탯' })
    expect(within(panel).getByText('스탯 정보를 기다리는 중…')).toBeInTheDocument()
    expect(within(panel).queryByRole('meter')).not.toBeInTheDocument()
  })

  it('character:stats 수신 뒤 체력 meter와 수신 값으로 바뀐다', () => {
    const socket = renderEntered()

    emit(socket, statsEvent(makeStats({ hpCurrent: 17, hpMax: 40, gold: 537 })))

    const panel = screen.getByRole('region', { name: '스탯' })
    expect(within(panel).queryByText('스탯 정보를 기다리는 중…')).not.toBeInTheDocument()
    const hp = within(panel).getByRole('meter', { name: '체력' })
    expect(hp).toHaveAttribute('value', '17')
    expect(hp).toHaveAttribute('max', '40')
    expect(within(panel).getByText('17/40')).toBeInTheDocument()
    expect(within(panel).getByText('537냥')).toBeInTheDocument()
  })

  it('resumed 경로에서도 스탯 패널을 렌더한다', () => {
    const socket = makeFakeSocket()
    render(<App socketFactory={() => socket} />)
    driveToResumed(socket)

    expect(screen.getByText('재접속됨')).toBeInTheDocument()
    const panel = screen.getByRole('region', { name: '스탯' })

    emit(socket, statsEvent(makeStats()))
    expect(within(panel).getByRole('meter', { name: '체력' })).toBeInTheDocument()
  })

  it('방을 받으면 스탯 영역이 방 영역보다 DOM상 앞에 온다', () => {
    const socket = renderEntered()

    emit(socket, roomEvent(makeRoom()))

    const stats = screen.getByRole('region', { name: '스탯' })
    const room = screen.getByRole('region', { name: '방' })
    expect(stats.compareDocumentPosition(room) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })
})
