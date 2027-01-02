import { describe, expect, it } from 'vitest'
import type { ServerEvent } from 'shared'

import { describeEvent } from './describeEvent'
import { describeInfoEvent } from './describeInfoEvent'
import { describeWho, describeWhois } from './describeWhoEvent'

// 정보 명령(비교·상태·시간) 결과 행의 로그 문구 표(info-compare-status-time 스펙 §3.2). 원문 줄 번호는
// legacy/muhan/src/command12.c(c12)·command8.c(c8)다. `%I%j "0"`(은/는)은 이름의 받침으로 고른다.

describe('describeInfoEvent 비교(compare) 방어구', () => {
  it('minLevel이 있으면 `{I}은/는 {n} 레벨부터 입을 수 있습니다.`(c12:47)', () => {
    const event: ServerEvent = {
      type: 'info:result',
      action: 'compare',
      item: '장갑',
      kind: 'armor',
      minLevel: 30,
    }

    expect(describeInfoEvent(event)).toBe('장갑은 30 레벨부터 입을 수 있습니다.')
  })

  it('minLevel이 null이면 `{I}은/는 누구나 입을 수 있습니다.`(c12:50)', () => {
    const event: ServerEvent = {
      type: 'info:result',
      action: 'compare',
      item: '장갑',
      kind: 'armor',
      minLevel: null,
    }

    expect(describeInfoEvent(event)).toBe('장갑은 누구나 입을 수 있습니다.')
  })
})

describe('describeInfoEvent 비교(compare) 무기', () => {
  it('minLevel이 있으면 `{I}은/는 {n} 레벨부터 무장할 수 있습니다.`(c12:71)', () => {
    const event: ServerEvent = {
      type: 'info:result',
      action: 'compare',
      item: '장검',
      kind: 'weapon',
      minLevel: 51,
      perClass: null,
    }

    expect(describeInfoEvent(event)).toBe('장검은 51 레벨부터 무장할 수 있습니다.')
  })

  it('minLevel·perClass가 모두 null이면 `{I}은/는 누구나 무장할 수 있습니다.`(c12:74)', () => {
    const event: ServerEvent = {
      type: 'info:result',
      action: 'compare',
      item: '장검',
      kind: 'weapon',
      minLevel: null,
      perClass: null,
    }

    expect(describeInfoEvent(event)).toBe('장검은 누구나 무장할 수 있습니다.')
  })

  it('perClass가 있으면 직업별 두 줄을 줄바꿈으로 잇는다(c12:63·65)', () => {
    const event: ServerEvent = {
      type: 'info:result',
      action: 'compare',
      item: '장검',
      kind: 'weapon',
      minLevel: null,
      perClass: { fighter: 27, assassinThief: 39, paladinRanger: 42, others: 48 },
    }

    expect(describeInfoEvent(event)).toBe(
      [
        '장검은 검사는 27레벨, 자객 도둑은 39레벨, 무사 포졸은 42레벨,',
        '권법가 불제자 도술사는 48레벨부터 사용할 수 있습니다.',
      ].join('\n'),
    )
  })
})

describe('describeInfoEvent 상태(status)', () => {
  it.each([
    [13, '='.repeat(13) + ' '.repeat(2)],
    [0, ' '.repeat(15)],
    [15, '='.repeat(15)],
  ])('cells %i이면 `=` 칸 뒤를 공백으로 채워 15칸 막대를 그린다', (cells, bar) => {
    const event: ServerEvent = {
      type: 'info:result',
      action: 'status',
      name: '오크',
      cells,
      tier: 'cyan',
    }

    expect(describeInfoEvent(event)).toBe(`오크 : [${bar}]`)
  })
})

describe('describeInfoEvent 시간(time)', () => {
  const REAL_TIME_MS = new Date(2026, 11, 20, 9, 5, 3).getTime()

  it.each([
    [0, '오전 12시'],
    [11, '오전 11시'],
    [12, '오후 12시'],
    [13, '오후 1시'],
    [23, '오후 11시'],
  ])('게임 시각 %i시는 `현재 시간: %s.`(c8:319)', (gameHour, label) => {
    const event: ServerEvent = {
      type: 'info:result',
      action: 'time',
      gameHour,
      realTimeMs: REAL_TIME_MS,
    }

    expect(describeInfoEvent(event)?.split('\n')[0]).toBe(`현재 시간: ${label}.`)
  })

  it('둘째 줄은 사용자 시간대 24시간제 `실제 시간: YYYY-MM-DD HH:mm:ss.`다(c8:327, P4)', () => {
    const event: ServerEvent = {
      type: 'info:result',
      action: 'time',
      gameHour: 13,
      realTimeMs: REAL_TIME_MS,
    }

    expect(describeInfoEvent(event)).toBe(
      ['현재 시간: 오후 1시.', '실제 시간: 2026-12-20 09:05:03.'].join('\n'),
    )
  })

  it('오후 시각도 24시간제로 두 자리씩 채운다', () => {
    const event: ServerEvent = {
      type: 'info:result',
      action: 'time',
      gameHour: 0,
      realTimeMs: new Date(2027, 0, 2, 23, 59, 9).getTime(),
    }

    expect(describeInfoEvent(event)?.split('\n')[1]).toBe('실제 시간: 2027-01-02 23:59:09.')
  })
})

describe('describeInfoEvent 위임', () => {
  it('info:result가 아닌 이벤트는 undefined를 돌려준다', () => {
    const event: ServerEvent = { type: 'debug:echo:result', text: '퐁' }

    expect(describeInfoEvent(event)).toBeUndefined()
  })

  // 봐 결과·관찰 통지 문구는 describeLookEvent에 위임한다(info-look-target 계획 P2). 문구 표 전체는
  // describeLookEvent.test.ts가 단정한다.
  it('look 결과는 describeLookEvent 문구를 돌려준다', () => {
    const event: ServerEvent = {
      type: 'info:result',
      action: 'look',
      kind: 'item',
      name: '장검',
      description: '',
      goodGlow: false,
      evilGlow: false,
      contents: null,
      weaponClass: 'sharp',
      condition: null,
    }

    expect(describeInfoEvent(event)).toBe("특별한 점이 없습니다.\n장검은 매우 날카로운 '도'입니다.")
  })

  it('info:observed는 describeLookEvent 관찰 통지 문구를 돌려준다', () => {
    const event: ServerEvent = {
      type: 'info:observed',
      actor: '용사',
      mirror: false,
      target: '노동자',
    }

    expect(describeInfoEvent(event)).toBe('용사가 노동자를 봅니다.')
  })

  it('look 방 결과는 selfCharacterId로 관찰자 본인을 점유자 줄에서 뺀다', () => {
    const event: ServerEvent = {
      type: 'info:result',
      action: 'look',
      kind: 'room',
      view: {
        roomId: 1,
        name: '광장',
        longDesc: '',
        exits: [],
        exitPlaces: [],
        occupants: [
          { characterId: 'c1', name: '용사' },
          { characterId: 'c2', name: '무한도사' },
        ],
        items: [],
        creatures: [],
        trainingClass: null,
        services: [],
      },
    }

    const expected = ['== 광장 ==', '', '[ 출구 : 없음  ]', '무한도사님이 서 있습니다.'].join('\n')
    expect(describeInfoEvent(event, 'c1')).toBe(expected)
    expect(describeEvent(event, 'c1')).toBe(expected)
  })

  it('describeEvent는 info:result 행을 describeInfoEvent에 맡긴다', () => {
    const event: ServerEvent = {
      type: 'info:result',
      action: 'status',
      name: '오크',
      cells: 15,
      tier: 'cyan',
    }

    expect(describeEvent(event)).toBe(`오크 : [${'='.repeat(15)}]`)
  })

  it('누구(who) 결과는 describeWho 문구를 돌려준다', () => {
    const event = {
      type: 'info:result',
      action: 'who',
      layout: 'wide',
      players: [
        {
          name: '홍길동',
          marked: false,
          level: 5,
          class: 2,
          race: 5,
          familyId: null,
          familyName: null,
        },
      ],
    } as const satisfies ServerEvent

    expect(describeInfoEvent(event)).toBe(describeWho(event))
  })

  it('사용자검색(whois) 결과는 describeWhois 문구를 돌려준다', () => {
    const event = {
      type: 'info:result',
      action: 'whois',
      name: 'Merlin',
      gender: 'male',
      level: 7,
      class: 2,
      race: 5,
      age: 18,
    } as const satisfies ServerEvent

    expect(describeInfoEvent(event)).toBe(describeWhois(event))
  })
})
