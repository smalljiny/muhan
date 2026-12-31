import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ServerEvent } from 'shared/protocol'
import { describe, expect, it } from 'vitest'

import { App } from './App'
import type { ChatSaidEvent } from './components/chatSaidParts'
import { driveToEntered, emit, makeFakeSocket } from './test/appHarness.testutil'
import { openExtraInputs } from './test/extraInputs.testutil'

// App 채널 표시 필터 연결 테스트(chat-channel-stream-filter 스펙 §3.5·§3.9) — 체크박스가 로그의 채팅 줄만
// 거르고 전투 줄·composer는 그대로인지, 끈 채널이 localStorage로 보존되는지 본다. 본인은 c1, 타인은 c2다.

const STORAGE_KEY = 'muhan:eventLog:hiddenChannels:v1'

function said(
  channel: ChatSaidEvent['channel'],
  text: string,
  speaker: 'c1' | 'c2' = 'c2',
): ChatSaidEvent {
  const speakerName = speaker === 'c1' ? '용사' : '나래'
  return { type: 'chat:said', channel, speakerCharacterId: speaker, speakerName, text }
}

// 잡담을 가운데에 둬, 다시 켰을 때 끝이 아니라 원래 자리로 돌아오는지 가릴 수 있게 한다.
const STREAM: readonly ServerEvent[] = [
  said('say', '방에서 하는 말'),
  said('broadcast', '첫 잡담'),
  { type: 'chat:notice', notice: { kind: 'departed', name: '다온' } },
  said('broadcast', '둘째 잡담'),
  { type: 'chat:told', speakerName: '나래', text: '귓속 이야기' },
  {
    type: 'world:presence',
    roomId: 1,
    subject: { kind: 'player', characterId: 'c2', name: '나래' },
    change: { change: 'moved-in', announce: true },
  },
]
// 줄의 글은 분류 이름으로 시작한다. 채팅 줄의 채널은 분류 이름으로만 가린다.
const STREAM_TEXTS = [
  '말 나래: 방에서 하는 말',
  '잡담 나래: 첫 잡담',
  '### 다온님이 나가셨습니다.',
  '잡담 나래: 둘째 잡담',
  '나래가 당신에게 "귓속 이야기"라고 이야기합니다.',
  '나래님이 도착하였습니다.',
]

const COMBAT: ServerEvent = {
  type: 'combat:attacked',
  targetInstanceId: 'm1',
  targetName: '생쥐',
  hit: true,
  damage: 5,
  critical: false,
  fumble: false,
  died: false,
  attacks: [],
  targetHealth: { cells: 8, tier: 'yellow' },
}
const COMBAT_TEXT = '공격 당신 → 생쥐 · 피해 5'

function renderEntered() {
  const socket = makeFakeSocket()
  const view = render(<App socketFactory={() => socket} />)
  driveToEntered(socket)
  openExtraInputs()
  return { socket, unmount: view.unmount }
}

function renderWithStream() {
  const rendered = renderEntered()
  for (const event of STREAM) emit(rendered.socket, event)
  emit(rendered.socket, COMBAT)
  return rendered
}

const gameLog = () => screen.getByRole('log', { name: '기록' })
const rowTexts = (list: HTMLElement) =>
  within(list)
    .queryAllByRole('listitem')
    .map((row) => row.textContent ?? '')
const isBroadcastRow = (text: string) => text.startsWith('잡담 ')
const channelGroup = () => screen.getByRole('group', { name: '채널 표시' })
const checkbox = (name: string) => within(channelGroup()).getByRole('checkbox', { name })

describe('App 채널 표시 필터', () => {
  it('기본은 모두 켜져 있어 채팅·공지·게임 줄이 모두 로그에 보인다', () => {
    renderWithStream()

    const boxes = within(channelGroup()).getAllByRole('checkbox')
    expect(boxes).toHaveLength(11)
    for (const box of boxes) expect(box).toBeChecked()
    for (const text of STREAM_TEXTS) expect(gameLog()).toHaveTextContent(text)
  })

  it('체크박스 묶음은 로그 뒤에 온다', () => {
    renderEntered()

    const group = channelGroup()
    const following = Node.DOCUMENT_POSITION_FOLLOWING
    expect(gameLog().compareDocumentPosition(group) & following).toBeTruthy()
  })

  it('잡담을 끄면 잡담 줄만 빠지고 나머지 줄과 전투 줄은 그대로다', async () => {
    const user = userEvent.setup()
    renderWithStream()
    const before = rowTexts(gameLog())
    expect(before.at(-1)).toContain(COMBAT_TEXT)

    await user.click(checkbox('잡담'))

    const withoutBroadcast = before.filter((text) => !isBroadcastRow(text))
    expect(withoutBroadcast).toHaveLength(before.length - 2)
    expect(rowTexts(gameLog())).toEqual(withoutBroadcast)
    expect(rowTexts(gameLog()).at(-1)).toContain(COMBAT_TEXT)
  })

  it('잡담을 꺼도 새로 온 타인 줄만 숨고 본인이 보낸 줄은 보인다(D5)', async () => {
    const user = userEvent.setup()
    const { socket } = renderWithStream()
    await user.click(checkbox('잡담'))

    emit(socket, said('broadcast', '남의 새 잡담'))
    emit(socket, said('broadcast', '내가 보낸 잡담', 'c1'))

    expect(gameLog()).not.toHaveTextContent('남의 새 잡담')
    expect(rowTexts(gameLog()).at(-1)).toBe('잡담 용사: 내가 보낸 잡담')
  })

  it('다시 켜면 숨긴 줄이 수신 순서의 원래 자리로 돌아온다', async () => {
    const user = userEvent.setup()
    const { socket } = renderWithStream()
    const before = rowTexts(gameLog())

    await user.click(checkbox('잡담'))
    emit(socket, said('broadcast', '꺼 둔 동안 온 잡담'))
    emit(socket, said('broadcast', '내가 보낸 잡담', 'c1'))
    await user.click(checkbox('잡담'))

    const after = rowTexts(gameLog())
    expect(after.slice(0, before.length)).toEqual(before)
    expect(after.slice(before.length)).toEqual([
      expect.stringContaining('꺼 둔 동안 온 잡담'),
      expect.stringContaining('내가 보낸 잡담'),
    ])
  })

  it('끈 채널을 localStorage에 기록하고 새 소켓으로 다시 렌더하면 복원한다', async () => {
    const user = userEvent.setup()
    const first = renderWithStream()
    await user.click(checkbox('잡담'))
    expect(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null')).toEqual({
      hidden: ['broadcast'],
    })

    first.unmount()
    renderWithStream()

    expect(checkbox('잡담')).not.toBeChecked()
    expect(checkbox('말')).toBeChecked()
    expect(rowTexts(gameLog()).filter(isBroadcastRow)).toEqual([])
    expect(gameLog()).toHaveTextContent('말 나래: 방에서 하는 말')
  })

  it('연결이 끊겨도 채널을 끄고 켤 수 있고 로그와 저장소에 반영된다', async () => {
    const user = userEvent.setup()
    const { socket } = renderWithStream()
    act(() => socket.onclose?.(new CloseEvent('close')))

    const bar = screen.getByRole('group', { name: '이어 쓸 말' })
    for (const button of within(bar).getAllByRole('button')) expect(button).toBeDisabled()
    for (const box of within(channelGroup()).getAllByRole('checkbox')) expect(box).toBeEnabled()
    const before = rowTexts(gameLog())

    await user.click(checkbox('잡담'))
    const withoutBroadcast = before.filter((text) => !isBroadcastRow(text))
    expect(withoutBroadcast).toHaveLength(before.length - 2)
    expect(rowTexts(gameLog())).toEqual(withoutBroadcast)
    expect(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null')).toEqual({
      hidden: ['broadcast'],
    })

    await user.click(checkbox('잡담'))
    expect(rowTexts(gameLog())).toEqual(before)
    expect(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null')).toEqual({ hidden: [] })
  })

  it('저장 값이 깨져 있으면 모두 켠 상태로 시작한다', () => {
    localStorage.setItem(STORAGE_KEY, '{')

    renderWithStream()

    for (const box of within(channelGroup()).getAllByRole('checkbox')) expect(box).toBeChecked()
    for (const text of STREAM_TEXTS) expect(gameLog()).toHaveTextContent(text)
  })

  it('공지를 끈 상태에서도 mail:composing으로 편지 쓰기 composer가 열린다', async () => {
    const user = userEvent.setup()
    const { socket } = renderWithStream()
    await user.click(checkbox('공지'))
    expect(gameLog()).not.toHaveTextContent('### 다온님이 나가셨습니다.')
    expect(screen.getByLabelText('명령')).toHaveAttribute('placeholder', '')

    emit(socket, { type: 'mail:composing', recipient: '철수' })

    expect(screen.getByRole('textbox', { name: '내용' })).toHaveValue('')
    expect(screen.getByText('철수에게 편지를 쓰는 중')).toBeInTheDocument()
  })
})
