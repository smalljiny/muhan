import { MARRIAGE_AGE, ageFromPlayedSeconds } from 'shared'
import { describe, expect, it } from 'vitest'
import { setFlag } from '../world/door.js'
import { F_SET, PBLIND, PDINVI, PDMINV, PHIDDN, PINVIS } from '../world/hexFlags.js'
import { RMARRI, RONMAR } from '../world/roomFlags.js'
import {
  isMarried,
  judgeDivorce,
  judgeMarriageSay,
  judgeMarry,
  type DivorceInput,
  type MarriagePerson,
  type MarryInput,
} from './marriageRules.js'

/** 결혼·이혼·사랑말 판정 — 원본 줄 번호 대조(marriage-commands 스펙 §1.1). */

const NO_FLAGS = '0000000000000000'
const SEVEN_DAYS = 7 * 86400

const roomWith = (bit: number): number[] => {
  const flags = [0, 0, 0, 0, 0, 0, 0, 0]
  setFlag(flags, bit)
  return flags
}

const person = (over: Partial<MarriagePerson> = {}): MarriagePerson => ({
  id: 'me',
  age: MARRIAGE_AGE,
  male: true,
  married: false,
  flags: NO_FLAGS,
  ...over,
})

const actor = person()
const woman = person({ id: 'her', male: false })

const found = (who: MarriagePerson, proposalTo?: string): MarryInput['target'] => ({
  kind: 'found',
  person: who,
  proposalTo,
})

/** 아무 판정에도 걸리지 않는 입력(M11 청혼). */
const marry = (over: Partial<MarryInput> = {}): MarryInput => ({
  roomFlags: roomWith(RMARRI),
  actor,
  actorProposalTo: undefined,
  target: found(woman),
  ...over,
})

const rejected = (reason: string) => ({ kind: 'rejected', reason })

describe('judgeMarry 원본 대조', () => {
  it.each<[string, MarryInput, unknown]>([
    ['M1 command11.c:1129', marry({ roomFlags: roomWith(RONMAR) }), rejected('notWeddingHall')],
    [
      'M2 command11.c:1134',
      marry({ actor: person({ age: MARRIAGE_AGE - 1 }) }),
      rejected('tooYoung'),
    ],
    ['M3 command11.c:1138', marry({ actorProposalTo: 'her' }), { kind: 'proposalCancelled' }],
    [
      'M4 command11.c:1143',
      marry({ actor: person({ married: true }) }),
      rejected('alreadyMarried'),
    ],
    ['M5 command11.c:1148', marry({ target: { kind: 'empty' } }), rejected('noTarget')],
    ['M6 command11.c:1153', marry({ target: { kind: 'missing' } }), rejected('notFound')],
    ['M7 command11.c:1160', marry({ target: found(person({ id: 'him' })) }), rejected('bothMale')],
    [
      'M8 command11.c:1164',
      marry({ actor: person({ male: false }), target: found(woman) }),
      rejected('bothFemale'),
    ],
    [
      'M9 command11.c:1169',
      marry({ target: found({ ...woman, age: MARRIAGE_AGE - 1 }) }),
      rejected('targetTooYoung'),
    ],
    [
      'M10 command11.c:1173',
      marry({ target: found({ ...woman, married: true }) }),
      rejected('targetMarried'),
    ],
    ['M11 command11.c:1178', marry(), { kind: 'proposed' }],
    ['M12 command11.c:1201', marry({ target: found(woman, 'me') }), { kind: 'accepted' }],
    ['M13 command11.c:1221', marry({ target: found(woman, 'other') }), rejected('targetEngaged')],
  ])('%s', (_row, input, expected) => {
    expect(judgeMarry(input)).toEqual(expected)
  })
})

describe('judgeMarry 우선순위', () => {
  // 뒤쪽 조건을 모두 어긴 입력에서 앞 조건을 하나씩 풀어 순서를 고정한다.
  const minor = MARRIAGE_AGE - 1
  const badTarget = person({ id: 'him', age: minor, married: true, flags: F_SET(NO_FLAGS, PDMINV) })

  it.each<[string, MarryInput, unknown]>([
    [
      '방이 나이보다 먼저',
      marry({ roomFlags: [], actor: person({ age: minor, married: true }), actorProposalTo: 'x' }),
      rejected('notWeddingHall'),
    ],
    [
      '나이가 청혼 취소보다 먼저',
      marry({ actor: person({ age: minor, married: true }), actorProposalTo: 'x' }),
      rejected('tooYoung'),
    ],
    [
      'M3이 M4·M5보다 먼저',
      marry({
        actor: person({ married: true }),
        actorProposalTo: 'x',
        target: { kind: 'empty' },
      }),
      { kind: 'proposalCancelled' },
    ],
    [
      'M4가 M5보다 먼저',
      marry({ actor: person({ married: true }), target: { kind: 'empty' } }),
      rejected('alreadyMarried'),
    ],
    ['M6이 M7보다 먼저', marry({ target: found(badTarget) }), rejected('notFound')],
    [
      'M7이 M9보다 먼저',
      marry({ target: found({ ...badTarget, flags: NO_FLAGS }) }),
      rejected('bothMale'),
    ],
    [
      'M9가 M10보다 먼저',
      marry({ target: found({ ...woman, age: minor, married: true }, 'me') }),
      rejected('targetTooYoung'),
    ],
    [
      'M10이 M12보다 먼저',
      marry({ target: found({ ...woman, married: true }, 'me') }),
      rejected('targetMarried'),
    ],
  ])('%s', (_name, input, expected) => {
    expect(judgeMarry(input)).toEqual(expected)
  })
})

describe('judgeMarry 경계', () => {
  it.each([
    [SEVEN_DAYS - 1, rejected('tooYoung'), rejected('targetTooYoung')],
    [SEVEN_DAYS, { kind: 'proposed' }, { kind: 'proposed' }],
  ])('접속 %i초의 나이 — 본인과 대상', (seconds, own, other) => {
    const age = ageFromPlayedSeconds(seconds)
    expect(judgeMarry(marry({ actor: person({ age }) }))).toEqual(own)
    expect(judgeMarry(marry({ target: found({ ...woman, age }) }))).toEqual(other)
  })

  it('자기 자신을 지목하면 성별 판정에 걸린다', () => {
    const self = person({ male: false })
    expect(judgeMarry(marry({ target: found(actor) }))).toEqual(rejected('bothMale'))
    expect(judgeMarry(marry({ actor: self, target: found(self) }))).toEqual(rejected('bothFemale'))
  })

  it('여자가 남자에게 청혼할 수 있다', () => {
    expect(judgeMarry(marry({ actor: woman, target: found(actor) }))).toEqual({ kind: 'proposed' })
  })

  it.each<[string, string, string, unknown]>([
    ['대상 PDMINV', NO_FLAGS, F_SET(NO_FLAGS, PDMINV), rejected('notFound')],
    [
      '대상 PDMINV는 PDINVI로도 못 찾는다',
      F_SET(NO_FLAGS, PDINVI),
      F_SET(NO_FLAGS, PDMINV),
      rejected('notFound'),
    ],
    ['본인 PBLIND', F_SET(NO_FLAGS, PBLIND), NO_FLAGS, rejected('notFound')],
    ['대상 PINVIS', NO_FLAGS, F_SET(NO_FLAGS, PINVIS), rejected('notFound')],
    [
      '대상 PINVIS이고 본인 PDINVI',
      F_SET(NO_FLAGS, PDINVI),
      F_SET(NO_FLAGS, PINVIS),
      { kind: 'proposed' },
    ],
    ['은신한 대상은 찾는다', NO_FLAGS, F_SET(NO_FLAGS, PHIDDN), { kind: 'proposed' }],
  ])('M6 가시성 — %s', (_name, mine, theirs, expected) => {
    const input = marry({
      actor: person({ flags: mine }),
      target: found({ ...woman, flags: theirs }),
    })
    expect(judgeMarry(input)).toEqual(expected)
  })
})

describe('judgeDivorce', () => {
  const live = (mutual: boolean, divorceRequested: boolean) =>
    ({ kind: 'live', mutual, divorceRequested }) as const
  const absent = (lookup: 'unknown' | 'exists' | 'gone') => ({ kind: 'absent', lookup }) as const
  const single = (proposing: boolean): DivorceInput => ({ married: false, proposing })
  const wed = (
    spouse: Extract<DivorceInput, { married: true }>['spouse'],
    divorceRequested = false,
  ): DivorceInput => ({ married: true, divorceRequested, spouse })

  it.each<[string, DivorceInput, unknown]>([
    ['V1 command11.c:1289', single(true), { kind: 'proposalCancelled' }],
    ['V2 command11.c:1294', single(false), rejected('notMarried')],
    ['V3 command11.c:1298', wed(live(true, false), true), { kind: 'divorceCancelled' }],
    ['V4 command11.c:1304', wed(absent('gone')), { kind: 'spouseGone' }],
    ['V5 command11.c:1313', wed(absent('exists')), rejected('spouseOffline')],
    ['V6 command11.c:1318', wed(live(true, false)), { kind: 'divorceRequested' }],
    ['V7 command11.c:1325', wed(live(true, true)), { kind: 'divorced' }],
  ])('%s', (_row, input, expected) => {
    expect(judgeDivorce(input)).toEqual(expected)
  })

  it('V3이 V4·조회·V7보다 먼저다', () => {
    for (const spouse of [absent('gone'), absent('unknown'), live(true, true), live(false, true)]) {
      expect(judgeDivorce(wed(spouse, true))).toEqual({ kind: 'divorceCancelled' })
    }
  })

  it('배우자가 접속해 있지 않고 존재 여부를 모르면 조회를 요청한다', () => {
    expect(judgeDivorce(wed(absent('unknown')))).toEqual({ kind: 'lookup' })
  })

  it('접속한 배우자가 나를 배우자로 보지 않으면 이혼 신청 여부와 무관하게 V4다(D6)', () => {
    expect(judgeDivorce(wed(live(false, false)))).toEqual({ kind: 'spouseGone' })
    expect(judgeDivorce(wed(live(false, true)))).toEqual({ kind: 'spouseGone' })
  })
})

describe('judgeMarriageSay', () => {
  const say = { married: true, spouseLive: true, text: '안녕' }

  it.each([
    ['S1 command11.c:1246', { ...say, married: false }, rejected('notMarried')],
    ['S2 command11.c:1251', { ...say, spouseLive: false }, rejected('spouseAway')],
    ['S3 command11.c:1258', { ...say, text: '' }, rejected('sayEmpty')],
    ['모두 통과하면 전달한다', say, { kind: 'said' }],
    [
      'S1이 S2·S3보다 먼저',
      { married: false, spouseLive: false, text: '' },
      rejected('notMarried'),
    ],
    ['S2가 S3보다 먼저', { ...say, spouseLive: false, text: '' }, rejected('spouseAway')],
  ])('%s', (_row, input, expected) => {
    expect(judgeMarriageSay(input)).toEqual(expected)
  })
})

describe('isMarried', () => {
  it('배우자 이름이 문자열일 때만 기혼이다', () => {
    expect(isMarried({ spouseName: '영희' })).toBe(true)
    expect(isMarried({ spouseName: null })).toBe(false)
    expect(isMarried({ spouseName: undefined })).toBe(false)
    expect(isMarried({})).toBe(false)
  })

  it('spouseName을 string으로 좁힌다', () => {
    const character: { name: string; spouseName?: string | null } = {
      name: '철수',
      spouseName: '영희',
    }
    const spouse: string = isMarried(character) ? character.spouseName : ''
    expect(spouse).toBe('영희')
  })
})
