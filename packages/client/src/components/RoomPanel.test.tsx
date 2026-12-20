import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import { makeRoom } from '../test/roomFixtures.testutil'
import { applyPresence, type PresenceEvent } from '../transport/presence'
import { RoomPanel } from './RoomPanel'

// 방 픽스처는 test/roomFixtures.testutil의 makeRoom을 그대로 쓴다 — 전송 계층 테스트와 같은
// 정의를 공유해야 계약이 갈라지지 않는다(리터럴 사본을 새로 만들지 않는다).

describe('RoomPanel', () => {
  it('renders the room name, description, exits, people, items and creatures', () => {
    render(
      <RoomPanel
        room={makeRoom()}
        selfCharacterId={null}
        onMove={vi.fn()}
        onAttack={vi.fn()}
        onGetItem={vi.fn()}
      />,
    )

    expect(screen.getByRole('heading', { name: '무한의 광장' })).toBeInTheDocument()
    expect(screen.getByText('넓은 광장이 펼쳐져 있다.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '북' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '동' })).toBeInTheDocument()
    expect(within(screen.getByLabelText('사람')).getByText('타이')).toBeInTheDocument()
    expect(within(screen.getByLabelText('사물')).getByText('단검')).toBeInTheDocument()

    const creatures = within(screen.getByLabelText('몬스터'))
    expect(creatures.getByText('들쥐')).toBeInTheDocument()
    expect(creatures.getByText('Lv.2')).toBeInTheDocument()
  })

  // 가려진 방(obscured, 스펙 §3.5·D10) — 문구 줄과 알림만 그린다. 서버가 내용을 비워 보내지만
  // 패널이 obscured만으로 섹션을 건너뛰는지 확인하려고 내용 필드를 채운 픽스처를 쓴다.
  const BLIND_LINE = '당신은 눈이 멀어 아무것도 볼 수 없습니다.'
  const DARK_LINE = '너무 어두워서 볼 수가 없습니다.'

  function renderObscured(obscured: 'dark' | 'blind') {
    render(
      <RoomPanel
        room={makeRoom({ obscured, notices: ['개발전사님이 도착하였습니다.'] })}
        selfCharacterId={null}
        onMove={vi.fn()}
        onAttack={vi.fn()}
        onGetItem={vi.fn()}
      />,
    )
  }

  function expectRoomContentHidden() {
    expect(screen.queryByRole('heading')).not.toBeInTheDocument()
    expect(screen.queryByText('무한의 광장')).not.toBeInTheDocument()
    expect(screen.queryByText('넓은 광장이 펼쳐져 있다.')).not.toBeInTheDocument()
    expect(screen.queryByText('이름 없는 곳')).not.toBeInTheDocument()
    expect(screen.queryByText('나갈 곳이 없다.')).not.toBeInTheDocument()
    expect(screen.queryByLabelText('출구')).not.toBeInTheDocument()
    expect(screen.queryByLabelText('사람')).not.toBeInTheDocument()
    expect(screen.queryByLabelText('사물')).not.toBeInTheDocument()
    expect(screen.queryByLabelText('몬스터')).not.toBeInTheDocument()
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
    expect(
      within(screen.getByLabelText('알림')).getByText('개발전사님이 도착하였습니다.'),
    ).toBeInTheDocument()
  }

  it('renders only the blind and dark lines plus notices for an obscured blind room', () => {
    renderObscured('blind')

    const lines = screen.getAllByText(/볼 수/)
    expect(lines.map((line) => line.textContent)).toEqual([BLIND_LINE, DARK_LINE])
    expectRoomContentHidden()
  })

  it('renders only the dark line plus notices for an obscured dark room', () => {
    renderObscured('dark')

    const lines = screen.getAllByText(/볼 수/)
    expect(lines.map((line) => line.textContent)).toEqual([DARK_LINE])
    expectRoomContentHidden()
  })

  it('falls back to 이름 없는 곳 when the room name is empty (OQ2)', () => {
    render(
      <RoomPanel
        room={makeRoom({ name: '' })}
        selfCharacterId={null}
        onMove={vi.fn()}
        onAttack={vi.fn()}
        onGetItem={vi.fn()}
      />,
    )

    expect(screen.getByRole('heading', { name: '이름 없는 곳' })).toBeInTheDocument()
  })

  it("falls back to 설명이 없다. when the long description is empty (OQ2')", () => {
    render(
      <RoomPanel
        room={makeRoom({ longDesc: '' })}
        selfCharacterId={null}
        onMove={vi.fn()}
        onAttack={vi.fn()}
        onGetItem={vi.fn()}
      />,
    )

    expect(screen.getByText('설명이 없다.')).toBeInTheDocument()
  })

  const TWO_OCCUPANTS = [
    { characterId: 'c1', name: '타이' },
    { characterId: 'c2', name: '테스토스' },
  ]

  it.each([
    { selfCharacterId: null, expected: ['타이', '테스토스'] },
    { selfCharacterId: 'c1', expected: ['테스토스'] },
  ])(
    'lists occupants minus self (selfCharacterId=$selfCharacterId)',
    ({ selfCharacterId, expected }) => {
      render(
        <RoomPanel
          room={makeRoom({ occupants: TWO_OCCUPANTS })}
          selfCharacterId={selfCharacterId}
          onMove={vi.fn()}
          onAttack={vi.fn()}
          onGetItem={vi.fn()}
        />,
      )
      const names = within(screen.getByLabelText('사람'))
        .getAllByRole('listitem')
        .map((li) => li.textContent)
      expect(names).toEqual(expected)
    },
  )

  it('omits the people section entirely when self-exclusion empties it', () => {
    // makeRoom()의 점유자는 c1 하나뿐이라 본인 제외 후 0명이 된다 — 빈 목록이 아니라 섹션 자체가 없어야 한다.
    render(
      <RoomPanel
        room={makeRoom()}
        selfCharacterId="c1"
        onMove={vi.fn()}
        onAttack={vi.fn()}
        onGetItem={vi.fn()}
      />,
    )

    expect(screen.queryByLabelText('사람')).not.toBeInTheDocument()
    expect(screen.queryByText('타이')).not.toBeInTheDocument()
  })

  it('omits the items and creatures sections when those lists are empty', () => {
    render(
      <RoomPanel
        room={makeRoom({ items: [], creatures: [] })}
        selfCharacterId={null}
        onMove={vi.fn()}
        onAttack={vi.fn()}
        onGetItem={vi.fn()}
      />,
    )

    expect(screen.queryByLabelText('사물')).not.toBeInTheDocument()
    expect(screen.queryByLabelText('몬스터')).not.toBeInTheDocument()
  })

  it('calls onMove with the exit name verbatim when an exit button is clicked', async () => {
    const user = userEvent.setup()
    const onMove = vi.fn()
    render(
      <RoomPanel
        room={makeRoom()}
        selfCharacterId={null}
        onMove={onMove}
        onAttack={vi.fn()}
        onGetItem={vi.fn()}
      />,
    )

    await user.click(screen.getByRole('button', { name: '동' }))

    expect(onMove).toHaveBeenCalledTimes(1)
    expect(onMove).toHaveBeenCalledWith('동')
  })

  it('disables every exit button and ignores clicks when disabled', async () => {
    const user = userEvent.setup()
    const onMove = vi.fn()
    render(
      <RoomPanel
        room={makeRoom()}
        selfCharacterId={null}
        onMove={onMove}
        onAttack={vi.fn()}
        onGetItem={vi.fn()}
        disabled
      />,
    )

    const north = screen.getByRole('button', { name: '북' })
    const east = screen.getByRole('button', { name: '동' })
    expect(north).toBeDisabled()
    expect(east).toBeDisabled()

    await user.click(north)
    await user.click(east)

    expect(onMove).not.toHaveBeenCalled()
  })

  it('keeps exit buttons enabled when disabled is omitted', () => {
    render(
      <RoomPanel
        room={makeRoom()}
        selfCharacterId={null}
        onMove={vi.fn()}
        onAttack={vi.fn()}
        onGetItem={vi.fn()}
      />,
    )

    expect(screen.getByRole('button', { name: '북' })).toBeEnabled()
    expect(screen.getByRole('button', { name: '동' })).toBeEnabled()
  })

  it('labels exit buttons with the exit name only — no lock or door state (OQ3)', () => {
    render(
      <RoomPanel
        room={makeRoom()}
        selfCharacterId={null}
        onMove={vi.fn()}
        onAttack={vi.fn()}
        onGetItem={vi.fn()}
      />,
    )

    const labels = within(screen.getByLabelText('출구'))
      .getAllByRole('button')
      .map((button) => button.textContent)
    expect(labels).toEqual(['북', '동'])
  })

  it('renders a no-exit notice instead of the exit section when exits are empty', () => {
    render(
      <RoomPanel
        room={makeRoom({ exits: [] })}
        selfCharacterId={null}
        onMove={vi.fn()}
        onAttack={vi.fn()}
        onGetItem={vi.fn()}
      />,
    )

    expect(screen.getByText('나갈 곳이 없다.')).toBeInTheDocument()
    expect(screen.queryByLabelText('출구')).not.toBeInTheDocument()
    // 사물·몬스터 행의 조작 버튼(주워·공격)은 출구와 무관하게 남는다 — 출구 버튼이 하나도 없음을
    // 패널 전체 버튼 중 행 조작 버튼만 남는다는 것으로 확인한다.
    const labels = screen.queryAllByRole('button').map((button) => button.textContent)
    expect(labels).toEqual(['주워', '공격'])
  })

  it('renders a hostile occupant name as text without creating an element from it', () => {
    const payload = '<script>alert(1)</script>'
    const room = makeRoom({ occupants: [{ characterId: 'c2', name: payload }] })
    const { container } = render(
      <RoomPanel
        room={room}
        selfCharacterId="c1"
        onMove={vi.fn()}
        onAttack={vi.fn()}
        onGetItem={vi.fn()}
      />,
    )

    expect(container.querySelector('script')).toBeNull()
    expect(screen.getByText(payload)).toBeInTheDocument()
  })

  describe('attack and pickup buttons', () => {
    // 같은 이름 몬스터 두 마리 — 이름이 아니라 instanceId로 지목해야 서수 오지목이 없다(G1·G2).
    const TWIN_RATS = [
      { instanceId: '64:c0', name: '들쥐', level: 2 },
      { instanceId: '64:c1', name: '들쥐', level: 2 },
    ]
    const TWO_ITEMS = [
      { instanceId: '64:i0', name: '37냥' },
      { instanceId: '64:i1', name: '단검' },
    ]

    function renderWithHandlers(
      room = makeRoom({ creatures: TWIN_RATS, items: TWO_ITEMS }),
      disabled?: boolean,
    ) {
      const onAttack = vi.fn()
      const onGetItem = vi.fn()
      const onMove = vi.fn()
      const result = render(
        <RoomPanel
          room={room}
          selfCharacterId={null}
          onMove={onMove}
          onAttack={onAttack}
          onGetItem={onGetItem}
          disabled={disabled}
        />,
      )
      return { ...result, onAttack, onGetItem, onMove }
    }

    function rowsOf(label: string): HTMLElement[] {
      return within(screen.getByLabelText(label)).getAllByRole('listitem')
    }

    // 목록의 index번째 행 — 없으면 즉시 실패시킨다(인덱스 접근의 undefined를 단정으로 좁힌다).
    function rowAt(label: string, index: number): HTMLElement {
      const row = rowsOf(label)[index]
      if (row === undefined) throw new Error(`${label} 목록에 ${index}번째 행이 없다`)
      return row
    }

    it('calls onAttack with each creature row instanceId, even for same-named creatures', async () => {
      const user = userEvent.setup()
      const { onAttack, onMove } = renderWithHandlers()

      await user.click(within(rowAt('몬스터', 1)).getByRole('button', { name: '공격' }))
      await user.click(within(rowAt('몬스터', 0)).getByRole('button', { name: '공격' }))

      expect(onAttack.mock.calls).toEqual([['64:c1'], ['64:c0']])
      expect(onMove).not.toHaveBeenCalled()
    })

    it('calls onGetItem with each item row instanceId', async () => {
      const user = userEvent.setup()
      const { onGetItem, onAttack } = renderWithHandlers()

      await user.click(within(rowAt('사물', 1)).getByRole('button', { name: '주워' }))
      await user.click(within(rowAt('사물', 0)).getByRole('button', { name: '주워' }))

      expect(onGetItem.mock.calls).toEqual([['64:i1'], ['64:i0']])
      expect(onAttack).not.toHaveBeenCalled()
    })

    it('disables attack and pickup buttons and ignores clicks when disabled', async () => {
      const user = userEvent.setup()
      const { onAttack, onGetItem } = renderWithHandlers(undefined, true)

      const attacks = within(screen.getByLabelText('몬스터')).getAllByRole('button', {
        name: '공격',
      })
      const pickups = within(screen.getByLabelText('사물')).getAllByRole('button', { name: '주워' })
      expect(attacks).toHaveLength(2)
      expect(pickups).toHaveLength(2)
      for (const button of [...attacks, ...pickups]) {
        expect(button).toBeDisabled()
        await user.click(button)
      }

      expect(onAttack).not.toHaveBeenCalled()
      expect(onGetItem).not.toHaveBeenCalled()
    })

    it('keeps attack and pickup buttons enabled when disabled is omitted', () => {
      renderWithHandlers()

      expect(screen.getAllByRole('button', { name: '공격' })[0]).toBeEnabled()
      expect(screen.getAllByRole('button', { name: '주워' })[0]).toBeEnabled()
    })

    it('renders no buttons on people rows (PvP buttons are a non-goal)', () => {
      renderWithHandlers(makeRoom({ occupants: [{ characterId: 'c2', name: '테스토스' }] }))

      expect(within(rowAt('사람', 0)).queryAllByRole('button')).toHaveLength(0)
    })

    it('exposes data-instance-id on creature and item rows and data-room-id on the section', () => {
      renderWithHandlers(makeRoom({ roomId: 64, creatures: TWIN_RATS, items: TWO_ITEMS }))

      expect(screen.getByLabelText('방')).toHaveAttribute('data-room-id', '64')
      expect(rowsOf('몬스터').map((li) => li.getAttribute('data-instance-id'))).toEqual([
        '64:c0',
        '64:c1',
      ])
      expect(rowsOf('사물').map((li) => li.getAttribute('data-instance-id'))).toEqual([
        '64:i0',
        '64:i1',
      ])
    })

    it('renders hostile item and creature names as text only next to the buttons', () => {
      const room = makeRoom({
        items: [{ instanceId: 'i9', name: '<img src=x>' }],
        creatures: [{ instanceId: 'm9', name: '<b>쥐</b>', level: 1 }],
      })
      const { container } = renderWithHandlers(room)

      expect(container.querySelector('img')).toBeNull()
      expect(container.querySelector('b')).toBeNull()
      expect(screen.getByText('<img src=x>')).toBeInTheDocument()
      expect(screen.getByText('<b>쥐</b>')).toBeInTheDocument()
    })
  })

  describe('notices', () => {
    // world:presence 픽스처 — 대상은 makeRoom() 점유자(c1)와 다른 c2다.
    function presence(change: PresenceEvent['change'], name = '개발전사'): PresenceEvent {
      return {
        type: 'world:presence',
        roomId: 1,
        subject: { kind: 'player', characterId: 'c2', name },
        change,
      }
    }

    it('renders notices in order under the 알림 list', () => {
      const notices = ['개발전사님이 도착하였습니다.', '개발전사님이 북쪽으로 갔습니다.']
      render(
        <RoomPanel
          room={makeRoom({ notices })}
          selfCharacterId="c1"
          onMove={vi.fn()}
          onAttack={vi.fn()}
          onGetItem={vi.fn()}
        />,
      )

      const items = within(screen.getByLabelText('알림'))
        .getAllByRole('listitem')
        .map((li) => li.textContent)
      expect(items).toEqual(notices)
    })

    it('renders repeated identical notices as separate items', () => {
      // 같은 문장이 반복될 수 있다(같은 사람이 들락날락) — 둘 다 보여야 한다.
      const notices = ['개발전사님이 도착하였습니다.', '개발전사님이 도착하였습니다.']
      render(
        <RoomPanel
          room={makeRoom({ notices })}
          selfCharacterId="c1"
          onMove={vi.fn()}
          onAttack={vi.fn()}
          onGetItem={vi.fn()}
        />,
      )

      expect(within(screen.getByLabelText('알림')).getAllByRole('listitem')).toHaveLength(2)
    })

    it('omits the notices list when there are no notices', () => {
      render(
        <RoomPanel
          room={makeRoom({ notices: [] })}
          selfCharacterId="c1"
          onMove={vi.fn()}
          onAttack={vi.fn()}
          onGetItem={vi.fn()}
        />,
      )

      expect(screen.queryByLabelText('알림')).not.toBeInTheDocument()
    })

    it('renders a notice with a markup name as text only', () => {
      const room = applyPresence(
        makeRoom({ notices: [] }),
        presence({ change: 'entered', announce: true }, '<b>x</b>'),
      )
      const { container } = render(
        <RoomPanel
          room={room}
          selfCharacterId="c1"
          onMove={vi.fn()}
          onAttack={vi.fn()}
          onGetItem={vi.fn()}
        />,
      )

      expect(container.querySelector('b')).toBeNull()
      expect(
        within(screen.getByLabelText('알림')).getByText('<b>x</b>님이 도착하였습니다.'),
      ).toBeInTheDocument()
    })

    it('drops an exited occupant from people without adding a notice', () => {
      const start = makeRoom({
        occupants: [
          { characterId: 'c1', name: '타이' },
          { characterId: 'c2', name: '개발전사' },
        ],
        notices: [],
      })
      const room = applyPresence(start, presence({ change: 'exited', announce: false }))
      render(
        <RoomPanel
          room={room}
          selfCharacterId="c1"
          onMove={vi.fn()}
          onAttack={vi.fn()}
          onGetItem={vi.fn()}
        />,
      )

      expect(screen.queryByText('개발전사')).not.toBeInTheDocument()
      expect(screen.queryByLabelText('사람')).not.toBeInTheDocument()
      expect(screen.queryByLabelText('알림')).not.toBeInTheDocument()
    })
  })
})
