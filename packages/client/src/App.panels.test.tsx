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

describe('App 이벤트 로그의 스탯 줄 생략', () => {
  it('character:stats를 받아 스탯 패널은 바뀌지만 이벤트 로그에는 행을 그리지 않는다', () => {
    const socket = renderEntered()

    emit(socket, roomEvent(makeRoom()))
    emit(socket, statsEvent(makeStats({ hpCurrent: 20, hpMax: 30 })))

    // 유효한 v17 프레임이 수신 검증을 통과해 반영됐음을 먼저 확인한다 — 거부된 프레임으로 행 부재가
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
    expect(combatLog.queryByText(CHAT_SAID_TEXT)).not.toBeInTheDocument()

    expect(eventLog.getByText(GOT_GOLD_TEXT)).toBeInTheDocument()
    expect(eventLog.getByText(CHAT_SAID_TEXT)).toBeInTheDocument()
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
