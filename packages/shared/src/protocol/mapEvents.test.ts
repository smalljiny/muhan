import { describe, expect, it } from 'vitest'
import { clientCommandSchema, loadWorldFile, serverEventSchema } from '../index.js'

/** 지역 지도 명령과 답(`map:view`·`map:result`, region-map-exploration 스펙 §3.4). */

const TO_ROOM = { kind: 'room', name: '북', roomId: 2 }
const UNKNOWN = { kind: 'unknown', name: '동' }
const TO_REGION = { kind: 'region', name: '서', x: -1, y: 0, to: { id: 4, name: '마을 거리' } }
const TO_UNKNOWN_REGION = { ...TO_REGION, to: null }

const ROOM = { roomId: 1, name: '광장', longDesc: '넓다.', x: 0, y: -3, exits: [TO_ROOM] }

const resultOf = (rooms: readonly unknown[], rest: Record<string, unknown> = {}) => ({
  type: 'map:result',
  region: { id: 0, name: '상가 1층', rooms },
  knownRegions: [{ id: 0, name: '상가 1층' }],
  ...rest,
})
const withExit = (exit: unknown) => resultOf([{ ...ROOM, exits: [exit] }])
const times = <T>(length: number, value: T): T[] => Array.from({ length }, () => value)

const EXIT_PATH = ['region', 'rooms', 0, 'exits', 0]

/** 첫 위반의 자리와 코드. 다른 까닭으로 거부된 것을 통과로 세지 않으려고 본다. */
function firstIssue(schema: typeof serverEventSchema | typeof clientCommandSchema, value: unknown) {
  const issue = schema.safeParse(value).error?.issues[0]
  return issue && { path: issue.path, code: issue.code }
}

describe('map:view', () => {
  it.each([
    ['지역 없이', { type: 'map:view' }],
    ['지역 0', { type: 'map:view', regionId: 0 }],
    ['상관 키', { type: 'map:view', regionId: 3, id: 'm1' }],
    // 상한이 있으면 거부의 종류로 지역의 수를 알 수 있다.
    ['아주 큰 지역 번호', { type: 'map:view', regionId: Number.MAX_SAFE_INTEGER }],
  ])('받는다: %s', (_label, command) => {
    expect(clientCommandSchema.parse(command)).toEqual(command)
  })

  it.each([
    ['음수', { type: 'map:view', regionId: -1 }, ['regionId'], 'too_small'],
    ['소수', { type: 'map:view', regionId: 1.5 }, ['regionId'], 'invalid_type'],
    ['문자열', { type: 'map:view', regionId: '1' }, ['regionId'], 'invalid_type'],
    ['모르는 키', { type: 'map:view', roomId: 1 }, [], 'unrecognized_keys'],
  ])('거부한다: %s', (_label, command, path, code) => {
    expect(firstIssue(clientCommandSchema, command)).toEqual({ path, code })
  })
})

describe('map:result', () => {
  it.each([
    [
      '네 가지 출구',
      resultOf([{ ...ROOM, exits: [TO_ROOM, UNKNOWN, TO_REGION, TO_UNKNOWN_REGION] }]),
    ],
    ['지금 방 번호', resultOf([ROOM], { currentRoomId: 1 })],
    ['이름과 설명이 빈 방', resultOf([{ ...ROOM, name: '', longDesc: '' }])],
    ['출구가 없는 방', resultOf([{ ...ROOM, exits: [] }])],
  ])('입력과 같은 값으로 돌려준다: %s', (_label, event) => {
    expect(serverEventSchema.parse(event)).toEqual(event)
  })

  it.each([
    ['방 번호', { roomId: 2 }],
    ['도착 방의 이름', { place: '분수대' }],
    ['도착 지역', { to: { id: 4, name: '마을 거리' } }],
    ['빈 도착 지역', { to: null }],
    ['자리', { x: 1, y: 2 }],
  ])('모름 출구에 %s를 더하면 거부한다', (_label, extra) => {
    expect(firstIssue(serverEventSchema, withExit({ ...UNKNOWN, ...extra }))).toEqual({
      path: EXIT_PATH,
      code: 'unrecognized_keys',
    })
  })

  it.each([
    ['아는 지역으로 가는 표', TO_REGION],
    ['모르는 지역으로 가는 표', TO_UNKNOWN_REGION],
  ])('%s에 도착 방 번호를 더하면 거부한다', (_label, exit) => {
    expect(firstIssue(serverEventSchema, withExit({ ...exit, roomId: 2 }))).toEqual({
      path: EXIT_PATH,
      code: 'unrecognized_keys',
    })
  })

  it.each([
    [
      '도착 지역의 키 누락',
      withExit({ kind: 'region', name: '서', x: 0, y: 0 }),
      [...EXIT_PATH, 'to'],
      'invalid_type',
    ],
    ['빈 출구 이름', withExit({ ...UNKNOWN, name: '' }), [...EXIT_PATH, 'name'], 'too_small'],
    [
      '긴 출구 이름',
      withExit({ ...UNKNOWN, name: '가'.repeat(33) }),
      [...EXIT_PATH, 'name'],
      'too_big',
    ],
    ['소수 자리', resultOf([{ ...ROOM, x: 0.5 }]), ['region', 'rooms', 0, 'x'], 'invalid_type'],
    [
      '긴 방 이름',
      resultOf([{ ...ROOM, name: '가'.repeat(101) }]),
      ['region', 'rooms', 0, 'name'],
      'too_big',
    ],
    [
      '긴 설명',
      resultOf([{ ...ROOM, longDesc: '가'.repeat(2001) }]),
      ['region', 'rooms', 0, 'longDesc'],
      'too_big',
    ],
    [
      '많은 출구',
      resultOf([{ ...ROOM, exits: times(65, UNKNOWN) }]),
      ['region', 'rooms', 0, 'exits'],
      'too_big',
    ],
    ['많은 방', resultOf(times(501, ROOM)), ['region', 'rooms'], 'too_big'],
    [
      '많은 지역',
      resultOf([], { knownRegions: times(1001, { id: 0, name: '가' }) }),
      ['knownRegions'],
      'too_big',
    ],
    [
      '빈 지역 이름',
      resultOf([], { knownRegions: [{ id: 0, name: '' }] }),
      ['knownRegions', 0, 'name'],
      'too_small',
    ],
    ['null인 지금 방', resultOf([], { currentRoomId: null }), ['currentRoomId'], 'invalid_type'],
    ['모르는 방의 수', resultOf([], { unknownRooms: 3 }), [], 'unrecognized_keys'],
    ['상관 키', resultOf([], { correlationId: 'm1' }), [], 'unrecognized_keys'],
  ])('거부한다: %s', (_label, event, path, code) => {
    expect(firstIssue(serverEventSchema, event)).toEqual({ path, code })
  })

  it('실제 월드가 길이와 개수의 상한 안에 있다', () => {
    const rooms =
      loadWorldFile<
        readonly { name: string; long_desc: string; exits: readonly { name: string }[] }[]
      >('rooms.json')
    const { regions } = loadWorldFile<{
      regions: readonly { id: number; name: string; rooms: readonly unknown[] }[]
    }>('map.json')
    const knownRegions = regions.map(({ id, name }) => ({ id, name }))
    expect(firstIssue(serverEventSchema, resultOf([], { knownRegions }))).toBeUndefined()
    const largest = Math.max(...regions.map((region) => region.rooms.length))
    expect(firstIssue(serverEventSchema, resultOf(times(largest, ROOM)))).toBeUndefined()
    for (const { name, long_desc: longDesc, exits } of rooms) {
      const unknown = exits.map((exit) => ({ kind: 'unknown', name: exit.name }))
      expect(
        firstIssue(serverEventSchema, resultOf([{ ...ROOM, name, longDesc, exits: unknown }])),
      ).toBeUndefined()
    }
  })
})
