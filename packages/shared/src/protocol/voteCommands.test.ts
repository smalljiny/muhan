import { describe, it, expect } from 'vitest'
import {
  VOTE_CHOICES,
  VOTE_QUESTION_MAX,
  VOTE_QUESTION_TEXT_MAX,
  VOTE_TEXT,
  clientCommandSchema,
  voteCastCommandSchema,
  voteOpenCommandSchema,
} from './index.js'

/**
 * 투표 명령 스키마·문구(vote-booth-ballot 스펙 §3.6). 원문 문구는 원본
 * `command11.c:184-388`(iconv -f euc-kr)과 대조하고, 기대값은 리터럴로 적는다.
 */

const open = (over: Record<string, unknown> = {}) => ({ type: 'vote:open', ...over })
const cast = (over: Record<string, unknown> = {}) => ({
  type: 'vote:cast',
  revision: 1,
  choices: 'ABG',
  ...over,
})

describe('VOTE_TEXT(command11.c)', () => {
  it('스펙 §3.6 문구 표와 키·문구가 끝 공백까지 모두 같다', () => {
    expect(VOTE_TEXT).toEqual({
      tooYoung: '당신은 투표할 나이가 아닙니다.',
      notBooth: '투표소가 아닙니다.',
      noAgenda: '투표할 안건이 없네요.',
      closed: '현재 투표할 안건이 없습니다.',
      alreadyVoted: '당신은 이미 투표를 했습니다.',
      changePrompt: '당신의 선택을 바꾸시겠습니까? (y/n): ',
      choicePrompt: '당신의 선택은? : ',
      aborted: '중단합니다.',
      invalidChoice: '잘못된 선택입니다. 중단합니다.',
      recorded: '투표를 하였습니다.',
      agendaChanged: '투표 안건이 바뀌었습니다. 다시 투표하세요.',
      busy: '투표를 처리하고 있습니다. 잠시 후 다시 하세요.',
      internal: '투표를 처리할 수 없습니다',
    })
  })
})

describe('투표 한도 상수', () => {
  it('문항 수 상한(command11.c:242)·문항 길이 상한·선택지(:327)가 스펙 값이다', () => {
    expect(VOTE_QUESTION_MAX).toBe(79)
    expect(VOTE_QUESTION_TEXT_MAX).toBe(500)
    expect(VOTE_CHOICES).toBe('ABCDEFG')
  })
})

describe('vote:open', () => {
  it.each([
    ['상관 키 없음', open()],
    ['상관 키 있음', open({ id: 'cmd-1' })],
  ])('%s — 스키마와 clientCommandSchema가 그대로 받는다', (_name, command) => {
    expect(voteOpenCommandSchema.parse(command)).toEqual(command)
    expect(clientCommandSchema.parse(command)).toEqual(command)
  })

  it.each([
    ['모르는 키', { target: '1' }],
    ['문자열이 아닌 id', { id: 1 }],
  ])('%s을(를) 거부한다', (_name, over) => {
    expect(voteOpenCommandSchema.safeParse(open(over)).success).toBe(false)
    expect(clientCommandSchema.safeParse(open(over)).success).toBe(false)
  })
})

describe('vote:cast', () => {
  it.each([
    ['상관 키 없음', cast()],
    ['상관 키 있음', cast({ id: 'cmd-1' })],
    ['선택지 전부', cast({ choices: 'ABCDEFG' })],
    ['한 문항', cast({ choices: 'A' })],
    ['문항 수 상한 79자', cast({ choices: 'G'.repeat(79) })],
  ])('%s — 스키마와 clientCommandSchema가 그대로 받는다', (_name, command) => {
    expect(voteCastCommandSchema.parse(command)).toEqual(command)
    expect(clientCommandSchema.parse(command)).toEqual(command)
  })

  it.each([
    ['빈 choices', { choices: '' }],
    ['범위 밖 선택 H', { choices: 'H' }],
    ['소문자 선택', { choices: 'a' }],
    ['중간에 섞인 범위 밖 선택', { choices: 'AHB' }],
    ['끝 줄바꿈', { choices: 'A\n' }],
    ['80자 choices', { choices: 'A'.repeat(80) }],
    ['choices 누락', { choices: undefined }],
    ['choices null', { choices: null }],
    ['revision 0', { revision: 0 }],
    ['revision 소수', { revision: 1.5 }],
    ['revision 문자열', { revision: '1' }],
    ['revision 누락', { revision: undefined }],
    ['모르는 키', { name: '철수' }],
    ['문자열이 아닌 id', { id: 1 }],
  ])('%s을(를) 거부한다', (_name, over) => {
    expect(voteCastCommandSchema.safeParse(cast(over)).success).toBe(false)
    expect(clientCommandSchema.safeParse(cast(over)).success).toBe(false)
  })
})
