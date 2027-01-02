import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import { App } from './App'
import {
  driveToEntered,
  driveToResumed,
  emit,
  makeFakeSocket,
  sentFramesOfType,
} from './test/appHarness.testutil'
import { openExtraInputs } from './test/extraInputs.testutil'
import {
  inventoryAddedEvent,
  inventorySnapshotEvent,
  makeItemView,
} from './test/inventoryFixtures.testutil'
import { makeRoom, roomEvent } from './test/roomFixtures.testutil'
import { invincibleStats, makeStats, statsEvent } from './test/statsFixtures.testutil'

// App의 진입 분기 패널 배치 테스트 — App.test.tsx가 800줄 상한을 넘어 새 파일에 둔다.
// 소켓 구동 헬퍼와 스탯·방 픽스처는 testutil을 공유한다.

const rowTypes = () =>
  within(screen.getByRole('log', { name: '기록' }))
    .getAllByRole('listitem')
    .map((row) => row.getAttribute('data-event-type'))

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

  it('character:stats가 다시 오면 이름과 칭호가 바뀐다', () => {
    const socket = renderEntered()
    const panel = within(screen.getByRole('region', { name: '스탯' }))

    emit(socket, statsEvent(makeStats()))
    expect(panel.getByRole('heading', { name: '나래' })).toBeInTheDocument()
    expect(panel.getByText('검사 · 백정')).toBeInTheDocument()

    emit(socket, statsEvent(makeStats({ name: '가람', title: '떠돌이' })))
    expect(panel.getByRole('heading', { name: '가람' })).toBeInTheDocument()
    expect(panel.getByText('검사 · 떠돌이')).toBeInTheDocument()
    expect(panel.queryByText('나래')).not.toBeInTheDocument()
  })

  it('다른 캐릭터로 들어오면 새 스탯이 오기 전에 앞 이름이 없고 대기 문구를 보인다', () => {
    const socket = renderEntered()
    const panel = within(screen.getByRole('region', { name: '스탯' }))
    emit(socket, statsEvent(makeStats()))
    expect(panel.getByRole('heading', { name: '나래' })).toBeInTheDocument()

    emit(socket, { type: 'session:entered', characterId: 'c2' })

    expect(screen.queryByText('나래')).not.toBeInTheDocument()
    expect(panel.getByText('스탯 정보를 기다리는 중…')).toBeInTheDocument()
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

describe('App 로그의 스탯 줄 생략', () => {
  it('character:stats를 받아 스탯 패널은 바뀌지만 로그에는 행을 그리지 않는다', () => {
    const socket = renderEntered()

    emit(socket, roomEvent(makeRoom()))
    emit(socket, statsEvent(makeStats({ hpCurrent: 20, hpMax: 30 })))

    // 유효한 v18 프레임이 수신 검증을 통과해 반영됐음을 먼저 확인한다 — 거부된 프레임으로 행 부재가
    // 통과하는 경우를 막는다.
    const panel = screen.getByRole('region', { name: '스탯' })
    expect(within(panel).getByText('20/30')).toBeInTheDocument()

    const log = within(screen.getByRole('log', { name: '기록' }))
    // 양성 대조: 같은 로그에 앞서 받은 world:room 행은 그려진다.
    expect(log.getByText('무한의 광장')).toBeInTheDocument()
    expect(rowTypes()).toEqual(['world:room'])
  })
})

describe('App 로그 하나', () => {
  const ATTACKED = {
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
  const MAGIC_CAST = {
    type: 'magic:cast',
    outcome: 'self',
    spellName: '화염',
    damage: 7,
    clampedToOne: false,
  }
  const GOT_GOLD = { type: 'item:gotGold', name: '37냥', amount: 37, gold: 537 }
  const CHAT_SAID = {
    type: 'chat:said',
    channel: 'say',
    speakerCharacterId: 'c2',
    speakerName: '가람',
    text: '반가워',
  }

  const ATTACKED_TEXT = '당신 → 생쥐 · 피해 5'
  const MAGIC_CAST_TEXT = '당신은 화염 주문을 자신에게 겁니다. 주술이 7만큼의 피해를 주었습니다.'
  const GOT_GOLD_TEXT = '당신은 37냥을 줍습니다. 당신은 이제 537냥을 갖고 있습니다.'
  const CHAT_SAID_TEXT = /^말 가람: 반가워$/

  it('전투와 그 밖의 이벤트를 한 로그에 받은 순서로 한 번씩 그리고 탭으로 가른다', async () => {
    const user = userEvent.setup()
    const socket = renderEntered()

    for (const event of [ATTACKED, GOT_GOLD, MAGIC_CAST, CHAT_SAID]) emit(socket, event)

    const log = within(screen.getByRole('log', { name: '기록' }))
    expect(rowTypes()).toEqual(['combat:attacked', 'item:gotGold', 'magic:cast', 'chat:said'])
    expect(log.getByText(ATTACKED_TEXT)).toBeInTheDocument()
    expect(log.getByText(GOT_GOLD_TEXT)).toBeInTheDocument()
    expect(log.getByText(MAGIC_CAST_TEXT)).toBeInTheDocument()
    expect(log.getByTestId('chat-speaker')).toHaveTextContent(/^가람$/)
    expect(log.getByTestId('chat-speaker').closest('li')).toHaveTextContent(CHAT_SAID_TEXT)

    await user.click(screen.getByRole('button', { name: '전투' }))
    expect(rowTypes()).toEqual(['combat:attacked', 'magic:cast'])

    await user.click(screen.getByRole('button', { name: '대화' }))
    expect(rowTypes()).toEqual(['chat:said'])
  })

  it('진입 캐릭터 id를 selfCharacterId로 넘겨 본인 표적 선공을 "당신"으로 그린다', () => {
    const socket = renderEntered()

    // 진입 캐릭터(c1)가 표적인 선공 — App이 selfCharacterId를 빠뜨리면 표적 이름으로 그려진다.
    emit(socket, {
      type: 'combat:aggro',
      creature: { instanceId: 'm9', name: '들쥐' },
      target: { characterId: 'c1', name: '용사' },
    })

    const log = within(screen.getByRole('log', { name: '기록' }))
    expect(log.getByText('들쥐가 당신을 공격합니다.')).toBeInTheDocument()
  })

  it('스탯 → 로그 → 행동 → 보내기 → 채널 표시 → 방 순서로 놓는다', () => {
    const socket = renderEntered()

    emit(socket, roomEvent(makeRoom()))
    openExtraInputs()

    const ordered = [
      screen.getByRole('region', { name: '스탯' }),
      screen.getByRole('log', { name: '기록' }),
      screen.getByRole('group', { name: '이어 쓸 말' }),
      screen.getByRole('button', { name: '보내기' }),
      screen.getByRole('group', { name: '채널 표시' }),
      screen.getByRole('region', { name: '방' }),
    ]
    for (const [index, element] of ordered.entries()) {
      const next = ordered[index + 1]
      if (next === undefined) break
      expect(element.compareDocumentPosition(next) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    }
  })
})

describe('App 인벤 패널 배치', () => {
  const DAGGER = makeItemView({ id: 'item-a', name: '단검' })
  const HERB = makeItemView({ id: 'item-c', name: '약초' })
  const SWORD = makeItemView({ id: 'item-w', name: '장검', equipped: true, slot: 19 })

  // 같은 이름 '소지품'인 추천 버튼·구역 제목과 구분되게 region 역할로 한정한다.
  function inventoryRegion() {
    return screen.getByRole('region', { name: '소지품' })
  }

  it('entered 직후 방이 없어도 소지품 영역에 대기 문구를 보인다', () => {
    renderEntered()

    expect(screen.queryByRole('region', { name: '방' })).not.toBeInTheDocument()
    expect(within(inventoryRegion()).getByText('소지품 정보를 기다리는 중…')).toBeInTheDocument()
  })

  it('entry 스냅샷 뒤 항목을 보이고 inventory:added의 index 위치에 반영한다', () => {
    const socket = renderEntered()

    emit(socket, inventorySnapshotEvent('entry', [DAGGER, HERB, SWORD]))

    const panel = within(inventoryRegion())
    expect(panel.getByText('무기 장검')).toBeInTheDocument()
    // 소지품 행은 이름 뒤에 `버려` 버튼을 함께 싣는다(#224 D11).
    const carried = panel.getByRole('list', { name: '소지품' })
    expect(
      within(carried)
        .getAllByRole('listitem')
        .map((li) => li.textContent),
    ).toEqual(['단검 버려', '약초 버려'])

    emit(socket, inventoryAddedEvent(makeItemView({ id: 'item-b', name: '횃불' }), 1))

    expect(
      within(carried)
        .getAllByRole('listitem')
        .map((li) => li.textContent),
    ).toEqual(['단검 버려', '횃불 버려', '약초 버려'])
  })

  it('방을 받으면 소지품 → 수련 → 방 순서로 놓는다', () => {
    const socket = renderEntered()

    emit(socket, statsEvent(invincibleStats()))
    emit(socket, roomEvent(makeRoom({ trainingClass: 1 })))

    const ordered = [
      inventoryRegion(),
      screen.getByRole('button', { name: '수련' }),
      screen.getByRole('region', { name: '방' }),
    ]
    for (const [index, element] of ordered.entries()) {
      const next = ordered[index + 1]
      if (next === undefined) break
      expect(element.compareDocumentPosition(next) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    }
  })

  it('resumed 경로에서도 소지품 패널을 렌더한다', () => {
    const socket = makeFakeSocket()
    render(<App socketFactory={() => socket} />)
    driveToResumed(socket)

    expect(screen.getByText('재접속됨')).toBeInTheDocument()
    emit(socket, inventorySnapshotEvent('entry', [DAGGER]))
    expect(within(inventoryRegion()).getByText('단검')).toBeInTheDocument()
  })

  it('entry 스냅샷은 패널에만 반영되고 로그에는 행을 그리지 않는다', () => {
    const socket = renderEntered()

    emit(socket, roomEvent(makeRoom()))
    emit(socket, inventorySnapshotEvent('entry', [DAGGER]))

    // 프레임이 수신 검증을 통과해 반영됐음을 먼저 확인한다 — 거부된 프레임으로 행 부재가 통과하는 경우를 막는다.
    expect(within(inventoryRegion()).getByText('단검')).toBeInTheDocument()

    const log = within(screen.getByRole('log', { name: '기록' }))
    // 양성 대조: 같은 로그에 앞서 받은 world:room 행은 그려진다.
    expect(log.getByText('무한의 광장')).toBeInTheDocument()
    expect(rowTypes()).toEqual(['world:room'])
    expect(log.queryByText(/^소지품:/)).not.toBeInTheDocument()
  })
})

describe('App 방 패널의 이야기 상대', () => {
  const PLAZA = makeRoom({
    creatures: [
      { instanceId: '1:m0', name: '계석치무', level: 125, unkillable: false },
      { instanceId: '1:m1', name: '계석치무', level: 25, unkillable: true },
      { instanceId: '1:m2', name: '계석치무', level: 25, unkillable: true },
    ],
  })

  function talkButtonAt(index: number): HTMLElement {
    const list = within(screen.getByRole('list', { name: '이야기 상대' }))
    const button = list.getAllByRole('button', { name: '대화' })[index]
    if (button === undefined) throw new Error(`${String(index)}번째 대화 버튼이 없다`)
    return button
  }

  it('둘째 행의 대화는 그 대상에게 보내고, 로그에는 몬스터까지 센 번호를 적는다', async () => {
    const user = userEvent.setup()
    const socket = renderEntered()
    emit(socket, roomEvent(PLAZA))

    await user.click(talkButtonAt(1))

    expect(sentFramesOfType(vi.mocked(socket.send), 'talk:ask')).toEqual([
      { type: 'talk:ask', instanceId: '1:m2' },
    ])
    expect(
      within(screen.getByRole('log', { name: '기록' })).getByText('계석치무 3 대화'),
    ).toBeInTheDocument()
  })

  it('연결이 끊기면 대화를 누를 수 없다', () => {
    const socket = renderEntered()
    emit(socket, roomEvent(PLAZA))
    expect(talkButtonAt(0)).toBeEnabled()

    act(() => socket.onclose?.(new CloseEvent('close')))

    expect(talkButtonAt(0)).toBeDisabled()
  })
})
