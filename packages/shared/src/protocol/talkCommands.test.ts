import { describe, it, expect } from 'vitest'
import { talkAskCommandSchema, TALK_TEXT } from './talkCommands.js'

/** 대화 명령 스키마와 원문 문구 표(monster-keyword-talk Story 3, 스펙 §3.6). */

const ASK = { type: 'talk:ask', target: '포졸' }
const parses = (value: unknown) => talkAskCommandSchema.safeParse(value).success

describe('talkAskCommandSchema', () => {
  it('keyword 없이 받는다(기본 대화)', () => {
    expect(talkAskCommandSchema.parse(ASK)).toEqual(ASK)
  })

  it('모든 필드를 같은 값으로 돌려준다', () => {
    const command = { ...ASK, ordinal: 2, keyword: '임무', id: 't1' }
    expect(talkAskCommandSchema.parse(command)).toEqual(command)
  })

  it.each(['target', 'keyword'])('%s는 1..32자다', (key) => {
    expect(parses({ ...ASK, [key]: '' })).toBe(false)
    expect(parses({ ...ASK, [key]: '가' })).toBe(true)
    expect(parses({ ...ASK, [key]: '가'.repeat(32) })).toBe(true)
    expect(parses({ ...ASK, [key]: '가'.repeat(33) })).toBe(false)
  })

  it.each([
    [0, false],
    [1, true],
    [99, true],
    [100, false],
    [1.5, false],
  ])('서수 %s의 통과 여부는 %s다', (ordinal, expected) => {
    expect(parses({ ...ASK, ordinal })).toBe(expected)
  })

  it.each([
    ['양방향 서식 문자', '\u202E임무'],
    ['제어문자', '임\n무'],
    ['폭 0 문자', '임\u200B무'],
  ])('keyword의 %s를 거부한다(관찰자에게 그대로 보인다)', (_name, keyword) => {
    expect(parses({ ...ASK, keyword })).toBe(false)
  })

  it('null 필드·여분 키가 있으면 거부한다', () => {
    expect(parses({ ...ASK, keyword: null })).toBe(false)
    expect(parses({ ...ASK, characterId: 'char-1' })).toBe(false)
  })
})

describe('talkAskCommandSchema — 대상 지목(combat:attack과 같은 두 규칙)', () => {
  const ASK_BY_ID = { type: 'talk:ask', instanceId: 'r1:c0' }

  it.each([
    ['instanceId만', ASK_BY_ID],
    ['instanceId와 keyword', { ...ASK_BY_ID, keyword: '임무', id: 't1' }],
    ['target만', ASK],
    ['target과 ordinal, keyword', { ...ASK, ordinal: 2, keyword: '임무' }],
  ])('%s — 같은 값으로 돌려준다', (_name, command) => {
    expect(talkAskCommandSchema.parse(command)).toEqual(command)
  })

  it.each([
    ['target과 instanceId가 둘 다 있음', { ...ASK, instanceId: 'r1:c0' }, []],
    ['둘 다 없음', { type: 'talk:ask' }, []],
    ['둘 다 없고 keyword만 있음', { type: 'talk:ask', keyword: '임무' }, []],
    ['instanceId와 ordinal', { ...ASK_BY_ID, ordinal: 2 }, ['ordinal']],
  ])('%s — 거부한다', (_name, command, path) => {
    const issues = talkAskCommandSchema.safeParse(command).error?.issues
    expect(issues).toEqual([expect.objectContaining({ code: 'custom', path })])
  })

  it('instanceId는 1..64자다', () => {
    expect(parses({ ...ASK_BY_ID, instanceId: '' })).toBe(false)
    expect(parses({ ...ASK_BY_ID, instanceId: 'a'.repeat(64) })).toBe(true)
    expect(parses({ ...ASK_BY_ID, instanceId: 'a'.repeat(65) })).toBe(false)
  })
})

describe('TALK_TEXT — command8.c:798-1010 원문', () => {
  const rendered: Record<keyof typeof TALK_TEXT, string> = {
    noArgs: TALK_TEXT.noArgs,
    notHere: TALK_TEXT.notHere,
    talksWith: TALK_TEXT.talksWith('철수', '포졸'),
    saysTo: TALK_TEXT.saysTo('포졸', '철수', '안녕'),
    saysToYou: TALK_TEXT.saysToYou('포졸', '안녕'),
    stares: TALK_TEXT.stares('포졸'),
    asks: TALK_TEXT.asks('철수', '포졸', '임무'),
    shrugs: TALK_TEXT.shrugs('포졸'),
    attacks: TALK_TEXT.attacks('포졸', '철수'),
    attacksYou: TALK_TEXT.attacksYou('포졸'),
    givesYou: TALK_TEXT.givesYou('포졸', '산삼'),
    gives: TALK_TEXT.gives('포졸', '철수', '산삼'),
    cannotCarry: TALK_TEXT.cannotCarry,
    nothingToGive: TALK_TEXT.nothingToGive('포졸'),
    questItem: TALK_TEXT.questItem,
    castRefused: TALK_TEXT.castRefused('포졸'),
    castApology: TALK_TEXT.castApology('포졸'),
  }

  const EXPECTED: Record<keyof typeof TALK_TEXT, string> = {
    noArgs: '누구에게 이야기하시려구요?',
    notHere: '그런 것은 여기 없습니다.',
    talksWith: '철수님이 포졸과 이야기를 합니다.',
    saysTo: '포졸이 철수님에게 "안녕"라고 이야기합니다.',
    saysToYou: '포졸이 당신에게 "안녕"라고 이야기합니다.',
    stares: '포졸은 단지 당신을 멍하니 바라봅니다.',
    asks: '철수님이 포졸에게 "임무"에 관해 물어봅니다.',
    shrugs: '포졸이 어깨를 으쓱 거립니다.',
    attacks: '포졸이 철수님을 공격합니다.',
    attacksYou: '포졸이 당신을 공격합니다.',
    // 원문에 마침표가 없다(:1003).
    givesYou: '포졸이 당신에게 산삼을 줍니다',
    gives: '포졸이 철수님에게 산삼을 줍니다.',
    cannotCarry: '당신은 더이상 가질 수 없습니다.',
    // 원문은 `는` 고정이다(:1008).
    nothingToGive: '포졸은 당신에게 줄 물건을 아무것도 가지고 있지 않습니다.',
    questItem: '당신은 그것을 가질 수 없습니다. 당신은 이미 이 임무를 달성했습니다.',
    castRefused: '포졸이 당신에게 어떤 주문을 거는것을 거부했습니다.',
    castApology: '포졸이 지금은 당신에게 주문을 걸어줄 수 없다고 사과합니다.',
  }

  it('모든 문구가 원문과 같고 조사는 이름에 맞는다', () => {
    expect(rendered).toEqual(EXPECTED)
  })

  it('받침 없는 이름에는 받침 없는 조사를 붙인다', () => {
    expect(TALK_TEXT.talksWith('철수', '문주')).toBe('철수님이 문주와 이야기를 합니다.')
    expect(TALK_TEXT.saysTo('문주', '철수', '안녕')).toBe(
      '문주가 철수님에게 "안녕"라고 이야기합니다.',
    )
    expect(TALK_TEXT.saysToYou('문주', '안녕')).toBe('문주가 당신에게 "안녕"라고 이야기합니다.')
    expect(TALK_TEXT.stares('문주')).toBe('문주는 단지 당신을 멍하니 바라봅니다.')
    expect(TALK_TEXT.shrugs('문주')).toBe('문주가 어깨를 으쓱 거립니다.')
    expect(TALK_TEXT.attacks('문주', '철수')).toBe('문주가 철수님을 공격합니다.')
    expect(TALK_TEXT.attacksYou('문주')).toBe('문주가 당신을 공격합니다.')
    expect(TALK_TEXT.givesYou('문주', '사과')).toBe('문주가 당신에게 사과를 줍니다')
    expect(TALK_TEXT.gives('문주', '철수', '사과')).toBe('문주가 철수님에게 사과를 줍니다.')
    expect(TALK_TEXT.nothingToGive('문주')).toBe(
      '문주는 당신에게 줄 물건을 아무것도 가지고 있지 않습니다.',
    )
    expect(TALK_TEXT.castRefused('문주')).toBe('문주가 당신에게 어떤 주문을 거는것을 거부했습니다.')
    expect(TALK_TEXT.castApology('문주')).toBe(
      '문주가 지금은 당신에게 주문을 걸어줄 수 없다고 사과합니다.',
    )
  })

  it('표의 키는 스펙 §3.6의 열일곱 개뿐이다', () => {
    expect(Object.keys(TALK_TEXT).sort()).toEqual(Object.keys(EXPECTED).sort())
  })
})
