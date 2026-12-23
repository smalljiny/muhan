import { act, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { PROTOCOL_VERSION } from 'shared'
import { describe, expect, it, vi, type Mock } from 'vitest'

import { App } from './App'
import {
  driveToEntered,
  driveToResumed,
  driveToSelecting,
  emit,
  makeFakeSocket,
} from './test/appHarness.testutil'
import { openExtraInputs } from './test/extraInputs.testutil'
import { makeEmptyRoom, makeRoom, roomEvent } from './test/roomFixtures.testutil'
import type { SocketLike } from './transport/wsClient'

// send.mock.calls에서 주어진 type의 프레임을 찾아 반환한다. 못 찾으면 즉시 실패시킨다.
function sentFrame(send: Mock<(data: string) => void>, type: string): string {
  const frame = send.mock.calls.map((call) => call[0]).find((f) => f.includes(`"type":"${type}"`))
  expect(frame).toBeDefined()
  return frame as string
}

// open→hello→prompt(createField)까지 몰아 phase='creating'(텍스트 입력)에 도달시킨다.
function driveToCreating(socket: SocketLike): void {
  act(() => socket.onopen?.(new Event('open')))
  emit(socket, { type: 'system:hello', protocolVersion: PROTOCOL_VERSION })
  emit(socket, {
    type: 'session:prompt',
    promptId: 'create:name',
    kind: 'createField',
  })
}

describe('App', () => {
  it('renders the logo heading', () => {
    render(<App socketFactory={() => makeFakeSocket()} />)
    expect(screen.getByRole('heading', { name: '무한대전' })).toBeInTheDocument()
  })

  it('renders the connecting placeholder before entering a session (phase=connecting)', () => {
    render(<App socketFactory={() => makeFakeSocket()} />)

    // 초기 phase='connecting'에서는 진입 대기 안내만 렌더되고 셸은 아직 없다.
    expect(screen.getByText('연결 중…')).toBeInTheDocument()
    expect(screen.queryByRole('log', { name: '기록' })).not.toBeInTheDocument()
  })

  it('connects the client on mount via the injected socket factory', () => {
    const factory = vi.fn(() => makeFakeSocket())
    render(<App socketFactory={factory} />)

    expect(factory).toHaveBeenCalledTimes(1)
  })

  it('reconnects the client when the reconnect button is clicked', async () => {
    const user = userEvent.setup()
    const factory = vi.fn(() => makeFakeSocket())
    render(<App socketFactory={factory} />)

    await user.click(screen.getByRole('button', { name: '재연결' }))

    // reconnect() = disconnect() + connect() → factory invoked a second time
    expect(factory).toHaveBeenCalledTimes(2)
  })

  it('keeps the connection status across phases and shows reconnect only before ready', () => {
    const socket = makeFakeSocket()
    render(<App socketFactory={() => socket} />)

    // phase='connecting' 초기 화면에도 연결 상태·재연결이 상단에 있다.
    expect(screen.getByLabelText('연결 상태')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '재연결' })).toBeInTheDocument()

    // 진입 완료 후에도 연결 상태는 남고, 재연결은 준비 상태가 아닐 때만 보인다.
    driveToEntered(socket)
    expect(screen.getByLabelText('연결 상태')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '재연결' })).not.toBeInTheDocument()
  })

  it('reflects the connection status on socket open', () => {
    const socket = makeFakeSocket()
    render(<App socketFactory={() => socket} />)

    // 소켓 open → status 스냅샷 변경이 구독을 통해 재렌더로 흐른다(phase는 아직 connecting).
    act(() => socket.onopen?.(new Event('open')))
    expect(screen.getByLabelText('연결 상태')).toHaveAttribute('data-status', 'connected')
  })

  it('renders the entered shell (GameLog + CommandInput) after driving to entered', () => {
    const socket = makeFakeSocket()
    render(<App socketFactory={() => socket} />)

    driveToEntered(socket)

    expect(screen.getByRole('log', { name: '기록' })).toBeInTheDocument()
    expect(screen.getByLabelText('명령')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '보내기' })).toBeInTheDocument()
  })

  it('reflects received events in the GameLog once entered', () => {
    const socket = makeFakeSocket()
    render(<App socketFactory={() => socket} />)

    driveToEntered(socket)
    emit(socket, { type: 'debug:echo:result', text: '퐁' })

    // 진입 시퀀스가 여러 이벤트를 쌓으므로 마지막 항목이 echo 결과인지 확인한다.
    const items = screen.getAllByRole('listitem')
    expect(items[items.length - 1]).toHaveTextContent('퐁')
  })

  it('sends a debug:echo frame when a command is submitted in the entered shell', async () => {
    const user = userEvent.setup()
    const send = vi.fn<(data: string) => void>()
    const socket: SocketLike = { ...makeFakeSocket(), send }
    render(<App socketFactory={() => socket} />)

    driveToEntered(socket)

    await user.type(screen.getByLabelText('명령'), '핑')
    await user.click(screen.getByRole('button', { name: '보내기' }))

    expect(sentFrame(send, 'debug:echo')).toContain('핑')
  })

  it('renders the resumed shell on session:resumed', () => {
    const socket = makeFakeSocket()
    render(<App socketFactory={() => socket} />)

    driveToResumed(socket)

    expect(screen.getByRole('log', { name: '기록' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '보내기' })).toBeInTheDocument()
    expect(screen.getByText('재접속됨')).toBeInTheDocument()
  })

  it('renders CharacterList and select prompt during phase=selecting', () => {
    const socket = makeFakeSocket()
    render(<App socketFactory={() => socket} />)

    driveToSelecting(socket)

    expect(screen.getByLabelText('캐릭터 목록')).toBeInTheDocument()
    expect(screen.getByText('용사')).toBeInTheDocument()
    // select prompt의 option 라벨 버튼이 렌더된다.
    expect(screen.getByRole('button', { name: '새 캐릭터 생성' })).toBeInTheDocument()
    // 진입 전이라 셸(CommandInput)은 렌더되지 않는다.
    expect(screen.queryByRole('button', { name: '보내기' })).not.toBeInTheDocument()
  })

  it('sends a session:selectCharacter frame when a character card is selected', async () => {
    const user = userEvent.setup()
    const send = vi.fn<(data: string) => void>()
    const socket: SocketLike = { ...makeFakeSocket(), send }
    render(<App socketFactory={() => socket} />)

    driveToSelecting(socket)
    await user.click(screen.getByRole('button', { name: '선택' }))

    expect(sentFrame(send, 'session:selectCharacter')).toContain('"characterId":"c1"')
  })

  it('renders a text SessionPrompt during phase=creating', () => {
    const socket = makeFakeSocket()
    render(<App socketFactory={() => socket} />)

    driveToCreating(socket)

    expect(screen.getByRole('button', { name: '확인' })).toBeInTheDocument()
    // 선택 화면이 아니므로 CharacterList는 렌더되지 않는다.
    expect(screen.queryByLabelText('캐릭터 목록')).not.toBeInTheDocument()
  })

  it('sends a session:reply frame when the creating prompt is submitted', async () => {
    const user = userEvent.setup()
    const send = vi.fn<(data: string) => void>()
    const socket: SocketLike = { ...makeFakeSocket(), send }
    render(<App socketFactory={() => socket} />)

    driveToCreating(socket)

    await user.type(screen.getByRole('textbox'), '아무개')
    await user.click(screen.getByRole('button', { name: '확인' }))

    const frame = sentFrame(send, 'session:reply')
    expect(frame).toContain('"promptId":"create:name"')
    expect(frame).toContain('아무개')
  })

  it('renders the SessionErrorBanner when the session carries a lastError', () => {
    const socket = makeFakeSocket()
    render(<App socketFactory={() => socket} />)

    driveToSelecting(socket)
    emit(socket, {
      type: 'error',
      code: 'session_state',
      message: '잘못된 상태입니다',
    })

    const alert = screen.getByRole('alert')
    expect(alert).toBeInTheDocument()
    expect(alert).toHaveTextContent('잘못된 상태입니다')
    // 배너가 분기 콘텐츠(캐릭터 목록)와 공존한다.
    expect(screen.getByLabelText('캐릭터 목록')).toBeInTheDocument()
  })

  // 배너 닫기 — 닫기 버튼이 App의 dismissError 연결을 거쳐 transient·sticky 오류를 모두 지운다.
  it('dismisses a transient error banner when the close button is clicked', async () => {
    const user = userEvent.setup()
    const socket = makeFakeSocket()
    render(<App socketFactory={() => socket} />)

    driveToEntered(socket)
    emit(socket, { type: 'error', code: 'rule_rejected', message: '길이 막혔습니다' })
    expect(screen.getByRole('alert')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: '닫기' }))

    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('dismisses a sticky unauthorized error banner when the close button is clicked', async () => {
    const user = userEvent.setup()
    const socket = makeFakeSocket()
    render(<App socketFactory={() => socket} />)

    driveToSelecting(socket)
    emit(socket, { type: 'error', code: 'unauthorized', message: '권한 없음' })
    expect(screen.getByRole('alert')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: '닫기' }))

    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('clears a transient error banner when a world:room frame arrives', () => {
    const socket = makeFakeSocket()
    render(<App socketFactory={() => socket} />)

    driveToEntered(socket)
    emit(socket, { type: 'error', code: 'rule_rejected', message: '길이 막혔습니다' })
    expect(screen.getByRole('alert')).toBeInTheDocument()

    // 성공 이벤트에 의한 자동 해제가 스냅샷을 거쳐 화면까지 도달하는지 확인한다.
    emit(socket, roomEvent(makeRoom()))

    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  // 방 패널 연결 — 소켓에서 온 world:room이 스냅샷을 거쳐 화면에 도달하는 전 구간을 통합으로 확인한다.
  // 방 내용 단정은 방 섹션 안으로 범위를 좁힌다(로그의 방 띠도 방 이름을 그린다).
  it('renders the room panel after a world:room frame arrives in the entered shell', () => {
    const socket = makeFakeSocket()
    render(<App socketFactory={() => socket} />)

    driveToEntered(socket)
    emit(socket, roomEvent(makeRoom()))

    const panel = within(screen.getByLabelText('방'))
    expect(panel.getByRole('button', { name: '북' })).toBeInTheDocument()
    expect(within(screen.getByRole('banner')).getByText('무한의 광장')).toBeInTheDocument()
    // 진입 시퀀스의 본인(c1)은 사람 목록에서 빠지고, 목록이 비므로 섹션 자체가 없다.
    // selfCharacterId 연결을 잡는 유일한 단정 — RoomPanel 자체 내용 검증은 RoomPanel.test.tsx가 담당한다.
    expect(panel.queryByLabelText('사람')).not.toBeInTheDocument()
  })

  it('draws a world:room frame as a room band in the log', () => {
    const socket = makeFakeSocket()
    render(<App socketFactory={() => socket} />)

    driveToEntered(socket)
    emit(socket, roomEvent(makeRoom()))

    const log = within(screen.getByRole('log', { name: '기록' }))
    expect(log.getByText('무한의 광장')).toBeInTheDocument()
  })

  it('places the room panel after the log', () => {
    const socket = makeFakeSocket()
    render(<App socketFactory={() => socket} />)

    driveToEntered(socket)
    emit(socket, roomEvent(makeRoom()))

    const log = screen.getByRole('log', { name: '기록' })
    const position = log.compareDocumentPosition(screen.getByLabelText('방'))
    expect(position & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('sends a world:move frame with the exit name when an exit button is clicked', async () => {
    const user = userEvent.setup()
    const send = vi.fn<(data: string) => void>()
    const socket: SocketLike = { ...makeFakeSocket(), send }
    render(<App socketFactory={() => socket} />)

    driveToEntered(socket)
    emit(socket, roomEvent(makeRoom()))
    // 첫 출구('북')가 아니라 두 번째('동')를 눌러 exits[0] 하드코딩 연결을 배제한다.
    await user.click(screen.getByRole('button', { name: '동' }))

    expect(sentFrame(send, 'world:move')).toContain('"direction":"동"')
  })

  it('replaces the room panel content when a later world:room frame arrives', () => {
    const socket = makeFakeSocket()
    render(<App socketFactory={() => socket} />)

    driveToEntered(socket)
    emit(socket, roomEvent(makeRoom()))
    emit(socket, roomEvent(makeEmptyRoom()))

    const panel = within(screen.getByLabelText('방'))
    expect(within(screen.getByRole('banner')).getByText('좁은 골목')).toBeInTheDocument()
    expect(within(screen.getByRole('banner')).queryByText('무한의 광장')).toBeNull()
    // 갱신은 델타가 아니라 교체다 — 이전 방의 출구·사물이 남지 않는다.
    expect(panel.getByRole('button', { name: '남' })).toBeInTheDocument()
    expect(panel.queryByRole('button', { name: '북' })).not.toBeInTheDocument()
    expect(panel.queryByLabelText('사물')).not.toBeInTheDocument()
  })

  it('renders the room panel on the resumed path as well', () => {
    const socket = makeFakeSocket()
    render(<App socketFactory={() => socket} />)

    driveToResumed(socket)
    emit(socket, roomEvent(makeRoom()))

    expect(screen.getByText('재접속됨')).toBeInTheDocument()
    const panel = within(screen.getByLabelText('방'))
    expect(panel.getByRole('button', { name: '북' })).toBeInTheDocument()
  })

  it('omits the room panel while no room has been received yet (room === null)', () => {
    const socket = makeFakeSocket()
    render(<App socketFactory={() => socket} />)

    // 서버는 해석되지 않은 방에서 world:room 발생을 생략한다(스펙 §3.4) — 그 구간에도 셸은 정상이어야 한다.
    driveToEntered(socket)

    expect(screen.queryByLabelText('방')).not.toBeInTheDocument()
    expect(screen.getByRole('log', { name: '기록' })).toBeInTheDocument()
    expect(screen.getByLabelText('명령')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '보내기' })).toBeInTheDocument()
  })

  // 방 패널 행 조작 — 공격·주워 버튼이 instanceId 프레임을 보내고, 결과·거부가 기존 로그·배너 경로로 보인다.
  describe('attack and pickup buttons', () => {
    const BATTLE_ROOM = makeRoom({
      roomId: 64,
      creatures: [
        { instanceId: '64:c0', name: '들쥐', level: 2 },
        { instanceId: '64:c1', name: '들쥐', level: 2 },
      ],
      items: [{ instanceId: '64:i0', name: '37냥' }],
    })

    function renderInBattleRoom() {
      const user = userEvent.setup()
      const send = vi.fn<(data: string) => void>()
      const socket: SocketLike = { ...makeFakeSocket(), send }
      render(<App socketFactory={() => socket} />)
      driveToEntered(socket)
      emit(socket, roomEvent(BATTLE_ROOM))
      return { user, send, socket }
    }

    function parsedFrame(send: Mock<(data: string) => void>, type: string): unknown {
      return JSON.parse(sentFrame(send, type))
    }

    it('sends combat:attack with the clicked creature row instanceId', async () => {
      const { user, send } = renderInBattleRoom()

      // 두 번째 같은 이름 몬스터를 눌러 creatures[0] 하드코딩 연결을 배제한다.
      const second = within(screen.getByLabelText('몬스터')).getAllByRole('listitem')[1]
      if (second === undefined) throw new Error('두 번째 몬스터 행이 없다')
      await user.click(within(second).getByRole('button', { name: '공격' }))

      expect(parsedFrame(send, 'combat:attack')).toEqual({
        type: 'combat:attack',
        instanceId: '64:c1',
      })
    })

    it('sends item:get with the clicked item row instanceId', async () => {
      const { user, send } = renderInBattleRoom()

      await user.click(screen.getByRole('button', { name: '주워' }))

      expect(parsedFrame(send, 'item:get')).toEqual({ type: 'item:get', instanceId: '64:i0' })
    })

    it('shows the pickup sentence in the log on item:gotGold', () => {
      const { socket } = renderInBattleRoom()

      emit(socket, { type: 'item:gotGold', name: '37냥', amount: 37, gold: 537 })

      const log = within(screen.getByRole('log', { name: '기록' }))
      expect(
        log.getByText('당신은 37냥을 줍습니다. 당신은 이제 537냥을 갖고 있습니다.'),
      ).toBeInTheDocument()
    })

    it('shows the error banner when the server rejects the command with rule_rejected', async () => {
      const { user, send, socket } = renderInBattleRoom()

      const firstAttack = screen.getAllByRole('button', { name: '공격' })[0]
      if (firstAttack === undefined) throw new Error('공격 버튼이 없다')
      await user.click(firstAttack)
      expect(parsedFrame(send, 'combat:attack')).toEqual({
        type: 'combat:attack',
        instanceId: '64:c0',
      })
      emit(socket, { type: 'error', code: 'rule_rejected', message: '그런 것은 없습니다.' })

      expect(screen.getByRole('alert')).toHaveTextContent('그런 것은 없습니다.')
    })

    it('disables attack and pickup buttons when the status is not ready', () => {
      const { socket } = renderInBattleRoom()
      const buttons = () => [
        ...screen.getAllByRole('button', { name: '공격' }),
        screen.getByRole('button', { name: '주워' }),
      ]
      for (const button of buttons()) expect(button).toBeEnabled()

      act(() => socket.onclose?.(new CloseEvent('close')))

      for (const button of buttons()) expect(button).toBeDisabled()
    })
  })

  describe('train and inventory buttons', () => {
    function renderInRoom() {
      const user = userEvent.setup()
      const send = vi.fn<(data: string) => void>()
      const socket: SocketLike = { ...makeFakeSocket(), send }
      render(<App socketFactory={() => socket} />)
      driveToEntered(socket)
      emit(socket, roomEvent(makeRoom()))
      return { user, send, socket }
    }

    function parsedFrame(send: Mock<(data: string) => void>, type: string): unknown {
      return JSON.parse(sentFrame(send, type))
    }

    const TRAINED = {
      type: 'progress:trained',
      level: 6,
      levelsGained: 1,
      experience: 1200,
      gold: 300,
      hpCurrent: 40,
      mpCurrent: 12,
      stats: [10, 11, 12, 13, 14],
      prestige: 'none',
    }

    it('sends progress:train when 수련 is clicked and logs progress:trained', async () => {
      const { user, send, socket } = renderInRoom()

      await user.click(screen.getByRole('button', { name: '수련' }))
      expect(parsedFrame(send, 'progress:train')).toEqual({ type: 'progress:train' })

      emit(socket, TRAINED)

      // progress:trained는 describeEvent가 `[수련] 레벨 <level> (+<levelsGained>)` 한 줄로 요약한다(승급 시 ` · 무적|초인`).
      const log = within(screen.getByRole('log', { name: '기록' }))
      expect(log.getByText('[수련] 레벨 6 (+1)')).toBeInTheDocument()
    })

    it('shows the error banner when the server rejects 수련 with rule_rejected', async () => {
      const { user, send, socket } = renderInRoom()

      await user.click(screen.getByRole('button', { name: '수련' }))
      expect(parsedFrame(send, 'progress:train')).toEqual({ type: 'progress:train' })
      emit(socket, { type: 'error', code: 'rule_rejected', message: '경험이 부족합니다.' })

      expect(screen.getByRole('alert')).toHaveTextContent('경험이 부족합니다.')
    })

    it('sends inventory:list when 소지품 is clicked and logs the list summary', async () => {
      const { user, send, socket } = renderInRoom()

      await user.click(screen.getByRole('button', { name: '소지품' }))
      expect(parsedFrame(send, 'inventory:list')).toEqual({ type: 'inventory:list' })

      emit(socket, {
        type: 'inventory:snapshot',
        reason: 'list',
        items: [
          { id: 'o1', name: '단검', equipped: false, slot: null },
          { id: 'o2', name: '약초', equipped: false, slot: null },
          { id: 'o3', name: '약초', equipped: false, slot: null },
          { id: 'o4', name: '가죽갑옷', equipped: true, slot: 3 },
        ],
      })

      const log = within(screen.getByRole('log', { name: '기록' }))
      expect(log.getByText('소지품: 단검, 약초 2개.')).toBeInTheDocument()
    })

    it('sends combat:flee when 도망 is clicked', async () => {
      const { user, send } = renderInRoom()

      await user.click(screen.getByRole('button', { name: '도망' }))

      expect(parsedFrame(send, 'combat:flee')).toEqual({ type: 'combat:flee' })
    })

    it('disables 도망 when the status is not ready', () => {
      const { socket } = renderInRoom()
      expect(screen.getByRole('button', { name: '도망' })).toBeEnabled()

      act(() => socket.onclose?.(new CloseEvent('close')))

      expect(screen.getByRole('button', { name: '도망' })).toBeDisabled()
    })

    it('sends world:hide when 숨어 is clicked', async () => {
      const { user, send } = renderInRoom()

      await user.click(screen.getByRole('button', { name: '숨어' }))

      expect(parsedFrame(send, 'world:hide')).toEqual({ type: 'world:hide' })
    })

    it('disables 숨어 when the status is not ready', () => {
      const { socket } = renderInRoom()
      expect(screen.getByRole('button', { name: '숨어' })).toBeEnabled()

      act(() => socket.onclose?.(new CloseEvent('close')))

      expect(screen.getByRole('button', { name: '숨어' })).toBeDisabled()
    })

    it('sends combat:upDmg when 잠력격발 is clicked', async () => {
      const { user, send } = renderInRoom()

      await user.click(screen.getByRole('button', { name: '잠력격발' }))

      expect(parsedFrame(send, 'combat:upDmg')).toEqual({ type: 'combat:upDmg' })
    })

    it('disables 잠력격발 when the status is not ready', () => {
      const { socket } = renderInRoom()
      expect(screen.getByRole('button', { name: '잠력격발' })).toBeEnabled()

      act(() => socket.onclose?.(new CloseEvent('close')))

      expect(screen.getByRole('button', { name: '잠력격발' })).toBeDisabled()
    })

    it('disables 수련 and 소지품 when the status is not ready', () => {
      const { socket } = renderInRoom()
      const buttons = () => [
        screen.getByRole('button', { name: '수련' }),
        screen.getByRole('button', { name: '소지품' }),
      ]
      for (const button of buttons()) expect(button).toBeEnabled()

      act(() => socket.onclose?.(new CloseEvent('close')))

      for (const button of buttons()) expect(button).toBeDisabled()
    })

    it('renders the suggestion bar between the log and the room panel', () => {
      renderInRoom()

      const room = screen.getByLabelText('방')
      const bar = screen.getByRole('group', { name: '이어 쓸 말' })
      const log = screen.getByRole('log', { name: '기록' })
      expect(log.compareDocumentPosition(bar) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
      expect(bar.compareDocumentPosition(room) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    })
  })

  describe('say input', () => {
    // readyState를 테스트가 바꿀 수 있도록 getter로 노출한다(SocketLike.readyState는 readonly).
    function renderInRoom() {
      const user = userEvent.setup()
      const send = vi.fn<(data: string) => void>()
      const state = { readyState: 1 }
      const socket: SocketLike = {
        ...makeFakeSocket(),
        send,
        get readyState() {
          return state.readyState
        },
      }
      render(<App socketFactory={() => socket} />)
      driveToEntered(socket)
      emit(socket, roomEvent(makeRoom()))
      openExtraInputs()
      return { user, send, socket, state }
    }

    it('sends chat:message on the say channel and logs chat:said as "말 이름: 내용"', async () => {
      const { user, send, socket } = renderInRoom()

      await user.type(screen.getByRole('textbox', { name: '말 입력' }), '안녕')
      await user.click(screen.getByRole('button', { name: '말' }))

      expect(JSON.parse(sentFrame(send, 'chat:message'))).toEqual({
        type: 'chat:message',
        channel: 'say',
        text: '안녕',
      })
      expect(screen.getByRole('textbox', { name: '말 입력' })).toHaveValue('')

      emit(socket, {
        type: 'chat:said',
        channel: 'say',
        speakerCharacterId: 'c2',
        speakerName: '가람',
        text: '반가워',
      })

      const log = within(screen.getByRole('log', { name: '기록' }))
      const row = log.getByTestId('chat-speaker').closest('li')
      expect(row).toHaveTextContent(/^말 가람: 반가워$/)
      expect(log.getByTestId('chat-speaker')).toHaveTextContent(/^가람$/)
    })

    it('keeps the draft and shows 보내지 못했습니다. when the socket is closing', async () => {
      const { user, send, state } = renderInRoom()
      // CLOSING(2) — onclose 전이라 status는 ready로 남아 입력·제출이 열려 있다. WsClient.send만 송신을 막는다.
      state.readyState = 2
      const sayButton = screen.getByRole('button', { name: '말' })
      expect(sayButton).toBeEnabled()

      await user.type(screen.getByRole('textbox', { name: '말 입력' }), '안녕')
      await user.click(sayButton)

      const frames = send.mock.calls.map((call) => call[0])
      expect(frames.some((f) => f.includes('"type":"chat:message"'))).toBe(false)
      expect(screen.getByText('보내지 못했습니다.')).toBeInTheDocument()
      expect(screen.getByRole('textbox', { name: '말 입력' })).toHaveValue('안녕')
    })

    it('disables 말 when the status is not ready', () => {
      const { socket } = renderInRoom()
      expect(screen.getByRole('button', { name: '말' })).toBeEnabled()

      act(() => socket.onclose?.(new CloseEvent('close')))

      expect(screen.getByRole('button', { name: '말' })).toBeDisabled()
    })

    it('renders the say input after the log and the suggestion bar', () => {
      renderInRoom()

      const bar = screen.getByRole('group', { name: '이어 쓸 말' })
      const say = screen.getByRole('textbox', { name: '말 입력' })
      const log = screen.getByRole('log', { name: '기록' })
      expect(log.compareDocumentPosition(bar) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
      expect(bar.compareDocumentPosition(say) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    })
  })

  describe('cast form', () => {
    const CAST_ROOM = makeRoom({
      roomId: 64,
      occupants: [
        { characterId: 'c1', name: '타이' },
        { characterId: 'c2', name: '가람' },
      ],
      creatures: [
        { instanceId: '64:c0', name: '들쥐', level: 2 },
        { instanceId: '64:c1', name: '들쥐', level: 2 },
      ],
    })

    function renderInCastRoom() {
      const user = userEvent.setup()
      const send = vi.fn<(data: string) => void>()
      const socket: SocketLike = { ...makeFakeSocket(), send }
      render(<App socketFactory={() => socket} />)
      driveToEntered(socket)
      emit(socket, roomEvent(CAST_ROOM))
      openExtraInputs()
      return { user, send, socket }
    }

    function castFrame(send: Mock<(data: string) => void>): unknown {
      return JSON.parse(sentFrame(send, 'progress:cast'))
    }

    const spellInput = () => screen.getByRole('textbox', { name: '주문명' })
    const targetSelect = () => screen.getByRole('combobox', { name: '대상' })
    const castButton = () => screen.getByRole('button', { name: '주문' })

    it('sends progress:cast with only the spell for the default self target and logs magic:cast', async () => {
      const { user, send, socket } = renderInCastRoom()

      await user.type(spellInput(), '화염')
      await user.click(castButton())

      expect(castFrame(send)).toEqual({ type: 'progress:cast', spell: '화염' })

      emit(socket, {
        type: 'magic:cast',
        outcome: 'self',
        spellName: '화염',
        damage: 7,
        clampedToOne: false,
      })

      const log = within(screen.getByRole('log', { name: '기록' }))
      expect(
        log.getByText('당신은 화염 주문을 자신에게 겁니다. 주술이 7만큼의 피해를 주었습니다.'),
      ).toBeInTheDocument()
    })

    it('sends progress:cast with the instanceId of the chosen duplicate-name creature and logs the hit', async () => {
      const { user, send, socket } = renderInCastRoom()

      await user.type(spellInput(), '화염')
      await user.selectOptions(targetSelect(), '들쥐 (2) Lv.2')
      await user.click(castButton())

      expect(castFrame(send)).toEqual({ type: 'progress:cast', spell: '화염', instanceId: '64:c1' })

      emit(socket, {
        type: 'magic:cast',
        outcome: 'hit',
        spellName: '화염',
        targetName: '들쥐',
        damage: 12,
        killed: false,
      })

      const log = within(screen.getByRole('log', { name: '기록' }))
      expect(
        log.getByText('당신은 화염 주문을 들쥐에게 걸었습니다. 주문이 12만큼의 피해를 주었습니다.'),
      ).toBeInTheDocument()
    })

    it('sends progress:cast with the characterId of another person and omits self from the targets', async () => {
      const { user, send } = renderInCastRoom()
      const labels = within(targetSelect())
        .getAllByRole('option')
        .map((option) => option.textContent)
      expect(labels).not.toContain('타이')

      await user.type(spellInput(), '치료')
      await user.selectOptions(targetSelect(), '가람')
      await user.click(castButton())

      expect(castFrame(send)).toEqual({ type: 'progress:cast', spell: '치료', characterId: 'c2' })
    })

    it('shows the error banner when the server rejects the cast with rule_rejected', async () => {
      const { user, send, socket } = renderInCastRoom()

      await user.type(spellInput(), '화염')
      await user.click(castButton())
      expect(castFrame(send)).toEqual({ type: 'progress:cast', spell: '화염' })
      emit(socket, { type: 'error', code: 'rule_rejected', message: '그런 주문은 모릅니다.' })

      expect(screen.getByRole('alert')).toHaveTextContent('그런 주문은 모릅니다.')
    })

    it('disables 주문 when the status is not ready', () => {
      const { socket } = renderInCastRoom()
      expect(castButton()).toBeEnabled()

      act(() => socket.onclose?.(new CloseEvent('close')))

      expect(castButton()).toBeDisabled()
    })

    it('renders GameLog, SuggestionBar, CommandInput, CastForm, SayInput, RoomPanel in DOM order', () => {
      renderInCastRoom()

      const ordered = [
        screen.getByRole('log', { name: '기록' }),
        screen.getByRole('group', { name: '이어 쓸 말' }),
        screen.getByRole('button', { name: '보내기' }),
        spellInput(),
        screen.getByRole('textbox', { name: '말 입력' }),
        screen.getByLabelText('방'),
      ]
      for (const [index, element] of ordered.entries()) {
        const next = ordered[index + 1]
        if (next === undefined) break
        expect(
          element.compareDocumentPosition(next) & Node.DOCUMENT_POSITION_FOLLOWING,
        ).toBeTruthy()
      }
    })
  })

  // 미연결 차단 — status !== 'ready'이면 출구·보내기가 비활성이고, ready 재도달 시 다시 열린다(스펙 §3.5).
  describe('controls disabled while status is not ready', () => {
    function expectControlsDisabled(disabled: boolean): void {
      const controls = [
        screen.getByRole('button', { name: '북' }),
        screen.getByRole('button', { name: '동' }),
        screen.getByRole('button', { name: '보내기' }),
      ]
      for (const control of controls) {
        if (disabled) expect(control).toBeDisabled()
        else expect(control).toBeEnabled()
      }
    }

    it('disables exits and the submit button when the socket closes in the entered shell', () => {
      const socket = makeFakeSocket()
      render(<App socketFactory={() => socket} />)

      driveToEntered(socket)
      emit(socket, roomEvent(makeRoom()))
      expectControlsDisabled(false)

      act(() => socket.onclose?.(new CloseEvent('close')))

      // phase는 entered 그대로라 셸·방 패널이 남는다. WsClient가 소켓 참조를 이미 비우므로
      // 이 구간의 송신 부재 단정은 UI 차단을 검증하지 못한다 — disabled만 단정한다.
      expect(screen.getByLabelText('방')).toBeInTheDocument()
      expectControlsDisabled(true)
    })

    it('blocks sends on a reconnected socket before hello and re-enables after resume', async () => {
      const user = userEvent.setup()
      const first = makeFakeSocket()
      const second = makeFakeSocket()
      const factory = vi
        .fn<() => SocketLike>()
        .mockReturnValueOnce(first)
        .mockReturnValueOnce(second)
      render(<App socketFactory={factory} />)

      driveToEntered(first)
      emit(first, roomEvent(makeRoom()))
      expectControlsDisabled(false)

      act(() => first.onclose?.(new CloseEvent('close')))
      await user.click(screen.getByRole('button', { name: '재연결' }))
      expect(factory).toHaveBeenCalledTimes(2)
      // (a) 새 소켓 open 직후·hello 전 — status는 connected, phase는 entered 그대로라 셸이 렌더된다.
      act(() => second.onopen?.(new Event('open')))
      expect(screen.getByLabelText('연결 상태')).toHaveAttribute('data-status', 'connected')
      expect(screen.getByLabelText('방')).toBeInTheDocument()
      expectControlsDisabled(true)

      // 열린 소켓이 있으므로 UI 차단만이 송신을 막는다.
      await user.click(screen.getByRole('button', { name: '북' }))
      const input = screen.getByLabelText('명령')
      await user.type(input, '봐')
      const form = input.closest('form')
      expect(form).not.toBeNull()
      fireEvent.submit(form as HTMLFormElement)

      const sentFrames = vi.mocked(second.send).mock.calls.map((call) => call[0])
      expect(sentFrames.some((f) => f.includes('"type":"world:move"'))).toBe(false)
      expect(sentFrames.some((f) => f.includes('"type":"debug:echo"'))).toBe(false)
      // 봐는 info:query{look}으로 풀리므로 echo 미송신만으로는 차단을 검증하지 못한다.
      expect(sentFrames.some((f) => f.includes('"type":"info:query"'))).toBe(false)

      // (b) system:hello 수신 — phase가 negotiating으로 바뀌어 방 패널·명령 폼이 언마운트된다.
      emit(second, { type: 'system:hello', protocolVersion: PROTOCOL_VERSION })
      expect(screen.queryByRole('button', { name: '북' })).not.toBeInTheDocument()
      expect(screen.queryByRole('button', { name: '동' })).not.toBeInTheDocument()
      expect(screen.queryByRole('button', { name: '보내기' })).not.toBeInTheDocument()

      // (c) session:resumed → world:room — ready 재도달로 출구·보내기가 다시 활성이다.
      emit(second, { type: 'session:resumed', characterId: 'c1' })
      emit(second, roomEvent(makeRoom()))
      expectControlsDisabled(false)

      // 재활성화된 출구가 새 소켓으로 world:move를 실제로 보낸다.
      await user.click(screen.getByRole('button', { name: '북' }))
      sentFrame(vi.mocked(second.send), 'world:move')
    })
  })
})
