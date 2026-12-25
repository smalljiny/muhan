import { describe, it, expect } from 'vitest'
import type { TalkEntry } from 'shared'
import { MTALKS, MTLKAG } from '../world/hexFlags.js'
import { flagsHex, makeCreature } from '../world/roomFixtures.testutil.js'
import { judgeTalk, matchKeyword, type TalkOutcome } from './judgeTalk.js'

/**
 * 대화 순수 판정 표 테스트 — 원본 `talk`(command8.c:798-872)의 갈래와 순서를 행마다 고정한다
 * (monster-keyword-talk §1.1.1·§3.11). 행 이름의 `// command8.c:<줄>`이 원본 줄 번호다.
 */

const entry = (key: string, response: string): TalkEntry => ({ key, response, action: null })

const HELLO = entry('안녕', '반갑네.')
const FIRST = entry('검', '첫째 대답')
const SECOND = entry('검', '둘째 대답')
/** 원본 파일의 `누가?` 키 줄은 적재 때 `누가`로 잘린다(D5). */
const WHO = entry('누가', '내가 그랬네.')
const ENTRIES = [HELLO, FIRST, SECOND, WHO]

const BASE_TALK = '어서 오게.'

interface Row {
  readonly name: string
  readonly bits: readonly number[]
  readonly talk?: string
  readonly keyword: string | null
  readonly entries?: readonly TalkEntry[]
  readonly expected: TalkOutcome
}

const said = (hostile: boolean): TalkOutcome => ({ kind: 'base', text: BASE_TALK, hostile })
const stare = (hostile: boolean): TalkOutcome => ({ kind: 'base', text: null, hostile })

const ROWS: readonly Row[] = [
  {
    name: 'K4a 키워드 없음 → 기본 대화 // command8.c:826-836',
    bits: [MTALKS],
    talk: BASE_TALK,
    keyword: null,
    entries: ENTRIES,
    expected: said(false),
  },
  {
    name: 'K4a MTALKS 없음 → 일치하는 키워드가 있어도 기본 대화 // command8.c:826-836',
    bits: [],
    talk: BASE_TALK,
    keyword: '안녕',
    entries: ENTRIES,
    expected: said(false),
  },
  {
    name: 'K4b 기본 문구가 빈 문자열 → 멍하니 바라봄 // command8.c:837-839',
    bits: [],
    talk: '',
    keyword: null,
    expected: stare(false),
  },
  {
    name: 'K4b 기본 문구 필드 없음 → 멍하니 바라봄 // command8.c:837-839',
    bits: [],
    keyword: null,
    expected: stare(false),
  },
  {
    name: 'K4c MTLKAG + 기본 문구 → 적대 // command8.c:840-841',
    bits: [MTLKAG],
    talk: BASE_TALK,
    keyword: null,
    expected: said(true),
  },
  {
    name: 'K4c MTLKAG + 빈 문구 → 적대 // command8.c:840-841',
    bits: [MTLKAG],
    talk: '',
    keyword: '안녕',
    expected: stare(true),
  },
  {
    name: 'K5 자원에 파일 없음 → 무응답 // command8.c:845-847',
    bits: [MTALKS],
    talk: BASE_TALK,
    keyword: '안녕',
    expected: { kind: 'silent' },
  },
  {
    name: 'K5 빈 목록 → 무응답 // command8.c:845-847',
    bits: [MTALKS],
    talk: BASE_TALK,
    keyword: '안녕',
    entries: [],
    expected: { kind: 'silent' },
  },
  {
    name: 'K5 MTLKAG여도 적대 없이 무응답 // command8.c:845-847',
    bits: [MTALKS, MTLKAG],
    keyword: '안녕',
    expected: { kind: 'silent' },
  },
  {
    name: 'K7 일치 → 그 항목 // command8.c:852-862',
    bits: [MTALKS],
    keyword: '안녕',
    entries: ENTRIES,
    expected: { kind: 'reply', entry: HELLO },
  },
  {
    name: 'K7 같은 키가 둘이면 첫째 // command8.c:852-862',
    bits: [MTALKS],
    keyword: '검',
    entries: ENTRIES,
    expected: { kind: 'reply', entry: FIRST },
  },
  {
    name: 'K7 `누가?` 키 줄에 `누가` 입력 → 일치 // command8.c:852-862',
    bits: [MTALKS],
    keyword: '누가',
    entries: ENTRIES,
    expected: { kind: 'reply', entry: WHO },
  },
  {
    name: 'K7 MTLKAG여도 일치 갈래는 적대를 싣지 않음 // command8.c:852-862',
    bits: [MTALKS, MTLKAG],
    keyword: '안녕',
    entries: ENTRIES,
    expected: { kind: 'reply', entry: HELLO },
  },
  {
    name: 'K8 불일치 → 으쓱 // command8.c:865',
    bits: [MTALKS],
    keyword: '방패',
    entries: ENTRIES,
    expected: { kind: 'shrug', hostile: false },
  },
  {
    name: 'K8 접두만 같으면 불일치 // command8.c:854·865',
    bits: [MTALKS],
    keyword: '안',
    entries: ENTRIES,
    expected: { kind: 'shrug', hostile: false },
  },
  {
    name: 'K8 `누가?` 입력은 잘린 키와 불일치 // command8.c:854·865',
    bits: [MTALKS],
    keyword: '누가?',
    entries: ENTRIES,
    expected: { kind: 'shrug', hostile: false },
  },
  {
    name: 'K8 MTLKAG → 으쓱하고 적대 // command8.c:865-867',
    bits: [MTALKS, MTLKAG],
    keyword: '방패',
    entries: ENTRIES,
    expected: { kind: 'shrug', hostile: true },
  },
]

describe('judgeTalk — 원본 줄 번호 대조', () => {
  it.each(ROWS)('$name', ({ bits, talk, keyword, entries, expected }) => {
    const creature = makeCreature('mon-1', '포졸', {
      flags: flagsHex(...bits),
      ...(talk === undefined ? {} : { talk }),
    })
    const before = structuredClone({ creature, entries })

    expect(judgeTalk({ creature, keyword, entries })).toEqual(expected)
    expect({ creature, entries }).toEqual(before)
  })
})

describe('matchKeyword', () => {
  it('일치한 항목을 복사하지 않고 참조 그대로 돌려준다', () => {
    expect(matchKeyword(ENTRIES, '검')).toBe(FIRST)
  })

  it('영문 대소문자를 구분하고 공백을 다듬지 않는다', () => {
    expect(matchKeyword([entry('Key', '열쇠')], 'key')).toBeUndefined()
    expect(matchKeyword(ENTRIES, '검 ')).toBeUndefined()
  })
})
