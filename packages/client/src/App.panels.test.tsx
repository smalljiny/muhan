import { render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { App } from './App'
import { driveToEntered, driveToResumed, emit, makeFakeSocket } from './test/appHarness.testutil'
import {
  inventoryAddedEvent,
  inventorySnapshotEvent,
  makeItemView,
} from './test/inventoryFixtures.testutil'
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

describe('App 이벤트 로그의 스탯 줄 생략', () => {
  it('character:stats를 받아 스탯 패널은 바뀌지만 이벤트 로그에는 행을 그리지 않는다', () => {
    const socket = renderEntered()

    emit(socket, roomEvent(makeRoom()))
    emit(socket, statsEvent(makeStats({ hpCurrent: 20, hpMax: 30 })))

    // 유효한 v18 프레임이 수신 검증을 통과해 반영됐음을 먼저 확인한다 — 거부된 프레임으로 행 부재가
    // 통과하는 경우를 막는다.
    const panel = screen.getByRole('region', { name: '스탯' })
    expect(within(panel).getByText('20/30')).toBeInTheDocument()

    const log = within(screen.getByRole('list', { name: '이벤트 로그' }))
    // 양성 대조: 같은 로그에 앞서 받은 world:room 행은 그려진다.
    expect(log.getByText('world:room')).toBeInTheDocument()
    expect(log.queryByText('character:stats')).not.toBeInTheDocument()
  })
})

describe('App 전투 로그 분리', () => {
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

  const ATTACKED_TEXT = '[전투] 당신 → 생쥐 · 피해 5'
  const MAGIC_CAST_TEXT = '당신은 화염 주문을 자신에게 겁니다. 주술이 7만큼의 피해를 주었습니다.'
  const GOT_GOLD_TEXT = '당신은 37냥을(를) 줍습니다. 당신은 이제 537냥을 갖고 있습니다.'
  const CHAT_SAID_TEXT = '[말] 가람: 반가워'

  it('전투 대상 이벤트는 전투 로그에만, 나머지는 이벤트 로그에만 그린다', () => {
    const socket = renderEntered()

    for (const event of [ATTACKED, GOT_GOLD, MAGIC_CAST, CHAT_SAID]) emit(socket, event)

    const combatLog = within(screen.getByRole('log', { name: '전투 로그' }))
    const eventLog = within(screen.getByRole('list', { name: '이벤트 로그' }))

    expect(combatLog.getByText(ATTACKED_TEXT)).toBeInTheDocument()
    expect(combatLog.getByText(MAGIC_CAST_TEXT)).toBeInTheDocument()
    expect(combatLog.queryByText(GOT_GOLD_TEXT)).not.toBeInTheDocument()
    expect(combatLog.queryByTestId('chat-speaker')).not.toBeInTheDocument()
    expect(screen.getByRole('log', { name: '전투 로그' })).not.toHaveTextContent(CHAT_SAID_TEXT)

    expect(eventLog.getByText(GOT_GOLD_TEXT)).toBeInTheDocument()
    expect(eventLog.getByText('chat:said').closest('li')).toHaveTextContent(CHAT_SAID_TEXT)
    expect(eventLog.getByTestId('chat-speaker')).toHaveTextContent(/^가람$/)
    expect(eventLog.queryByText(ATTACKED_TEXT)).not.toBeInTheDocument()
    expect(eventLog.queryByText(MAGIC_CAST_TEXT)).not.toBeInTheDocument()
    expect(eventLog.queryByText('combat:attacked')).not.toBeInTheDocument()
    expect(eventLog.queryByText('magic:cast')).not.toBeInTheDocument()
  })

  it('진입 캐릭터 id를 selfCharacterId로 넘겨 본인 표적 선공을 "당신"으로 그린다', () => {
    const socket = renderEntered()

    // 진입 캐릭터(c1)가 표적인 선공 — App이 selfCharacterId를 빠뜨리면 표적 이름으로 그려진다.
    emit(socket, {
      type: 'combat:aggro',
      creature: { instanceId: 'm9', name: '들쥐' },
      target: { characterId: 'c1', name: '용사' },
    })

    const combatLog = within(screen.getByRole('log', { name: '전투 로그' }))
    expect(combatLog.getByText('들쥐이(가) 당신을 공격합니다.')).toBeInTheDocument()
  })

  it('스탯 → 방 → 행동 → 주문 입력 → 말 입력 → 전투 로그 → 이벤트 로그 → 보내기 순서로 놓는다', () => {
    const socket = renderEntered()

    emit(socket, roomEvent(makeRoom()))

    const ordered = [
      screen.getByRole('region', { name: '스탯' }),
      screen.getByRole('region', { name: '방' }),
      screen.getByRole('group', { name: '행동' }),
      screen.getByRole('textbox', { name: '주문명' }),
      screen.getByRole('textbox', { name: '말 입력' }),
      screen.getByRole('log', { name: '전투 로그' }),
      screen.getByRole('list', { name: '이벤트 로그' }),
      screen.getByRole('button', { name: '보내기' }),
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

  // 같은 이름 '소지품'인 ActionBar 버튼·구역 제목과 구분되게 region 역할로 한정한다.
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

  it('방을 받으면 방 → 소지품 → 수련 순서로 놓는다', () => {
    const socket = renderEntered()

    emit(socket, roomEvent(makeRoom()))

    const ordered = [
      screen.getByRole('region', { name: '방' }),
      inventoryRegion(),
      screen.getByRole('button', { name: '수련' }),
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

  it('entry 스냅샷은 패널에만 반영되고 이벤트 로그에는 행을 그리지 않는다', () => {
    const socket = renderEntered()

    emit(socket, roomEvent(makeRoom()))
    emit(socket, inventorySnapshotEvent('entry', [DAGGER]))

    // 프레임이 수신 검증을 통과해 반영됐음을 먼저 확인한다 — 거부된 프레임으로 행 부재가 통과하는 경우를 막는다.
    expect(within(inventoryRegion()).getByText('단검')).toBeInTheDocument()

    const log = within(screen.getByRole('list', { name: '이벤트 로그' }))
    // 양성 대조: 같은 로그에 앞서 받은 world:room 행은 그려진다.
    expect(log.getByText('world:room')).toBeInTheDocument()
    expect(log.queryByText('inventory:snapshot')).not.toBeInTheDocument()
    expect(log.queryByText(/^소지품:/)).not.toBeInTheDocument()
  })
})
