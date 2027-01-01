import { describe, expect, it } from 'vitest'
import type { ServerEvent } from 'shared/protocol'

import { describeAdminEvent } from './describeAdminEvent'
import { describeEvent } from './describeEvent'

// 운영자가 보는 접속자 표(essential-admin-commands 스펙 §3.4). 열은 legacy/muhan/src/dm1.c dm_users에서 접속
// 주소와 마지막 명령을 뺀 것이고, 좁은 화면에서 읽히게 한 사람을 세 줄로 적는다. 기대 문자열은 형식을 고정하려고
// 리터럴로 적는다.

type AdminResult = Extract<ServerEvent, { type: 'admin:result' }>
type AdminUser = Extract<AdminResult, { kind: 'users' }>['users'][number]

const HONG: AdminUser = {
  name: '홍길동',
  level: 5,
  class: 2,
  invisible: false,
  room: { roomId: 7, name: '광장' },
  idleSeconds: 0,
  disconnected: false,
}
const MERLIN: AdminUser = {
  name: 'Merlin',
  level: 100,
  class: 11,
  invisible: true,
  room: { roomId: 12345, name: '무한대전 대장간 뒷골목' },
  idleSeconds: 754,
  disconnected: true,
}

const HEADER = '레벨  직업  사용자'
const RULE = '------------------'

const users = (...list: AdminUser[]): AdminResult => ({
  type: 'admin:result',
  kind: 'users',
  users: list,
})
const rows = (...list: AdminUser[]) =>
  describeAdminEvent(users(...list))
    ?.split('\n')
    .slice(2)

describe('describeAdminEvent — 접속자 표', () => {
  it('머리와 구분선 아래에 들어온 차례로 한 사람을 세 줄로 적는다', () => {
    expect(describeAdminEvent(users(HONG, MERLIN))).toBe(
      [
        HEADER,
        RULE,
        '[  5] 권법  홍길동',
        '  방 7: 광장',
        '  쉰 시간 00:00',
        '[100] 운영 *Merlin',
        '  방 12345: 무한대전 대장간 뒷골목',
        '  쉰 시간 12:34 끊김',
      ].join('\n'),
    )
  })

  it.each([
    [59, '00:59'],
    [60, '01:00'],
    [3_600, '60:00'],
    [7_265, '121:05'],
  ])('쉰 시간 %i초는 분:초로 %s다', (idleSeconds, text) => {
    expect(rows({ ...HONG, idleSeconds })?.[2]).toBe(`  쉰 시간 ${text}`)
  })

  it('투명 표시와 끊김은 서로 기대지 않는다', () => {
    expect(rows({ ...HONG, invisible: true }, { ...HONG, disconnected: true })).toEqual([
      '[  5] 권법 *홍길동',
      '  방 7: 광장',
      '  쉰 시간 00:00',
      '[  5] 권법  홍길동',
      '  방 7: 광장',
      '  쉰 시간 00:00 끊김',
    ])
  })

  it('긴 이름과 긴 방 이름은 자르지 않는다', () => {
    const name = '가'.repeat(40)
    const room = { roomId: 7, name: '나'.repeat(40) }

    expect(rows({ ...HONG, name, room })?.slice(0, 2)).toEqual([
      `[  5] 권법  ${name}`,
      `  방 7: ${room.name}`,
    ])
  })

  it('방을 찾지 못한 사람은 방 자리를 비우지 않고 알린다', () => {
    expect(rows({ ...HONG, room: null })?.[1]).toBe('  방 (알 수 없음)')
  })

  it('describeEvent가 이 글을 쓰고, 다른 이벤트는 맡지 않는다', () => {
    expect(describeEvent(users(HONG), null)).toBe(describeAdminEvent(users(HONG)))
    expect(describeAdminEvent({ type: 'memo:written' })).toBeUndefined()
  })
})

describe('describeAdminEvent — 계정 제한', () => {
  it.each([
    [false, '철수님의 계정을 제한했습니다.'],
    [true, '철수님의 계정 제한을 풀었습니다.'],
  ])('released가 %s면 "%s"다', (released, text) => {
    const event: AdminResult = { type: 'admin:result', kind: 'restricted', name: '철수', released }

    expect(describeAdminEvent(event)).toBe(text)
    expect(describeEvent(event, null)).toBe(text)
  })
})
