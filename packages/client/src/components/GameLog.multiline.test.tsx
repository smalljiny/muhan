import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import type { ServerEvent } from 'shared'

import { SERVER_EVENT_SAMPLES } from '../test/serverEventSamples.testutil'
import type { LoggedEvent } from '../transport/wsClient'
import { GameLog } from './GameLog'

// 원본 이벤트 배열을 수신 순서대로 seq를 매긴 기록 형태로 감싼다.
function logged(events: readonly ServerEvent[]): LoggedEvent[] {
  return events.map((event, seq) => ({ seq, event }))
}

// 설정의 바뀐 것만 적은 줄은 한 줄이라 공백과 개행을 보존하지 않는다. 표는 줄이 아니다.
describe('GameLog option rows', () => {
  const OPTIONS: ServerEvent = {
    type: 'character:options',
    wimpy: 30,
    familyRecall: true,
    tells: true,
    broadcast: true,
    cheer: true,
  }

  it('leaves white-space unset on the changed options row and the cleared row', () => {
    const events: LoggedEvent[] = [
      { seq: 0, event: OPTIONS, optionsDisplay: { kind: 'changed', keys: ['wimpy'] } },
      { seq: 1, event: { type: 'character:optionCleared', option: 'wimpy' } },
    ]
    render(<GameLog events={events} />)

    const codes = screen.getAllByRole('listitem').map((item) => item.querySelector('code'))
    expect(codes.map((code) => code?.textContent)).toEqual([
      '도망수치: 30',
      '도망수치 설정이 해제되었습니다.',
    ])
    for (const code of codes) expect(code?.style.whiteSpace).toBe('')
  })

  it('draws the options table without a text row', () => {
    render(<GameLog events={logged([OPTIONS])} />)

    const table = screen.getByRole('region', { name: '현재 설정 상태' })
    expect(table.querySelector('code')).toBeNull()
    expect(screen.getByRole('log').querySelector('code')).toBeNull()
  })
})

// 정보 명령 결과 행은 줄바꿈·정렬 공백을 보존하고, 상태(status) 행만 <li>에 색 단계 클래스와 글자색을 건다
// (info-compare-status-time 스펙 §3.2, 계획 P5).
describe('GameLog info:result rows', () => {
  function hpBarClasses(item: HTMLElement): string[] {
    return [...item.classList].filter((name) => name.startsWith('hp-bar-'))
  }

  const statusEvent: ServerEvent = {
    type: 'info:result',
    action: 'status',
    name: '오크',
    cells: 13,
    tier: 'cyan',
  }
  const compareEvent: ServerEvent = {
    type: 'info:result',
    action: 'compare',
    item: '장검',
    kind: 'weapon',
    minLevel: null,
    perClass: { fighter: 27, assassinThief: 39, paladinRanger: 42, others: 48 },
  }
  const timeEvent: ServerEvent = {
    type: 'info:result',
    action: 'time',
    gameHour: 13,
    realTimeMs: new Date(2026, 11, 20, 9, 5, 3).getTime(),
  }

  function codeOf(item: HTMLElement): HTMLElement {
    const code = item.querySelector('code')
    expect(code).not.toBeNull()
    return code as HTMLElement
  }

  it('sets the hp-bar-cyan class and its health color variable on the status row and keeps its bar spaces', () => {
    render(<GameLog events={logged([statusEvent])} />)

    const item = screen.getByRole('listitem')
    expect(item).toHaveClass('hp-bar-cyan')
    expect(item.style.color).toBe('var(--health-cyan)')
    const code = codeOf(item)
    expect(code).toHaveStyle({ whiteSpace: 'pre-wrap' })
    expect(code.textContent).toBe(`오크 : [${'='.repeat(13)}  ]`)
  })

  it.each([
    ['cyan', 'var(--health-cyan)'],
    ['green', 'var(--health-green)'],
    ['yellow', 'var(--health-yellow)'],
    ['magenta', 'var(--health-magenta)'],
    ['red', 'var(--health-red)'],
  ] as const)('sets the hp-bar-%s class with color %s on the status row', (tier, color) => {
    render(<GameLog events={logged([{ ...statusEvent, tier }])} />)

    const item = screen.getByRole('listitem')
    expect(hpBarClasses(item)).toEqual([`hp-bar-${tier}`])
    expect(item.style.color).toBe(color)
  })

  it('applies pre-wrap to compare and time rows without a health tier class or style on their <li>', () => {
    render(<GameLog events={logged([compareEvent, timeEvent])} />)

    const items = screen.getAllByRole('listitem')
    expect(codeOf(items[0] as HTMLElement).textContent).toBe(
      '장검은 검사는 27레벨, 자객 도둑은 39레벨, 무사 포졸은 42레벨,\n권법가 불제자 도술사는 48레벨부터 사용할 수 있습니다.',
    )
    expect(codeOf(items[1] as HTMLElement).textContent).toBe(
      '현재 시간: 오후 1시.\n실제 시간: 2026-12-20 09:05:03.',
    )
    for (const item of items) {
      expect(codeOf(item)).toHaveStyle({ whiteSpace: 'pre-wrap' })
      expect(hpBarClasses(item)).toEqual([])
      expect(item.getAttribute('style')).toBeNull()
    }
  })

  it('applies pre-wrap to a look room row and keeps its blank line and exit spacing', () => {
    const lookEvent: ServerEvent = {
      type: 'info:result',
      action: 'look',
      kind: 'room',
      view: {
        roomId: 1,
        name: '',
        longDesc: '',
        exits: [],
        exitPlaces: [],
        occupants: [],
        items: [],
        creatures: [{ instanceId: 'm1', name: '노동자', level: 3, unkillable: false }],
        trainingClass: null,
        services: [],
      },
    }
    render(<GameLog events={logged([lookEvent])} />)

    const code = codeOf(screen.getByRole('listitem'))
    expect(code).toHaveStyle({ whiteSpace: 'pre-wrap' })
    expect(code.textContent).toBe('== 이름 없는 곳 ==\n\n[ 출구 : 없음  ]\n노동자')
  })

  it('keeps merchant:list pre-wrap and leaves other rows without a health tier class, style, or white-space', () => {
    const events: ServerEvent[] = [
      statusEvent,
      SERVER_EVENT_SAMPLES['merchant:list'],
      { type: 'debug:echo:result', text: '퐁' },
    ]
    render(<GameLog events={logged(events)} />)

    const items = screen.getAllByRole('listitem')
    expect(codeOf(items[1] as HTMLElement)).toHaveStyle({ whiteSpace: 'pre-wrap' })
    expect(codeOf(items[2] as HTMLElement).style.whiteSpace).toBe('')
    for (const item of items.slice(1)) {
      expect(hpBarClasses(item)).toEqual([])
      expect(item.getAttribute('style')).toBeNull()
    }
  })
})

// 은행 입금·출금 결과는 두 print 사이의 줄바꿈을 화면에서도 보존한다(bank-command-wiring 스펙 §3.8).
describe('GameLog bank:result rows', () => {
  it('applies pre-wrap to a deposit row and keeps its newline', () => {
    const event: ServerEvent = {
      type: 'bank:result',
      action: 'deposit',
      amount: 100,
      bankGold: 300,
    }
    render(<GameLog events={logged([event])} />)

    const code = screen.getByRole('listitem').querySelector('code')
    expect(code).not.toBeNull()
    expect(code).toHaveStyle({ whiteSpace: 'pre-wrap' })
    expect(code?.textContent).toBe(
      '당신은 100냥을 입금했습니다.\n은행의 잔고가 300냥이 되었습니다.',
    )
  })
})

// 은행 보관함 목록은 머리 줄과 목록 줄 사이의 줄바꿈을 화면에서도 보존한다(bank.c:88·91).
describe('GameLog bank:list rows', () => {
  it('applies pre-wrap to a vault list row and keeps its newline', () => {
    const event: ServerEvent = { type: 'bank:list', hasAccount: true, items: ['칼', '방패'] }
    render(<GameLog events={logged([event])} />)

    const code = screen.getByRole('listitem').querySelector('code')
    expect(code).not.toBeNull()
    expect(code).toHaveStyle({ whiteSpace: 'pre-wrap' })
    expect(code?.textContent).toBe('당신의 이름이 새겨진 보관함입니다.\n보관품의 목록 : 칼, 방패.')
  })
})

describe('GameLog error rows', () => {
  it('두 줄인 오류 문구의 줄바꿈을 보존한다', () => {
    const event: ServerEvent = { type: 'error', code: 'rule_rejected', message: '첫 줄\n둘째 줄' }
    render(<GameLog events={logged([event])} />)

    const code = screen.getByRole('listitem').querySelector('code')
    expect(code).toHaveStyle({ whiteSpace: 'pre-wrap' })
    expect(code?.textContent).toBe('첫 줄\n둘째 줄')
  })
})

// 운영자의 접속자 표도 줄바꿈과 정렬 공백을 보존한다(essential-admin-commands 스펙 §3.4).
describe('GameLog admin:result rows', () => {
  it('applies pre-wrap to the users table and keeps its rows', () => {
    render(<GameLog events={logged([SERVER_EVENT_SAMPLES['admin:result']])} />)

    const code = screen.getByRole('listitem').querySelector('code')
    expect(code).toHaveStyle({ whiteSpace: 'pre-wrap' })
    // 머리, 구분선과 한 사람의 세 줄이다.
    expect(code?.textContent?.split('\n')).toHaveLength(5)
  })
})
