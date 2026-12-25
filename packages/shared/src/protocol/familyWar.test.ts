import { describe, expect, it } from 'vitest'
import {
  CHARACTER_NAME_MAX,
  chatNoticeEventSchema,
  clientCommandSchema,
  infoResultEventSchema,
  serverEventSchema,
} from '../index.js'

/** 선전포고 명령, 전쟁 공지 넷, 누구 결과의 `war`(family-war 스펙 §3.4). 형식만 본다. 자격과 상태 판정은 서버 몫이다. */

describe('family:war', () => {
  const war = (over: object = {}) => ({ type: 'family:war', target: '낭인', ...over })

  it.each([
    ['패거리 이름', {}],
    ['빈 대상', { target: '' }],
    ['상한 길이의 대상', { target: '가'.repeat(CHARACTER_NAME_MAX) }],
    ['id', { id: 'f1' }],
  ])('받는다: %s', (_name, over) => {
    expect(clientCommandSchema.parse(war(over))).toEqual(war(over))
  })

  it.each([
    ['상한을 하나 넘는 대상', { target: '가'.repeat(CHARACTER_NAME_MAX + 1) }],
    ['대상 없음', { target: undefined }],
    ['문자열이 아닌 대상', { target: 1 }],
    ['여분 키', { extra: 1 }],
  ])('거부한다: %s', (_name, over) => {
    // 판별 유니온이 명령을 모를 때도 실패하므로, 고친 값만 까닭임을 바로 앞에서 확인한다.
    expect(clientCommandSchema.safeParse(war()).success).toBe(true)
    expect(clientCommandSchema.safeParse(war(over)).success).toBe(false)
  })
})

const BAD_FAMILY_NAMES = [
  ['빈 이름', ''],
  ['폭 0 문자가 든 이름', '사악\u200B'],
  ['제어문자가 든 이름', '사악\u0007'],
  ['15바이트 이름', `${'가'.repeat(7)}a`],
] as const

const NOTICES = [
  { kind: 'warDeclared', family: '낭인', target: '사악파' },
  { kind: 'warCancelled', family: '낭인' },
  { kind: 'warAccepted', family: '낭인' },
  { kind: 'warLost', family: '낭인' },
] as const

describe.each(NOTICES)('chat:notice — $kind', (base) => {
  const notice = (over: object = {}) => ({ type: 'chat:notice', notice: { ...base, ...over } })

  it('패거리 이름을 담은 공지를 받는다', () => {
    expect(serverEventSchema.parse(notice())).toEqual(notice())
  })

  const nameKeys = Object.keys(base).filter((key) => key !== 'kind')
  const badNames = nameKeys.flatMap((key) =>
    BAD_FAMILY_NAMES.map(([label, name]) => [`${key}: ${label}`, { [key]: name }] as const),
  )
  const missing = nameKeys.map((key) => [`${key} 없음`, { [key]: undefined }] as const)

  it.each([...badNames, ...missing, ['여분 키', { extra: 1 }] as const])(
    '거부한다: %s',
    (_name, over) => {
      expect(chatNoticeEventSchema.safeParse(notice()).success).toBe(true)
      expect(chatNoticeEventSchema.safeParse(notice(over)).success).toBe(false)
    },
  )
})

describe.each(['wide', 'compact'])('info:result who(%s)의 war', (layout) => {
  const WAR = { first: '낭인', second: '사악파' }
  const who = (over: object = {}) => ({
    type: 'info:result',
    action: 'who',
    layout,
    players: [],
    ...over,
  })

  it('전쟁 중인 두 패거리를 받는다', () => {
    expect(serverEventSchema.parse(who({ war: WAR }))).toEqual(who({ war: WAR }))
  })

  it('war 키가 없어도 받고 키를 만들지 않는다', () => {
    expect(infoResultEventSchema.parse(who())).toStrictEqual(who())
  })

  const badNames = (['first', 'second'] as const).flatMap((key) =>
    BAD_FAMILY_NAMES.map(([label, name]) => [`${key}: ${label}`, { ...WAR, [key]: name }] as const),
  )

  it.each([
    ...badNames,
    ['null', null] as const,
    ['second 없음', { first: '낭인' }] as const,
    ['여분 키', { ...WAR, extra: 1 }] as const,
  ])('거부한다: %s', (_name, war) => {
    expect(infoResultEventSchema.safeParse(who({ war: WAR })).success).toBe(true)
    expect(infoResultEventSchema.safeParse(who({ war })).success).toBe(false)
  })
})
