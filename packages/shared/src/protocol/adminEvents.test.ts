import { describe, it, expect } from 'vitest'
import { adminResultEventSchema, serverEventSchema } from './index.js'

/** 관리 명령의 결과 admin:result(essential-admin-commands 스펙 §3.4). */

const user = (over: Record<string, unknown> = {}) => ({
  name: '철수',
  level: 7,
  class: 4,
  invisible: false,
  room: { roomId: 1, name: '광장' },
  idleSeconds: 0,
  disconnected: false,
  ...over,
})
const result = (users: unknown, over: Record<string, unknown> = {}) => ({
  type: 'admin:result',
  kind: 'users',
  users,
  ...over,
})

describe('admin:result users', () => {
  it.each([
    ['한 명', result([user()])],
    ['투명하고 끊긴 사람', result([user({ invisible: true, disconnected: true })])],
    ['방을 찾지 못한 사람', result([user({ room: null }), user({ name: 'Kim' })])],
    ['이름이 빈 방', result([user({ room: { roomId: 0, name: '' } })])],
    ['오래 쉰 사람', result([user({ idleSeconds: 86_400 })])],
    ['빈 목록', result([])],
  ])('%s — 스키마와 serverEventSchema가 그대로 받는다', (_name, event) => {
    expect(adminResultEventSchema.parse(event)).toEqual(event)
    expect(serverEventSchema.parse(event)).toEqual(event)
  })

  it.each([
    ['음수인 초', result([user({ idleSeconds: -1 })])],
    ['소수인 초', result([user({ idleSeconds: 1.5 })])],
    ['빈 이름', result([user({ name: '' })])],
    ['방 누락', result([user({ room: undefined })])],
    ['방의 남는 필드', result([user({ room: { roomId: 1, name: '광장', exits: [] } })])],
    ['모르는 종류', result([user()], { kind: 'role' })],
    ['종류 누락', result([user()], { kind: undefined })],
    ['결과의 남는 필드', result([user()], { correlationId: 'cmd-1' })],
  ])('거부한다: %s', (_name, event) => {
    expect(adminResultEventSchema.safeParse(event).success).toBe(false)
    expect(serverEventSchema.safeParse(event).success).toBe(false)
  })

  it.each(['address', 'lastCommand', 'email', 'accountId', 'characterId'])(
    '사람마다 %s를 실을 자리가 없다',
    (key) => {
      expect(adminResultEventSchema.safeParse(result([user({ [key]: 'x' })])).success).toBe(false)
    },
  )
})

describe('admin:result restricted', () => {
  const restricted = (over: Record<string, unknown> = {}) => ({
    type: 'admin:result',
    kind: 'restricted',
    name: '철수',
    released: false,
    ...over,
  })

  it.each([
    ['막음', restricted()],
    ['풂', restricted({ released: true })],
  ])('%s — 스키마와 serverEventSchema가 그대로 받는다', (_name, event) => {
    expect(adminResultEventSchema.parse(event)).toEqual(event)
    expect(serverEventSchema.parse(event)).toEqual(event)
  })

  it.each([
    ['빈 이름', restricted({ name: '' })],
    ['이름 누락', restricted({ name: undefined })],
    ['released 누락', restricted({ released: undefined })],
    ['계정 id', restricted({ accountId: 'acc-1' })],
    ['상관 키', restricted({ correlationId: 'cmd-1' })],
    ['다른 종류의 필드', restricted({ users: [] })],
  ])('거부한다: %s', (_name, event) => {
    expect(adminResultEventSchema.safeParse(event).success).toBe(false)
    expect(serverEventSchema.safeParse(event).success).toBe(false)
  })
})
