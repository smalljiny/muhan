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
// command11.c·command12.c의 printf 형식을 옮긴 리터럴과 대조한다. 폭은 EUC-KR 바이트(한글 2칸)다. 사람이나 패거리가
// 있는 목록은 표로 그린다(group-family-log-tables 스펙 §3.1). 줄이 없는지는 gameLogRows.table.test.ts가, 표의 글은
// peopleTable.test.ts가 본다.

const linesOf = (event: ServerEvent): string[] => (describeEvent(event) ?? '').split('\n')

const listing = (view: FamilyListingView): string[] => linesOf({ type: 'family:listing', view })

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

// 빈 목록은 표가 아니라 전과 같은 글이다. 끝 공백까지 고정한다.
describe('빈 목록', () => {
  it('가입은 열 머리와 질문 두 줄을 쓴다 (command11.c:537-543)', () => {
    expect(linesOf({ type: 'family:composing', step: 'join', families: [] })).toEqual([
      '다음과 같은 패거리가 있습니다.',
      '',
      '패거리이름            두목 이름           ',
      '',
      '',
      '당신은 어떤 패거리에 가입을 원하십니까? ',
      '패거리의 이름을 입력해 주십시요.  ',
    ])
  })

  it.each([
    ['member', '당신은 [낭인] 패거리에 소속되어 있습니다.'],
    ['applicant', '당신은 [낭인] 패거리에 가입을 신청중입니다.'],
  ] as const)('패거리누구 %s (command11.c:820-843)', (status, header) => {
    expect(listing({ kind: 'online', family: '낭인', status, people: [] })).toEqual([
      header,
      '',
      '',
      '총 0명의 패거리원들이 이용중입니다.',
    ])
  })

  it('패거리원 (command12.c:326-333)', () => {
    expect(listing({ kind: 'roster', family: '낭인', members: [] })).toEqual([
      '당신은 [낭인] 패거리에 가입되어 있습니다.',
      '총 0명의 사람들이 가입되어 있습니다.',
    ])
  })

  it('모든패거리 (command11.c:858-864)', () => {
    expect(listing({ kind: 'all', families: [] })).toEqual([
      '다음과 같은 패거리가 있습니다.',
      '패거리이름     두목이름       ',
      '-'.repeat(44),
      '',
      '총 0 개의 패거리가 활동중에 있습니다.',
    ])
  })
})

it('탈퇴는 확인 질문만 그린다 (command11.c:700)', () => {
  expect(describeEvent({ type: 'family:composing', step: 'leave' })).toBe(
    '당신은 지금 현재의 패거리를 탈퇴하실 생각입니까? (예/아니오) ',
  )
})

it.each([
  ['member', '영희님은 [낭인] 패거리에 속해있습니다.'],
  ['applicant', '영희님은 [낭인] 패거리에 가입을 신청중입니다.'],
] as const)('다른 사람의 소속 %s', (status, expected) => {
  expect(listing({ kind: 'whois', name: '영희', family: '낭인', status })).toEqual([expected])
})

it('패거리 이벤트가 아니면 undefined', () => {
  expect(describeFamilyEvent({ type: 'group:followed', previousLeader: null, leader: null })).toBe(
    undefined,
  )
})
