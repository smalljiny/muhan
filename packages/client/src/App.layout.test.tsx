import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { PROTOCOL_VERSION } from 'shared'
import { describe, expect, it } from 'vitest'

import { App } from './App'
import { driveToEntered, driveToSelecting, emit, makeFakeSocket } from './test/appHarness.testutil'
import { openExtraInputs } from './test/extraInputs.testutil'
import { inventorySnapshotEvent, makeItemView } from './test/inventoryFixtures.testutil'
import { makeRoom, roomEvent } from './test/roomFixtures.testutil'
import { makeStats, statsEvent } from './test/statsFixtures.testutil'

function renderEntered() {
  const socket = makeFakeSocket()
  render(<App socketFactory={() => socket} />)
  driveToEntered(socket)
  return socket
}

function renderFull() {
  const socket = renderEntered()
  emit(socket, statsEvent(makeStats()))
  emit(
    socket,
    inventorySnapshotEvent('entry', [
      makeItemView({ id: 'w', name: '장검', equipped: true, slot: 19 }),
      makeItemView({ id: 'd', name: '물약', useVerb: 'drink' }),
      makeItemView({ id: 'r', name: '두루마리', useVerb: 'read' }),
      makeItemView({ id: 'z', name: '막대', useVerb: 'zap' }),
    ]),
  )
  emit(socket, roomEvent(makeRoom()))
  return socket
}

const buttonNames = (element: HTMLElement) =>
  within(element)
    .queryAllByRole('button')
    .map((button) => button.textContent)

describe('App 게임 화면의 배치', () => {
  it('나 → 로그 → 입력 영역 → 방 순서로 놓는다', () => {
    renderFull()
    openExtraInputs()

    const ordered = [
      screen.getByRole('banner'),
      screen.getByRole('complementary', { name: '나' }),
      screen.getByRole('group', { name: '보기' }),
      screen.getByRole('log', { name: '기록' }),
      screen.getByRole('group', { name: '이어 쓸 말' }),
      screen.getByRole('textbox', { name: '명령' }),
      screen.getByRole('textbox', { name: '주문명' }),
      screen.getByRole('group', { name: '도망수치 설정' }),
      screen.getByRole('group', { name: '채널 표시' }),
      screen.getByRole('region', { name: '방' }),
    ]
    for (const [index, element] of ordered.slice(1).entries()) {
      const previous = ordered[index]
      expect(
        previous && previous.compareDocumentPosition(element) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy()
    }
  })

  it('왼쪽에 스탯과 소지품이 있고 이름 자리에 레벨이 온다', () => {
    renderFull()

    const self = within(screen.getByRole('complementary', { name: '나' }))
    expect(self.getAllByRole('heading').map((heading) => heading.textContent)).toEqual([
      '레벨 2',
      '소지품',
      '착용 장비',
    ])
    expect(self.getByRole('region', { name: '스탯' })).toBeInTheDocument()
    expect(self.getByRole('region', { name: '소지품' })).toBeInTheDocument()
  })

  it('추가 입력은 처음에 접혀 있고 열면 폼과 채널 표시가 나온다', async () => {
    const user = userEvent.setup()
    renderFull()

    // jsdom은 접힌 details를 접근성 트리에서 빼지 않아 보이는지로 견준다.
    expect(screen.getByLabelText('주문명')).not.toBeVisible()
    expect(screen.getByRole('group', { name: '채널 표시' })).not.toBeVisible()
    expect(screen.getByRole('textbox', { name: '명령' })).toBeVisible()

    await user.click(screen.getByText('추가 입력'))

    const extra = within(screen.getByText('추가 입력').closest('details')!)
    expect(extra.getAllByRole('textbox')).toEqual([
      extra.getByRole('textbox', { name: '주문명' }),
      extra.getByRole('textbox', { name: '도망수치' }),
    ])
    for (const field of extra.getAllByRole('textbox')) expect(field).toBeVisible()
    expect(extra.getByRole('group', { name: '도망수치 설정' })).toBeVisible()
    expect(extra.getByRole('group', { name: '채널 표시' })).toBeVisible()
  })

  it('조작이 모두 남아 있다', () => {
    renderFull()
    openExtraInputs()

    expect(buttonNames(screen.getByRole('region', { name: '방' }))).toEqual([
      '북',
      '동',
      '공격',
      '주워',
    ])
    expect(buttonNames(screen.getByRole('region', { name: '소지품' }))).toEqual([
      ...['버려', '마셔', '버려', '읽어', '버려', '사용'],
      '벗어',
    ])
    expect(buttonNames(screen.getByRole('group', { name: '이어 쓸 말' }))).toEqual([
      ...['도망', '봐', '소지품'],
      ...['들쥐', '단검'],
      ...['숨어', '수련', '잠력격발'],
    ])
    expect(buttonNames(screen.getByRole('group', { name: '보기' }))).toEqual([
      '전체',
      '전투',
      '대화',
    ])
    expect(buttonNames(screen.getByRole('group', { name: '도망수치 설정' }))).toEqual([
      '설정',
      '해제',
    ])
    for (const name of ['명령', '주문명', '도망수치']) {
      expect(screen.getByRole('textbox', { name })).toBeEnabled()
    }
    expect(screen.getByRole('combobox', { name: '대상' })).toBeEnabled()
    for (const name of ['보내기', '주문']) {
      expect(screen.getByRole('button', { name })).toBeEnabled()
    }
    expect(screen.getAllByRole('checkbox')).toHaveLength(11)
  })

  it('끊기면 재연결이, 오류가 오면 닫기가 보인다', () => {
    const socket = renderFull()
    emit(socket, { type: 'error', code: 'rule_rejected', message: '길이 막혔습니다' })
    expect(within(screen.getByRole('alert')).getByRole('button', { name: '닫기' })).toBeEnabled()
    expect(screen.queryByRole('button', { name: '재연결' })).not.toBeInTheDocument()

    act(() => socket.onclose?.(new CloseEvent('close')))

    expect(screen.getByRole('button', { name: '재연결' })).toBeEnabled()
  })
})

describe('App 머리글의 방 이름', () => {
  const header = () => within(screen.getByRole('banner'))

  it('옮긴 방의 이름으로 바뀌고 가려지면 비운다', () => {
    const socket = renderFull()
    expect(header().getByText('무한의 광장')).toBeInTheDocument()

    emit(socket, roomEvent(makeRoom({ roomId: 2, name: '좁은 골목' })))
    expect(header().getByText('좁은 골목')).toBeInTheDocument()
    expect(header().queryByText('무한의 광장')).not.toBeInTheDocument()

    emit(socket, roomEvent(makeRoom({ roomId: 3, obscured: 'dark' })))
    expect(header().queryByText('무한의 광장')).not.toBeInTheDocument()
  })

  it('다시 고르는 단계로 돌아가면 지난 방의 이름을 지운다', () => {
    const socket = renderFull()

    emit(socket, { type: 'system:hello', protocolVersion: PROTOCOL_VERSION })

    expect(header().getByRole('heading', { name: '무한대전' })).toBeInTheDocument()
    expect(header().queryByText('무한의 광장')).not.toBeInTheDocument()
    expect(screen.getByText('연결 중…')).toBeInTheDocument()
  })

  it('선택 단계에도 같은 머리글과 선택 버튼이 있다', () => {
    const socket = makeFakeSocket()
    render(<App socketFactory={() => socket} />)
    driveToSelecting(socket)

    expect(header().getByRole('heading', { name: '무한대전' })).toBeInTheDocument()
    expect(within(screen.getByRole('main')).getByRole('button', { name: '선택' })).toBeEnabled()
    expect(
      within(screen.getByRole('main')).getByRole('button', { name: '새 캐릭터 생성' }),
    ).toBeEnabled()
  })
})
