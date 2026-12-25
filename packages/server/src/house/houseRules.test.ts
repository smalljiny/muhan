import { describe, expect, it } from 'vitest'
import { CHARACTER_NAME_MAX, HOUSE_INVITES_MAX } from 'shared'
import { judgeInvite, type InviteFacts } from './houseRules.js'

/** 초대 판정표의 아홉 행과 순서(private-house-invite 스펙 §3.4). */

const FULL = Array.from({ length: HOUSE_INVITES_MAX }, (_, i) => `손님${i}`)

const facts = (over: Partial<InviteFacts> = {}): InviteFacts => ({
  houseId: 5,
  inPrivateRoom: true,
  target: '가람',
  invites: ['나래'],
  ...over,
})
const refuse = (reason: string) => ({ kind: 'refuse', reason })

describe('judgeInvite — 행', () => {
  it.each<[string, Partial<InviteFacts>, unknown]>([
    ['1 번호가 없다', { houseId: 0 }, refuse('noHouse')],
    ['2 사유지가 아니다', { inPrivateRoom: false }, refuse('notHome')],
    ['3 이름과 명단이 비었다', { target: '', invites: [] }, refuse('listEmpty')],
    [
      '4 이름이 비었다',
      { target: '', invites: ['나래', 'Arin'] },
      { kind: 'list', names: ['나래', 'Arin'] },
    ],
    ['5 이름이 될 수 없다', { target: '가\u202e람' }, refuse('badName')],
    ['5 공백뿐이다', { target: ' ' }, refuse('badName')],
    ['5 끝에 공백이 있다', { target: '가람 ' }, refuse('badName')],
    [
      '6 명단에 있다',
      { invites: ['나래', '가람', '다솜'] },
      { kind: 'change', change: 'removed', name: '가람', names: ['나래', '다솜'] },
    ],
    ['7 열 명이 있다', { invites: FULL }, refuse('full')],
    [
      '8 명단이 비었다',
      { invites: [] },
      { kind: 'change', change: 'first', name: '가람', names: ['가람'] },
    ],
    ['9 그 밖', {}, { kind: 'change', change: 'added', name: '가람', names: ['나래', '가람'] }],
  ])('%s', (_name, over, expected) => {
    expect(judgeInvite(facts(over))).toEqual(expected)
  })

  it('아홉 명이면 열 번째를 넣는다', () => {
    expect(judgeInvite(facts({ invites: FULL.slice(1) }))).toMatchObject({ change: 'added' })
  })

  it('마지막 한 명을 빼면 빈 명단이다', () => {
    expect(judgeInvite(facts({ invites: ['가람'] }))).toMatchObject({
      change: 'removed',
      names: [],
    })
  })
})

// 3·4행과 7·8행은 조건이 서로 어긋나 함께 맞을 수 없다. 그 자리는 다음 행과의 순서로 본다.
describe('judgeInvite — 앞 행이 먼저다', () => {
  it.each<[string, Partial<InviteFacts>, unknown]>([
    ['1이 2보다', { houseId: 0, inPrivateRoom: false }, refuse('noHouse')],
    ['2가 3보다', { inPrivateRoom: false, target: '', invites: [] }, refuse('notHome')],
    ['2가 4보다', { inPrivateRoom: false, target: '' }, refuse('notHome')],
    ['2가 5보다', { inPrivateRoom: false, target: '가\u202e람' }, refuse('notHome')],
    // 빈 글은 이름 규칙에도 어긋난다.
    ['3이 5보다', { target: '', invites: [] }, refuse('listEmpty')],
    ['4가 5보다', { target: '' }, { kind: 'list', names: ['나래'] }],
    ['5가 6보다', { target: '가\u202e람', invites: ['가\u202e람'] }, refuse('badName')],
    ['5가 7보다', { target: '가\u202e람', invites: FULL }, refuse('badName')],
    [
      '6이 7보다',
      { target: '손님0', invites: FULL },
      { kind: 'change', change: 'removed', name: '손님0', names: FULL.slice(1) },
    ],
    ['7이 9보다', { invites: FULL }, refuse('full')],
    [
      '8이 9보다',
      { invites: [] },
      { kind: 'change', change: 'first', name: '가람', names: ['가람'] },
    ],
  ])('%s', (_name, over, expected) => {
    expect(judgeInvite(facts(over))).toEqual(expected)
  })
})

describe('judgeInvite — 이름', () => {
  it('영문 이름을 넣고 넣은 글자를 그대로 둔다', () => {
    expect(judgeInvite(facts({ target: 'ArIn' }))).toMatchObject({
      name: 'ArIn',
      names: ['나래', 'ArIn'],
    })
  })

  it('대소문자만 다른 이름은 명단에 있던 글자로 뺀다', () => {
    expect(judgeInvite(facts({ target: 'arin', invites: ['나래', 'ArIn'] }))).toEqual({
      kind: 'change',
      change: 'removed',
      name: 'ArIn',
      names: ['나래'],
    })
  })

  it('영문이 아닌 글자는 접지 않는다', () => {
    expect(judgeInvite(facts({ target: 'é', invites: ['É'] }))).toMatchObject({ change: 'added' })
  })

  it.each([
    ['상한 길이', '가'.repeat(CHARACTER_NAME_MAX), 'change'],
    ['상한 + 1', '가'.repeat(CHARACTER_NAME_MAX + 1), 'refuse'],
    ['ZWJ', '가\u200d람', 'refuse'],
    ['줄바꿈', '가\n람', 'refuse'],
  ])('이름 와이어 스키마와 같은 규칙이다 — %s', (_name, target, kind) => {
    expect(judgeInvite(facts({ target })).kind).toBe(kind)
  })

  it('받은 명단을 바꾸지 않는다', () => {
    const invites = Object.freeze(['나래', '가람'])
    judgeInvite(facts({ invites }))
    judgeInvite(facts({ invites, target: '다솜' }))
    expect(invites).toEqual(['나래', '가람'])
  })
})
