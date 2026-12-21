// 엿봐·훔쳐 입력란 해석 표 테스트(기준 문서 엿봐·훔쳐 입력란·표시) — 원본 command4.c peek(:940-1028)·
// command6.c steal(:723-884)에서 직업 검사보다 앞서는 인자 부족과 와이어가 받지 못하는 서수만 로컬 거부하고,
// 나머지는 와이어 명령으로 보낸다. 서수는 이름 뒤 숫자 조각이다(`주정뱅이 2 엿봐`).
import { clientCommandSchema, COMMAND_ORDINAL_MAX, type ClientCommand } from 'shared/protocol'
import { describe, expect, it } from 'vitest'

import { interpretCommandLine } from './interpretCommandLine.js'
import { interpretPeekStealCommand, PEEK_STEAL_LOCAL_REJECT } from './interpretPeekStealCommand.js'
import { tokenizeCommandLine } from './tokenizeCommandLine.js'

/** 입력란 진입점 결과가 정확히 이 명령이고 와이어 스키마도 통과한다. */
function expectCommand(line: string, expected: ClientCommand): void {
  const result = interpretCommandLine(line)
  expect(result).toStrictEqual({ kind: 'command', command: expected })
  if (result.kind === 'command') {
    expect(clientCommandSchema.safeParse(result.command).success).toBe(true)
  }
}

function expectReject(line: string, message: string): void {
  expect(interpretCommandLine(line)).toStrictEqual({ kind: 'reject', message })
}

const LONG_NAME = '가'.repeat(40)
const CUT_NAME = '가'.repeat(32)

describe('PEEK_STEAL_LOCAL_REJECT — 원본 문구', () => {
  it('문구 표가 원본 리터럴과 같다', () => {
    expect(PEEK_STEAL_LOCAL_REJECT).toStrictEqual({
      // command4.c:955
      peekNoTarget: '누구의 소지품을 보려구요?',
      // command4.c:980
      peekNoSuchPerson: '그런 사람 없어요!',
      // command6.c:738
      stealNoItem: '무엇을 훔치려구요?',
      // command6.c:743
      stealNoVictim: '누구한테서 훔치려구요?',
      // command6.c:781
      stealNotHere: '그런건 여기 없습니다.',
    })
  })
})

describe('interpretPeekStealCommand — 엿봐', () => {
  it('인자가 없으면 "누구의 소지품을 보려구요?"로 거부한다', () => {
    // command4.c:955
    expectReject('엿봐', '누구의 소지품을 보려구요?')
  })

  it.each([0, -1, COMMAND_ORDINAL_MAX + 1])('대상 서수 %i는 "그런 사람 없어요!"', (n) => {
    // command4.c:980
    expectReject(`주정뱅이 ${n} 엿봐`, '그런 사람 없어요!')
  })

  it.each<[string, ClientCommand]>([
    // command4.c:971-972
    ['주정뱅이 엿봐', { type: 'world:peek', target: '주정뱅이' }],
    ['주정뱅이 1 엿봐', { type: 'world:peek', target: '주정뱅이' }],
    ['주정뱅이 2 엿봐', { type: 'world:peek', target: '주정뱅이', ordinal: 2 }],
    // 둘째 이후 인자는 버린다
    ['주정뱅이 철수 엿봐', { type: 'world:peek', target: '주정뱅이' }],
    [`${LONG_NAME} 엿봐`, { type: 'world:peek', target: CUT_NAME }],
    ['모두 엿봐', { type: 'world:peek', target: '모두' }],
  ])('%s → %j', (line, expected) => {
    expectCommand(line, expected)
  })
})

describe('interpretPeekStealCommand — 훔쳐', () => {
  it('인자가 없으면 "무엇을 훔치려구요?"로 거부한다', () => {
    // command6.c:738
    expectReject('훔쳐', '무엇을 훔치려구요?')
  })

  it('대상 인자가 없으면 "누구한테서 훔치려구요?"로 거부한다', () => {
    // command6.c:743
    expectReject('소주 훔쳐', '누구한테서 훔치려구요?')
    expectReject('소주 2 훔쳐', '누구한테서 훔치려구요?')
  })

  it.each([0, -1, COMMAND_ORDINAL_MAX + 1])('대상 서수 %i는 "그런건 여기 없습니다."', (n) => {
    // command6.c:781
    expectReject(`소주 주정뱅이 ${n} 훔쳐`, '그런건 여기 없습니다.')
  })

  it.each([0, -1, COMMAND_ORDINAL_MAX + 1])('물건 서수 %i는 "그런건 여기 없습니다."', (n) => {
    // command6.c:823 — 원본은 대상 대명사 문구지만 클라이언트가 대상을 모른다(기준 문서 엿봐·훔쳐 입력란·표시)
    expectReject(`소주 ${n} 주정뱅이 훔쳐`, '그런건 여기 없습니다.')
  })

  it.each<[string, ClientCommand]>([
    // command6.c:772-773·:819-820
    ['소주 주정뱅이 훔쳐', { type: 'world:steal', target: '소주', victim: '주정뱅이' }],
    ['소주 1 주정뱅이 1 훔쳐', { type: 'world:steal', target: '소주', victim: '주정뱅이' }],
    [
      '소주 2 주정뱅이 3 훔쳐',
      { type: 'world:steal', target: '소주', ordinal: 2, victim: '주정뱅이', victimOrdinal: 3 },
    ],
    // 셋째 이후 인자는 버린다
    ['소주 주정뱅이 철수 훔쳐', { type: 'world:steal', target: '소주', victim: '주정뱅이' }],
    [`${LONG_NAME} ${LONG_NAME} 훔쳐`, { type: 'world:steal', target: CUT_NAME, victim: CUT_NAME }],
    // 원본 steal에는 전체 지목이 없어 이름 그대로 보낸다
    ['모두 주정뱅이 훔쳐', { type: 'world:steal', target: '모두', victim: '주정뱅이' }],
    ['모든소주 주정뱅이 훔쳐', { type: 'world:steal', target: '모든소주', victim: '주정뱅이' }],
  ])('%s → %j', (line, expected) => {
    expectCommand(line, expected)
  })
})

describe('interpretPeekStealCommand — 진입점 경유', () => {
  it.each<['peek' | 'steal', string]>([
    ['peek', '주정뱅이 2 엿봐'],
    ['peek', '엿봐'],
    ['steal', '소주 주정뱅이 훔쳐'],
    ['steal', '소주 훔쳐'],
  ])(
    '%s 핸들러 직접 호출과 interpretCommandLine 결과가 같고 passthrough가 아니다',
    (verb, line) => {
      const viaEntry = interpretCommandLine(line)
      expect(viaEntry.kind).not.toBe('passthrough')
      expect(interpretPeekStealCommand(verb, tokenizeCommandLine(line))).toStrictEqual(viaEntry)
    },
  )
})
