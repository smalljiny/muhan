import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import { IDLE_MAP_BUTTON } from '../test/mapFixtures.testutil'
import { makeRoom } from '../test/roomFixtures.testutil'
import { applyPresence, type PresenceEvent } from '../transport/presence'
import { RoomPanel } from './RoomPanel'

// 방 픽스처는 test/roomFixtures.testutil의 makeRoom을 그대로 쓴다 — 전송 계층 테스트와 같은
// 정의를 공유해야 계약이 갈라지지 않는다(리터럴 사본을 새로 만들지 않는다).

describe('RoomPanel', () => {
  it('renders exits, creatures, people and items under their headings in order', () => {
    render(
      <RoomPanel
        room={makeRoom()}
        selfCharacterId={null}
        onMove={vi.fn()}
        onAttack={vi.fn()}
        onTalk={vi.fn()}
        onGetItem={vi.fn()}
        mapButton={IDLE_MAP_BUTTON}
      />,
    )

    expect(screen.getAllByRole('heading', { level: 2 }).map((el) => el.textContent)).toEqual([
      '출구',
      '몬스터',
      '사람',
      '사물',
    ])
    expect(screen.getByRole('button', { name: /^북,/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /^동,/ })).toBeInTheDocument()
    expect(within(screen.getByLabelText('사람')).getByText('타이')).toBeInTheDocument()
    expect(within(screen.getByLabelText('사물')).getByText('단검')).toBeInTheDocument()

    const creatures = within(screen.getByLabelText('몬스터'))
    expect(creatures.getByText('들쥐')).toBeInTheDocument()
    expect(creatures.getByText('Lv.2')).toBeInTheDocument()
  })

  // 가려진 방(obscured, 스펙 §3.5·D10) — 문구 줄만 그린다. 서버가 내용을 비워 보내지만
  // 패널이 obscured만으로 섹션을 건너뛰는지 확인하려고 내용 필드를 채운 픽스처를 쓴다.
  const BLIND_LINE = '당신은 눈이 멀어 아무것도 볼 수 없습니다.'
  const DARK_LINE = '너무 어두워서 볼 수가 없습니다.'

  function renderObscured(obscured: 'dark' | 'blind') {
    render(
      <RoomPanel
        room={makeRoom({ obscured })}
        selfCharacterId={null}
        onMove={vi.fn()}
        onAttack={vi.fn()}
        onTalk={vi.fn()}
        onGetItem={vi.fn()}
        mapButton={IDLE_MAP_BUTTON}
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
    // 지도는 방을 볼 수 없어도 연다.
    expect(screen.getAllByRole('button').map((it) => it.textContent)).toEqual(['지도'])
  }

  it('renders only the blind and dark lines for an obscured blind room', () => {
    renderObscured('blind')

    const lines = screen.getAllByText(/볼 수/)
    expect(lines.map((line) => line.textContent)).toEqual([BLIND_LINE, DARK_LINE])
    expectRoomContentHidden()
  })

  it('renders only the dark line for an obscured dark room', () => {
    renderObscured('dark')

    const lines = screen.getAllByText(/볼 수/)
    expect(lines.map((line) => line.textContent)).toEqual([DARK_LINE])
    expectRoomContentHidden()
  })

  // 설명은 로그의 방 띠(RoomBand)가 빈 값의 대체 문구까지 맡는다.
  it.each([
    ['이름과 설명이 있어도', {}, '무한의 광장'],
    ['이름이 비어도', { name: '' }, '이름 없는 곳'],
    ['설명이 비어도', { longDesc: '' }, '무한의 광장'],
  ])('%s 방 이름은 인접 지도에만 있고 설명은 그리지 않는다', (_name, overrides, shown) => {
    render(
      <RoomPanel
        room={makeRoom(overrides)}
        selfCharacterId={null}
        onMove={vi.fn()}
        onAttack={vi.fn()}
        onTalk={vi.fn()}
        onGetItem={vi.fn()}
        mapButton={IDLE_MAP_BUTTON}
      />,
    )

    expect(screen.getByRole('list', { name: '출구' })).toContainElement(screen.getByText(shown))
    for (const text of ['넓은 광장이 펼쳐져 있다.', '설명이 없다.']) {
      expect(screen.queryByText(text)).not.toBeInTheDocument()
    }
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
          onTalk={vi.fn()}
          onGetItem={vi.fn()}
          mapButton={IDLE_MAP_BUTTON}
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
        onTalk={vi.fn()}
        onGetItem={vi.fn()}
        mapButton={IDLE_MAP_BUTTON}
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
        onTalk={vi.fn()}
        onGetItem={vi.fn()}
        mapButton={IDLE_MAP_BUTTON}
      />,
    )

    expect(screen.queryByLabelText('사물')).not.toBeInTheDocument()
    expect(screen.queryByLabelText('몬스터')).not.toBeInTheDocument()
    expect(screen.queryByLabelText('이야기 상대')).not.toBeInTheDocument()
  })

  it('calls onMove with the exit name verbatim when an exit button is clicked', async () => {
    const user = userEvent.setup()
    const onMove = vi.fn()
    render(
      <RoomPanel
        room={makeRoom({ exitPlaces: ['분수대', '성문'] })}
        selfCharacterId={null}
        onMove={onMove}
        onAttack={vi.fn()}
        onTalk={vi.fn()}
        onGetItem={vi.fn()}
        mapButton={IDLE_MAP_BUTTON}
      />,
    )

    await user.click(screen.getByRole('button', { name: '동, 성문' }))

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
        onTalk={vi.fn()}
        onGetItem={vi.fn()}
        mapButton={IDLE_MAP_BUTTON}
        disabled
      />,
    )

    const north = screen.getByRole('button', { name: /^북,/ })
    const east = screen.getByRole('button', { name: /^동,/ })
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
        onTalk={vi.fn()}
        onGetItem={vi.fn()}
        mapButton={IDLE_MAP_BUTTON}
      />,
    )

    expect(screen.getByRole('button', { name: /^북,/ })).toBeEnabled()
    expect(screen.getByRole('button', { name: /^동,/ })).toBeEnabled()
  })

  it('labels exit buttons with the direction and the place only — no lock or door state (OQ3)', () => {
    render(
      <RoomPanel
        room={makeRoom()}
        selfCharacterId={null}
        onMove={vi.fn()}
        onAttack={vi.fn()}
        onTalk={vi.fn()}
        onGetItem={vi.fn()}
        mapButton={IDLE_MAP_BUTTON}
      />,
    )

    const labels = within(screen.getByLabelText('출구'))
      .getAllByRole('button')
      .map((button) => button.getAttribute('aria-label'))
    expect(labels).toEqual(['북, 안 가 본 곳', '동, 안 가 본 곳'])
  })

  it('renders a no-exit notice instead of the exit section when exits are empty', () => {
    render(
      <RoomPanel
        room={makeRoom({ exits: [] })}
        selfCharacterId={null}
        onMove={vi.fn()}
        onAttack={vi.fn()}
        onTalk={vi.fn()}
        onGetItem={vi.fn()}
        mapButton={IDLE_MAP_BUTTON}
      />,
    )

    expect(screen.getByText('나갈 곳이 없다.')).toBeInTheDocument()
    expect(screen.queryByLabelText('출구')).not.toBeInTheDocument()
    // `지도`와 사물·몬스터 행의 조작 버튼(주워·공격)은 출구와 무관하게 남는다 — 출구 버튼이 하나도 없음을
    // 패널 전체 버튼 중 그것만 남는다는 것으로 확인한다.
    const labels = screen.queryAllByRole('button').map((button) => button.textContent)
    expect(labels).toEqual(['지도', '공격', '주워'])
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
        onTalk={vi.fn()}
        onGetItem={vi.fn()}
        mapButton={IDLE_MAP_BUTTON}
      />,
    )

    expect(container.querySelector('script')).toBeNull()
    expect(screen.getByText(payload)).toBeInTheDocument()
  })

  describe('attack and pickup buttons', () => {
    // 같은 이름 몬스터 두 마리 — 이름이 아니라 instanceId로 지목해야 서수 오지목이 없다(G1·G2).
    const TWIN_RATS = [
      { instanceId: '64:c0', name: '들쥐', level: 2, unkillable: false },
      { instanceId: '64:c1', name: '들쥐', level: 2, unkillable: false },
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
          onTalk={vi.fn()}
          onGetItem={onGetItem}
          mapButton={IDLE_MAP_BUTTON}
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
        creatures: [{ instanceId: 'm9', name: '<b>쥐</b>', level: 1, unkillable: false }],
      })
      const { container } = renderWithHandlers(room)

      expect(container.querySelector('img')).toBeNull()
      expect(container.querySelector('b')).toBeNull()
      expect(screen.getByText('<img src=x>')).toBeInTheDocument()
      expect(screen.getByText('<b>쥐</b>')).toBeInTheDocument()
    })
  })

  describe('이야기 상대', () => {
    // 이름이 같은 몬스터와 이야기 상대가 한 방에 섞인 경우를 만든 목록이다.
    const RAT = { instanceId: '1:m0', name: '들쥐', level: 2, unkillable: false }
    const FIGHTER = { instanceId: '1:m1', name: '계석치무', level: 125, unkillable: false }
    const FIRST = { instanceId: '1:m2', name: '계석치무', level: 25, unkillable: true }
    const SECOND = { instanceId: '1:m3', name: '계석치무', level: 25, unkillable: true }

    function renderCreatures(creatures = [FIRST, RAT, SECOND, FIGHTER], disabled = false) {
      const onAttack = vi.fn()
      const onTalk = vi.fn()
      render(
        <RoomPanel
          room={makeRoom({ creatures })}
          selfCharacterId={null}
          onMove={vi.fn()}
          onAttack={onAttack}
          onTalk={onTalk}
          onGetItem={vi.fn()}
          mapButton={IDLE_MAP_BUTTON}
          disabled={disabled}
        />,
      )
      return { onAttack, onTalk }
    }

    const headings = () =>
      screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent)
    const rowsOf = (label: string) =>
      within(screen.getByRole('list', { name: label })).getAllByRole('listitem')
    const idsOf = (label: string) => rowsOf(label).map((row) => row.dataset.instanceId)
    const talkButtons = () => screen.getAllByRole('button', { name: '대화' })

    it('몬스터와 사람 사이에 두고, 받은 차례대로 나눈다', () => {
      renderCreatures()

      expect(headings()).toEqual(['출구', '몬스터', '이야기 상대', '사람', '사물'])
      expect(idsOf('몬스터')).toEqual(['1:m0', '1:m1'])
      expect(idsOf('이야기 상대')).toEqual(['1:m2', '1:m3'])
    })

    it('행에는 이름과 대화만 있다', () => {
      renderCreatures()

      expect(rowsOf('이야기 상대').map((row) => row.textContent)).toEqual([
        '계석치무 대화',
        '계석치무 대화',
      ])
      expect(rowsOf('몬스터').map((row) => row.textContent)).toEqual([
        '들쥐 Lv.2 공격',
        '계석치무 Lv.125 공격',
      ])
    })

    it('이름에 몬스터 색을 쓰지 않는다', () => {
      renderCreatures([RAT, FIRST])

      expect(screen.getByText('들쥐').className).toContain('monster')
      expect(screen.getByText('계석치무').className).not.toContain('monster')
    })

    it.each([
      ['몬스터', '이야기 상대', [RAT]],
      ['이야기 상대', '몬스터', [FIRST]],
    ])('%s만 있으면 %s의 제목과 목록이 없다', (shown, hidden, creatures) => {
      renderCreatures(creatures)

      expect(headings()).toEqual(['출구', shown, '사람', '사물'])
      expect(screen.queryByRole('list', { name: hidden })).not.toBeInTheDocument()
    })

    it('이름이 같아도 누른 행의 instanceId를 넘긴다', async () => {
      const user = userEvent.setup()
      const { onAttack, onTalk } = renderCreatures()

      for (const button of talkButtons().reverse()) await user.click(button)

      expect(onTalk.mock.calls).toEqual([['1:m3'], ['1:m2']])
      expect(onAttack).not.toHaveBeenCalled()
    })

    it('연결이 준비되지 않았으면 대화를 누를 수 없다', async () => {
      const user = userEvent.setup()
      const { onTalk } = renderCreatures(undefined, true)

      expect(talkButtons()).toHaveLength(2)
      for (const button of talkButtons()) {
        expect(button).toBeDisabled()
        await user.click(button)
      }
      expect(onTalk).not.toHaveBeenCalled()
    })
  })

  describe('교전 중', () => {
    const RAT = { instanceId: '1:m0', name: '들쥐', level: 2, unkillable: false }
    const TWIN = { ...RAT, instanceId: '1:m1' }
    const PARTNER = { instanceId: '1:m2', name: '계석치무', level: 25, unkillable: true }

    function renderEngaged(
      opponentIds: string[] | undefined,
      overrides: Parameters<typeof makeRoom>[0] = {},
    ) {
      render(
        <RoomPanel
          room={makeRoom({ creatures: [RAT, TWIN, PARTNER], ...overrides })}
          selfCharacterId={null}
          onMove={vi.fn()}
          onAttack={vi.fn()}
          onTalk={vi.fn()}
          onGetItem={vi.fn()}
          mapButton={IDLE_MAP_BUTTON}
          opponentIds={opponentIds}
        />,
      )
    }

    const rowTexts = (label: string) =>
      within(screen.getByRole('list', { name: label }))
        .getAllByRole('listitem')
        .map((row) => row.textContent)

    it.each([
      ['첫째', RAT, ['들쥐 Lv.2 교전 중 공격', '들쥐 Lv.2 공격']],
      ['둘째', TWIN, ['들쥐 Lv.2 공격', '들쥐 Lv.2 교전 중 공격']],
    ])('이름이 같아도 id가 맞는 %s 행에만 적는다', (_name, { instanceId }, expected) => {
      renderEngaged([instanceId])

      expect(rowTexts('몬스터')).toEqual(expected)
    })

    it('상대가 여럿이면 모두 적는다', () => {
      renderEngaged([RAT.instanceId, TWIN.instanceId])

      expect(rowTexts('몬스터')).toEqual(['들쥐 Lv.2 교전 중 공격', '들쥐 Lv.2 교전 중 공격'])
    })

    it.each([
      ['상대를 주지 않으면', undefined],
      ['상대가 없으면', []],
      ['방에 없는 상대뿐이면', ['1:m9']],
      ['이야기 상대의 id만 있으면', [PARTNER.instanceId]],
    ])('%s 어느 행에도 없다', (_name, opponentIds) => {
      renderEngaged(opponentIds)

      expect(rowTexts('몬스터')).toEqual(['들쥐 Lv.2 공격', '들쥐 Lv.2 공격'])
      expect(rowTexts('이야기 상대')).toEqual(['계석치무 대화'])
    })

    it('가려진 방에는 상대가 있어도 몬스터 목록이 없다', () => {
      renderEngaged([RAT.instanceId], { obscured: 'dark' })

      expect(screen.queryByRole('list', { name: '몬스터' })).not.toBeInTheDocument()
      expect(screen.queryByText('교전 중')).not.toBeInTheDocument()
    })
  })

  describe('presence', () => {
    // world:presence 픽스처 — 대상은 makeRoom() 점유자(c1)와 다른 c2다.
    function presence(change: PresenceEvent['change'], name = '개발전사'): PresenceEvent {
      return {
        type: 'world:presence',
        roomId: 1,
        subject: { kind: 'player', characterId: 'c2', name },
        change,
      }
    }

    it('drops an exited occupant from people', () => {
      const start = makeRoom({
        occupants: [
          { characterId: 'c1', name: '타이' },
          { characterId: 'c2', name: '개발전사' },
        ],
      })
      const room = applyPresence(start, presence({ change: 'exited', announce: false }))
      render(
        <RoomPanel
          room={room}
          selfCharacterId="c1"
          onMove={vi.fn()}
          onAttack={vi.fn()}
          onTalk={vi.fn()}
          onGetItem={vi.fn()}
          mapButton={IDLE_MAP_BUTTON}
        />,
      )

      expect(screen.queryByText('개발전사')).not.toBeInTheDocument()
      expect(screen.queryByLabelText('사람')).not.toBeInTheDocument()
    })
  })

  describe('지도 버튼', () => {
    const mapButton = () => screen.getByRole('button', { name: '지도' })
    const panel = (room = makeRoom(), onOpenMap = vi.fn(), disabled = false) => (
      <RoomPanel
        room={room}
        selfCharacterId={null}
        onMove={vi.fn()}
        onAttack={vi.fn()}
        onTalk={vi.fn()}
        onGetItem={vi.fn()}
        mapButton={{ ...IDLE_MAP_BUTTON, onOpen: onOpenMap }}
        disabled={disabled}
      />
    )

    it.each([
      ['보통 방', makeRoom()],
      ['어두운 방', makeRoom({ obscured: 'dark' })],
      ['눈이 먼 방', makeRoom({ obscured: 'blind' })],
      ['출구가 없는 방', makeRoom({ exits: [] })],
    ])('%s에 있고, 누르면 누른 버튼을 넘긴다', async (_name, room) => {
      const onOpenMap = vi.fn()
      render(panel(room, onOpenMap))

      await userEvent.click(mapButton())

      expect(onOpenMap).toHaveBeenCalledTimes(1)
    })

    it('방이 바뀌거나 가려져도 같은 버튼이라 초점이 남는다', () => {
      const { rerender } = render(panel())
      const button = mapButton()
      button.focus()

      for (const room of [
        makeRoom({ obscured: 'dark' }),
        makeRoom({ roomId: 2, exits: [] }),
        makeRoom({ roomId: 3 }),
      ]) {
        rerender(panel(room))
        expect(mapButton()).toBe(button)
        expect(button).toHaveFocus()
      }
    })

    it('연결이 준비되지 않았으면 누를 수 없다', () => {
      render(panel(makeRoom(), vi.fn(), true))
      expect(mapButton()).toBeDisabled()
    })

    it('이어서 누르거나 Enter를 누르고 있어도 한 번만 연다', () => {
      const onOpenMap = vi.fn()
      render(panel(makeRoom(), onOpenMap))

      fireEvent.click(mapButton(), { detail: 1 })
      fireEvent.click(mapButton(), { detail: 2 })
      expect(onOpenMap).toHaveBeenCalledTimes(1)
      expect(fireEvent.keyDown(mapButton(), { key: 'Enter', repeat: true })).toBe(false)
    })
  })
})
