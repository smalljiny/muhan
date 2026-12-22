import { describe, it, expect } from 'vitest'
import { MARRIAGE_TEXT } from './marriageText.js'

/**
 * 결혼·이혼·사랑말 원문 문구 표(marriage-commands 스펙 §3.6). 기대값은 원본(iconv -f euc-kr)을 그대로 적는다 —
 * `그사람은`, `결혼신청`/`결혼을 신청`, `준비중`처럼 띄어쓰기가 흔들리는 곳도 원문이다.
 */

const FIXED: readonly [source: string, key: string, actual: string, expected: string][] = [
  [
    'command11.c:1130',
    'notWeddingHall',
    MARRIAGE_TEXT.notWeddingHall,
    '이곳은 결혼식장이 아닙니다.',
  ],
  [
    'command11.c:1135',
    'tooYoung',
    MARRIAGE_TEXT.tooYoung,
    '당신은 결혼할 수 있는 나이가 아닙니다.',
  ],
  [
    'command11.c:1139·1290',
    'proposalCancelled',
    MARRIAGE_TEXT.proposalCancelled,
    '결혼 신청을 취소합니다.',
  ],
  ['command11.c:1144', 'alreadyMarried', MARRIAGE_TEXT.alreadyMarried, '당신은 이미 결혼했잖아요!'],
  ['command11.c:1149', 'noTarget', MARRIAGE_TEXT.noTarget, '누구와 결혼을 하시려고요?'],
  ['command11.c:1156', 'notFound', MARRIAGE_TEXT.notFound, '그런 사람을 찾을 수가 없군요.'],
  ['command11.c:1161', 'bothMale', MARRIAGE_TEXT.bothMale, '남자끼리 결혼하시려고요?'],
  ['command11.c:1165', 'bothFemale', MARRIAGE_TEXT.bothFemale, '여자끼리 결혼하시려고요?'],
  [
    'command11.c:1170',
    'targetTooYoung',
    MARRIAGE_TEXT.targetTooYoung,
    '그사람은 아직 결혼할 나이가 되지 않았습니다.',
  ],
  [
    'command11.c:1174',
    'targetMarried',
    MARRIAGE_TEXT.targetMarried,
    '그사람은 이미 결혼한 사람입니다.',
  ],
  [
    'command11.c:1223',
    'targetEngaged',
    MARRIAGE_TEXT.targetEngaged,
    '그사람은 다른 사람과 결혼을 준비중입니다.',
  ],
  ['command11.c:1247·1295', 'notMarried', MARRIAGE_TEXT.notMarried, '당신은 결혼하지 않았습니다.'],
  [
    'command11.c:1254',
    'spouseAway',
    MARRIAGE_TEXT.spouseAway,
    '당신의 배우자는 지금 이용중이 아닙니다.',
  ],
  ['command11.c:1261', 'sayEmpty', MARRIAGE_TEXT.sayEmpty, '무슨 말을 전하시려고요?'],
  [
    'command11.c:1299',
    'divorceCancelled',
    MARRIAGE_TEXT.divorceCancelled,
    '이혼 신청을 취소합니다.',
  ],
  [
    'command11.c:1309',
    'spouseGone',
    MARRIAGE_TEXT.spouseGone,
    '당신의 배우자는 존재하지 않습니다.',
  ],
  [
    'command11.c:1314',
    'spouseOffline',
    MARRIAGE_TEXT.spouseOffline,
    '당신의 배우자가 현재 접속중이지 않습니다.',
  ],
  [
    'command11.c:1319',
    'divorceRequested',
    MARRIAGE_TEXT.divorceRequested,
    '당신은 당신의 배우자에게 이혼신청을 하였습니다.',
  ],
]

const BY_NAME: readonly [
  source: string,
  key: string,
  format: (name: string) => string,
  expected: string,
][] = [
  [
    'command11.c:1179',
    'proposed',
    MARRIAGE_TEXT.proposed,
    '당신은 가람님에게 결혼을 신청하였습니다.',
  ],
  [
    'command11.c:1188-1189',
    'proposalReceived',
    MARRIAGE_TEXT.proposalReceived,
    '가람님이 당신에게 결혼을 신청합니다.',
  ],
  [
    'command11.c:1204',
    'accepted',
    MARRIAGE_TEXT.accepted,
    '당신은 가람님의 결혼신청을 받아들입니다.',
  ],
  [
    'command11.c:1205-1206',
    'proposalAccepted',
    MARRIAGE_TEXT.proposalAccepted,
    '가람님이 당신의 결혼신청을 받아들였습니다.',
  ],
  [
    'command11.c:1321-1322',
    'divorceReceived',
    MARRIAGE_TEXT.divorceReceived,
    '가람님이 당신에게 이혼신청을 하였습니다.',
  ],
  [
    'command11.c:1326',
    'divorced',
    MARRIAGE_TEXT.divorced,
    '당신은 가람님의 이혼신청을 받아들입니다.',
  ],
  [
    'command11.c:1327-1328',
    'divorceAccepted',
    MARRIAGE_TEXT.divorceAccepted,
    '가람님이 당신의 이혼신청을 받아들였습니다.',
  ],
]

const BY_PAIR: readonly [
  source: string,
  key: string,
  format: (first: string, second: string) => string,
  args: readonly [string, string],
  expected: string,
][] = [
  [
    'command11.c:1214',
    'marriedNotice',
    MARRIAGE_TEXT.marriedNotice,
    ['가람', '나래'],
    '### 가람님과 나래님이 결혼을 하였습니다.',
  ],
  [
    'command11.c:1335-1336',
    'divorcedNotice',
    MARRIAGE_TEXT.divorcedNotice,
    ['가람', '나래'],
    '### 가람님과 나래님이 이혼을 하였습니다.',
  ],
  [
    'command11.c:1265',
    'saidSent',
    MARRIAGE_TEXT.saidSent,
    ['가람님', '사랑해'],
    '당신은 가람님에게 "사랑해"라고 이야기합니다.',
  ],
  [
    'command11.c:1271',
    'saidReceived',
    MARRIAGE_TEXT.saidReceived,
    ['누군가', '사랑해'],
    '누군가이(가) 당신에게 "사랑해"라고 이야기합니다.',
  ],
  [
    'command2.c:179·241',
    'spouseLine',
    MARRIAGE_TEXT.spouseLine,
    ['그녀', '가람'],
    '그녀는 가람님과 결혼한 기혼자입니다.',
  ],
]

describe('MARRIAGE_TEXT', () => {
  it.each(FIXED)('%s %s 문구가 원문과 같다', (_source, _key, actual, expected) => {
    expect(actual).toBe(expected)
  })

  it.each(BY_NAME)('%s %s 문구가 원문과 같다', (_source, _key, format, expected) => {
    expect(format('가람')).toBe(expected)
  })

  it.each(BY_PAIR)('%s %s 문구가 원문과 같다', (_source, _key, format, args, expected) => {
    expect(format(...args)).toBe(expected)
  })

  it('키 집합이 위 표와 정확히 같다', () => {
    const covered = [...FIXED, ...BY_NAME, ...BY_PAIR].map(([, key]) => key)
    expect(Object.keys(MARRIAGE_TEXT).sort()).toEqual(covered.sort())
  })
})
