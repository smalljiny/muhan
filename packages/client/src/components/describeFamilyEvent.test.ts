import {
  FAMILY_TEXT,
  type FamilyListingView,
  type FamilyNotice,
  type FamilyResult,
  type ServerEvent,
} from 'shared/protocol'
import { describe, expect, it } from 'vitest'

import { describeEvent } from './describeEvent'
import { describeFamilyEvent } from './describeFamilyEvent'

// 패거리 이벤트 문구(family-guild-membership 스펙 §3.7). 문장은 FAMILY_TEXT와, 칸 맞춤과 줄 배치는 원본
// command11.c·command12.c의 printf 형식을 옮긴 리터럴과 대조한다. 폭은 EUC-KR 바이트(한글 2칸)다.

const linesOf = (event: ServerEvent): string[] => (describeEvent(event) ?? '').split('\n')

const listing = (view: FamilyListingView): string[] => linesOf({ type: 'family:listing', view })

const online = (
  people: { name: string; applicant: boolean }[],
  status: 'member' | 'applicant' = 'member',
): string[] => listing({ kind: 'online', family: '낭인', status, people })

const roster = (members: { name: string; class: number }[]): string[] =>
  listing({ kind: 'roster', family: '낭인', members })

const RESULT_ROWS: readonly [result: FamilyResult, expected: string[]][] = [
  [{ kind: 'applied', family: '낭인' }, [FAMILY_TEXT.applied, FAMILY_TEXT.appliedWait]],
  [{ kind: 'applicationCancelled' }, [FAMILY_TEXT.applicationCancelled]],
  [
    { kind: 'approved', name: '영희' },
    [FAMILY_TEXT.approved('영희'), FAMILY_TEXT.approvedGift('영희')],
  ],
  [{ kind: 'left', gold: 1234567 }, [FAMILY_TEXT.left, '당신은 이제 1234567냥을 갖고 있습니다.']],
  [{ kind: 'expelled', name: '영희' }, [FAMILY_TEXT.expelledMember('영희')]],
]

const NOTICE_ROWS: readonly [notice: FamilyNotice, expected: string[]][] = [
  [{ kind: 'applicationReceived', name: '영희' }, [FAMILY_TEXT.applicationReceived('영희')]],
  [{ kind: 'joinApproved', gold: 0 }, [FAMILY_TEXT.joinApproved, FAMILY_TEXT.goldNow(0)]],
  [{ kind: 'expelled' }, [FAMILY_TEXT.expelled]],
]

describe('패거리 결과와 통지', () => {
  it.each(RESULT_ROWS)('결과 $kind', (result, expected) => {
    expect(describeEvent({ type: 'family:result', result })).toBe(expected.join('\n'))
  })

  it.each(NOTICE_ROWS)('통지 $kind', (notice, expected) => {
    expect(describeEvent({ type: 'family:notice', notice })).toBe(expected.join('\n'))
  })
})

describe('패거리 대화 시작', () => {
  it('가입은 목록을 20칸 두 열로 그리고 두 줄로 묻는다 (command11.c:537-543)', () => {
    const event: ServerEvent = {
      type: 'family:composing',
      step: 'join',
      families: [
        { name: '낭인', boss: 'Bob', bossOnline: true },
        { name: '사악파', boss: null, bossOnline: false },
      ],
    }
    expect(linesOf(event)).toEqual([
      '다음과 같은 패거리가 있습니다.',
      '',
      '패거리이름            두목 이름           ',
      '',
      '낭인                  Bob                 ',
      '사악파                *해체*              ',
      '',
      FAMILY_TEXT.joinAskWhich,
      FAMILY_TEXT.joinAskName,
    ])
  })

  it('탈퇴는 확인 질문만 그린다 (command11.c:700)', () => {
    expect(describeEvent({ type: 'family:composing', step: 'leave' })).toBe(
      FAMILY_TEXT.leaveConfirm,
    )
  })
})

describe('패거리누구', () => {
  it('패거리원과 신청자를 14칸으로 그린다 (command11.c:823-843)', () => {
    const people = [
      { name: '철수', applicant: false },
      { name: 'Bob', applicant: true },
    ]
    expect(online(people)).toEqual([
      FAMILY_TEXT.whoMemberHeader('낭인'),
      '',
      '   철수          (-)Bob           ',
      '',
      '총 2명의 패거리원들이 이용중입니다.',
    ])
  })

  it('신청자에게는 신청 중 머리를 보인다 (command11.c:820)', () => {
    expect(online([], 'applicant')).toEqual([
      FAMILY_TEXT.whoApplicantHeader('낭인'),
      '',
      '',
      FAMILY_TEXT.whoTotal(0),
    ])
  })

  it.each([
    ['member', FAMILY_TEXT.whoisMember('영희', '낭인')],
    ['applicant', FAMILY_TEXT.whoisApplicant('영희', '낭인')],
  ] as const)('다른 사람의 소속 %s', (status, expected) => {
    expect(listing({ kind: 'whois', name: '영희', family: '낭인', status })).toEqual([expected])
  })
})

describe('패거리원', () => {
  it('직업 앞 4바이트와 15칸 이름을 그린다 (command12.c:326-333)', () => {
    const members = [
      { name: '철수', class: 4 },
      { name: 'Bob', class: 0 },
    ]
    expect(roster(members)).toEqual([
      FAMILY_TEXT.rosterHeader('낭인'),
      '[검사]  철수             [제작]  Bob              ',
      '총 2명의 사람들이 가입되어 있습니다.',
    ])
  })
})

// 이름을 자르지 않는 `%-14s`·`%-15s` — 넘치면 칸만 밀린다.
it('폭을 넘는 이름을 자르지 않는다', () => {
  const name = '가나다라마바사아'
  expect(online([{ name, applicant: false }])[2]).toBe(`   ${name}`)
  expect(roster([{ name, class: 4 }])[1]).toBe(`[검사]  ${name}  `)
})

describe.each([
  [0, []],
  [1, [1]],
  [3, [3]],
  [4, [3, 1]],
])('%i명이면 세 명마다 줄을 바꾼다', (count, perLine) => {
  const names = Array.from({ length: count }, (_, i) => `이름${String(i)}`)
  const countNames = (line: string): number => line.split('이름').length - 1

  it('패거리누구', () => {
    const lines = online(names.map((name) => ({ name, applicant: false })))
    expect(lines.slice(2, -2).map(countNames)).toEqual(perLine)
  })

  it('패거리원', () => {
    const lines = roster(names.map((name) => ({ name, class: 4 })))
    expect(lines.slice(1, -1).map(countNames)).toEqual(perLine)
  })
})

describe('모든패거리', () => {
  it('목록을 14칸 두 열로 그리고 해체한 패거리도 센다 (command11.c:858-864)', () => {
    const families = [
      { name: '낭인', boss: '철수' },
      { name: '가나다라마바사', boss: null },
    ]
    expect(listing({ kind: 'all', families })).toEqual([
      '다음과 같은 패거리가 있습니다.',
      '패거리이름     두목이름       ',
      '-'.repeat(44),
      '낭인           철수           ',
      '가나다라마바사 *해체*         ',
      '',
      '총 2 개의 패거리가 활동중에 있습니다.',
    ])
  })
})

it('패거리 이벤트가 아니면 undefined', () => {
  expect(describeFamilyEvent({ type: 'group:followed', previousLeader: null, leader: null })).toBe(
    undefined,
  )
})
