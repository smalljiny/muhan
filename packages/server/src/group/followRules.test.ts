import { describe, expect, it } from 'vitest'
import { GROUP_TEXT } from 'shared'
import { CARETAKER, INVINCIBLE } from '../combat/constants.js'
import {
  judgeFollow,
  judgeGroupList,
  judgeLose,
  planGroupSay,
  resolveFollowerByName,
  type FollowDecision,
  type GroupSayInput,
  type GroupSayPerson,
  type LoseDecision,
} from './followRules.js'

/**
 * 따라·내보내·그룹·그룹말 순수 판정 — 원본 줄 번호 대조 표(follow-group-commands 스펙 §3.12).
 * 은신 해제(F2·L3)·대상 해석(F3)·송신(F10·L7)은 핸들러 몫이라 여기서는 판정 결과만 고정한다.
 */

describe('judgeFollow', () => {
  const base = {
    selfId: 'me',
    targetId: 'you' as string | undefined,
    leaderOfSelf: undefined as string | undefined,
    leaderOfTarget: undefined as string | undefined,
    targetIsMale: true,
  }

  it.each<[string, Partial<typeof base>, FollowDecision]>([
    ['F2·F4 대상 없음 // command4.c:652', { targetId: undefined }, { kind: 'not-here' }],
    [
      'F4 대상이 없으면 대장이 있어도 관계를 건드리지 않는다 // command4.c:652',
      { targetId: undefined, leaderOfSelf: 'old' },
      { kind: 'not-here' },
    ],
    ['F3·F5 자기 자신, 대장 없음 // command4.c:657', { targetId: 'me' }, { kind: 'self-alone' }],
    [
      'F6 대상이 이미 나를 따름(남) // command4.c:662',
      { leaderOfTarget: 'me' },
      { kind: 'already-following-you', pronoun: '그' },
    ],
    [
      'F6 대상이 이미 나를 따름(여·미설정) // command4.c:664',
      { leaderOfTarget: 'me', targetIsMale: false },
      { kind: 'already-following-you', pronoun: '그녀' },
    ],
    [
      'F6 거부가 옛 대장 해제(F7)보다 먼저다 // command4.c:662',
      { leaderOfSelf: 'old', leaderOfTarget: 'me' },
      { kind: 'already-following-you', pronoun: '그' },
    ],
    [
      'F7·F8 자기 자신, 대장 있음 → 해제만 // command4.c:691',
      { targetId: 'me', leaderOfSelf: 'old', leaderOfTarget: 'old' },
      { kind: 'unfollow-only', previousLeaderId: 'old' },
    ],
    [
      'F9 대장 없이 새로 따름 // command4.c:694',
      {},
      { kind: 'follow', previousLeaderId: undefined, leaderId: 'you' },
    ],
    [
      'F7·F9 다른 대장에서 갈아탐 // command4.c:668',
      { leaderOfSelf: 'old' },
      { kind: 'follow', previousLeaderId: 'old', leaderId: 'you' },
    ],
    [
      'F7·F9·F10 같은 대장을 다시 따라도 해제 뒤 재등록 // command4.c:668',
      { leaderOfSelf: 'you' },
      { kind: 'follow', previousLeaderId: 'you', leaderId: 'you' },
    ],
    [
      'F9 대상이 다른 사람을 따르고 있어도 된다(사슬·3-순환) // command4.c:694',
      { leaderOfTarget: 'third' },
      { kind: 'follow', previousLeaderId: undefined, leaderId: 'you' },
    ],
  ])('%s', (_name, input, expected) => {
    expect(judgeFollow({ ...base, ...input })).toStrictEqual(expected)
  })

  it.each([
    [true, '이미 그는 당신을 따라다니고 있습니다.'],
    [false, '이미 그녀는 당신을 따라다니고 있습니다.'],
  ])('F6 대명사로 만든 원문(남성 %s) // command4.c:663', (targetIsMale, text) => {
    const decision = judgeFollow({ ...base, leaderOfTarget: 'me', targetIsMale })
    if (decision.kind !== 'already-following-you') throw new Error(decision.kind)
    expect(GROUP_TEXT.alreadyFollowingYou(decision.pronoun)).toBe(text)
  })
})

describe('judgeLose', () => {
  it.each<[string, Parameters<typeof judgeLose>[0], LoseDecision]>([
    [
      'L1 인자 없음, 대장 없음 // command4.c:740',
      { hasTarget: false, leaderOfSelf: undefined, matchedFollowerId: undefined },
      { kind: 'not-following' },
    ],
    [
      'L2 인자 없음, 대장 있음 // command4.c:745',
      { hasTarget: false, leaderOfSelf: 'lead', matchedFollowerId: undefined },
      { kind: 'quit', leaderId: 'lead' },
    ],
    [
      'L3·L4·L5 따르는 사람 중에 없음 // command4.c:773',
      { hasTarget: true, leaderOfSelf: undefined, matchedFollowerId: undefined },
      { kind: 'not-follower' },
    ],
    [
      'L4 이름을 주면 대장이 있어도 대장을 떠나지 않는다 // command4.c:773',
      { hasTarget: true, leaderOfSelf: 'lead', matchedFollowerId: undefined },
      { kind: 'not-follower' },
    ],
    [
      'L6·L7·L8 내보냄, 방 통지 재료는 없다 // command4.c:797',
      { hasTarget: true, leaderOfSelf: 'lead', matchedFollowerId: 'f' },
      { kind: 'expel', followerId: 'f' },
    ],
  ])('%s', (_name, input, expected) => {
    expect(judgeLose(input)).toStrictEqual(expected)
  })
})

describe('resolveFollowerByName — L4 // command4.c:770', () => {
  const follower = (id: string, name: string, invisible = false) => ({ id, name, invisible })
  const list = [
    follower('1', '철수왕', true),
    follower('2', '영희'),
    follower('3', '철수'),
    follower('4', '철수돌'),
  ]

  it.each<[string, string, number | undefined, boolean, string | undefined]>([
    ['서수가 없으면 목록 순서의 첫 접두 일치', '철수', undefined, true, '1'],
    ['서수 1', '철수', 1, true, '1'],
    ['서수 2 — 완전 일치 우선이 아니라 목록 순서다', '철수', 2, true, '3'],
    ['투명한 사람은 서수를 차지하지 않는다', '철수', 1, false, '3'],
    ['투명한 사람을 뺀 뒤의 서수 2', '철수', 2, false, '4'],
    ['투명한 사람만 일치하면 없음', '철수왕', 1, false, undefined],
    ['서수 99', '철수', 99, true, undefined],
    ['일치 없음', '민수', 1, true, undefined],
  ])('%s', (_name, query, ordinal, detects, expected) => {
    expect(resolveFollowerByName(list, query, ordinal, detects)?.id).toBe(expected)
  })

  it('서수 99는 아흔아홉 번째 일치를 고른다', () => {
    const many = Array.from({ length: 100 }, (_, i) => follower(String(i + 1), `졸개${i + 1}`))
    expect(resolveFollowerByName(many, '졸개', 99, false)?.id).toBe('99')
  })

  it('이름 32자도 찾고, 한 글자 더 길면 못 찾는다', () => {
    const name = '가'.repeat(32)
    expect(resolveFollowerByName([follower('l', name)], name, 1, false)?.id).toBe('l')
    expect(resolveFollowerByName([follower('l', name)], `${name}가`, 1, false)).toBeUndefined()
  })

  it('따르는 사람이 없으면 undefined다', () => {
    expect(resolveFollowerByName([], '철수', 1, true)).toBeUndefined()
  })
})

describe('judgeGroupList', () => {
  const member = (id: string, dmInvisible = false) => ({ id, dmInvisible })
  const group = { leaderId: 'lead', memberIds: ['b', 'a'] }

  it.each<[string, ...Parameters<typeof judgeGroupList>, ReturnType<typeof judgeGroupList>]>([
    ['R1 혼자 // command4.c:840', undefined, [], { kind: 'none' }],
    [
      'R2·R3 대장과 최근 순 그룹원 // command4.c:851',
      group,
      [member('b'), member('a')],
      { kind: 'list', leaderId: 'lead', memberIds: ['b', 'a'] },
    ],
    [
      'R3 PDMINV 그룹원은 뺀다 // command4.c:852',
      group,
      [member('b', true), member('a')],
      { kind: 'list', leaderId: 'lead', memberIds: ['a'] },
    ],
    [
      'R4 그룹원이 모두 PDMINV // command4.c:861',
      group,
      [member('b', true), member('a', true)],
      { kind: 'none' },
    ],
  ])('%s', (_name, input, members, expected) => {
    expect(judgeGroupList(input, members)).toStrictEqual(expected)
  })
})

describe('planGroupSay', () => {
  const person = (id: string, extra: Partial<GroupSayPerson> = {}): GroupSayPerson => ({
    id,
    name: `이름${id}`,
    noTells: false,
    dmInvisible: false,
    ...extra,
  })
  /** 대장 lead, 최근 순 그룹원 b·a, 화자는 a다. */
  const base: GroupSayInput = {
    group: { leaderId: 'lead', memberIds: ['b', 'a'] },
    sender: { id: 'a', class: INVINCIBLE },
    text: '안녕',
    silenced: false,
    members: [person('b'), person('a')],
    leader: person('lead'),
  }
  const muted = { noTells: true }
  const hidden = { dmInvisible: true }
  const deliver = (
    recipients: readonly string[],
    refusals: ReadonlyArray<{ name: string; leader: boolean }> = [],
  ) => ({ kind: 'deliver', recipients, refusals })

  it.each<[string, Partial<GroupSayInput>, object]>([
    [
      'G1 그룹 없음이 빈 본문·침묵보다 먼저다 // command10.c:266',
      { group: undefined, members: [], leader: person('a'), text: '', silenced: true },
      { kind: 'none' },
    ],
    [
      'G2 빈 본문이 침묵보다 먼저다 // command10.c:273',
      { text: '', silenced: true },
      { kind: 'empty' },
    ],
    [
      'G2 정규화하면 비는 본문도 빈 본문이다 // command10.c:273',
      { text: ' \n\u200b ' },
      { kind: 'empty' },
    ],
    [
      'G3 침묵이 PDMINV 그룹원뿐(G5)보다 먼저다 // command10.c:277',
      { silenced: true, members: [person('b', hidden)] },
      { kind: 'silenced' },
    ],
    ['G4·G6 그룹원 목록 순서, 그다음 대장 // command10.c:284', {}, deliver(['b', 'a', 'lead'])],
    [
      'G4 거부 그룹원은 받지 않는다 // command10.c:285',
      { members: [person('b', muted), person('a')] },
      deliver(['a', 'lead'], [{ name: '이름b', leader: false }]),
    ],
    [
      'G4 화자 class 10은 거부를 무시한다 // command10.c:285',
      {
        sender: { id: 'a', class: CARETAKER },
        members: [person('b', muted), person('a')],
        leader: person('lead', muted),
      },
      deliver(['b', 'a', 'lead']),
    ],
    [
      'G4 PDMINV 그룹원의 거부는 드러내지 않고 전달한다 // command10.c:286',
      { members: [person('b', { ...muted, ...hidden }), person('a')] },
      deliver(['b', 'a', 'lead']),
    ],
    [
      'G4 화자 자신은 듣기 거부여도 받는다(D9) // command10.c:285',
      { members: [person('b'), person('a', muted)] },
      deliver(['b', 'a', 'lead']),
    ],
    [
      'G5 PDMINV 그룹원뿐이면 전달 전에 거부한다(D9) // command10.c:297',
      { sender: { id: 'lead', class: INVINCIBLE }, members: [person('b', hidden)] },
      { kind: 'none' },
    ],
    [
      'G5 거부 그룹원도 PDMINV가 아니면 그룹원으로 센다 // command10.c:293',
      { sender: { id: 'lead', class: INVINCIBLE }, members: [person('b', muted)] },
      deliver(['lead'], [{ name: '이름b', leader: false }]),
    ],
    [
      'G6 거부 대장은 leader:true로 뒤에 온다 // command10.c:303',
      { members: [person('b', muted), person('a')], leader: person('lead', muted) },
      deliver(
        ['a'],
        [
          { name: '이름b', leader: false },
          { name: '이름lead', leader: true },
        ],
      ),
    ],
    [
      'G6 화자인 대장은 듣기 거부여도 받는다(D9) // command10.c:303',
      { sender: { id: 'lead', class: INVINCIBLE }, leader: person('lead', muted) },
      deliver(['b', 'a', 'lead']),
    ],
    [
      'G6 PDMINV 대장의 거부는 드러내지 않고 전달한다 // command10.c:304',
      { leader: person('lead', { ...muted, ...hidden }) },
      deliver(['b', 'a', 'lead']),
    ],
  ])('%s', (_name, input, expected) => {
    expect(planGroupSay({ ...base, ...input })).toStrictEqual(expected)
  })
})
