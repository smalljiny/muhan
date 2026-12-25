import { describe, it, expect } from 'vitest'
import { CHAR_ID, ruleError, settle } from './mail.testutil.js'
import {
  ADULT_SECONDS,
  AGENDA,
  PLAIN_ROOM,
  setupVote,
  type VoteHarness,
  type VoteSetupOptions,
} from './vote.testutil.js'

/**
 * 투표 열기·확정 흐름(vote-booth-ballot 스펙 §3.5·§3.11 T1~T9·T14~T19·T23) — 행 이름의 줄 번호는
 * command11.c다. 기대 문구는 원문 리터럴이다(구현 상수로 만들지 않는다). 레인·오류는 `vote.lane.test.ts`가 맡는다.
 */

const TOO_YOUNG = '당신은 투표할 나이가 아닙니다.'
const NOT_BOOTH = '투표소가 아닙니다.'
const NO_AGENDA = '투표할 안건이 없네요.'
const CLOSED = '현재 투표할 안건이 없습니다.'
const AGENDA_CHANGED = '투표 안건이 바뀌었습니다. 다시 투표하세요.'

const COMPOSING = {
  type: 'vote:composing',
  revision: 2,
  questions: AGENDA.questions,
  alreadyVoted: false,
}
const RECORDED = { type: 'vote:recorded' }

/** 두 명령에 같은 게이트를 본다. */
const COMMANDS = [
  { command: '열기', run: (h: VoteHarness) => h.open('corr') },
  { command: '확정', run: (h: VoteHarness) => h.cast('ABG', 2, 'corr') },
] as const

function expectStoreUntouched(h: VoteHarness): void {
  expect(h.store.readAgenda).not.toHaveBeenCalled()
  expect(h.store.readBallot).not.toHaveBeenCalled()
  expect(h.store.writeBallot).not.toHaveBeenCalled()
}

describe.each(COMMANDS)('투표 $command — 게이트', ({ run }) => {
  it.each<{ row: string; character: VoteSetupOptions['character']; message: string }>([
    {
      row: 'T1 :197-201 누적 시간 없음',
      character: { playedSeconds: undefined },
      message: TOO_YOUNG,
    },
    {
      row: 'T2 :197 20세 마지막 초',
      character: { playedSeconds: ADULT_SECONDS - 1 },
      message: TOO_YOUNG,
    },
    {
      row: 'T3 :198 class 8 20세',
      character: { class: 8, playedSeconds: ADULT_SECONDS - 1 },
      message: TOO_YOUNG,
    },
    {
      row: 'T4 :197-205 20세이면서 투표소 밖',
      character: { playedSeconds: ADULT_SECONDS - 1, currentRoom: PLAIN_ROOM },
      message: TOO_YOUNG,
    },
    {
      row: 'T5 :202-205 21세, 투표소 밖',
      character: { currentRoom: PLAIN_ROOM },
      message: NOT_BOOTH,
    },
    { row: 'T5 없는 방', character: { currentRoom: 9999 }, message: NOT_BOOTH },
  ])('$row → 저장소 없이 동기로 거부한다', async ({ character, message }) => {
    const h = setupVote({ character })

    expect(run(h)).toEqual(ruleError(message, 'corr'))
    await settle()

    expectStoreUntouched(h)
    expect(h.sent()).toEqual([])
  })

  it.each([
    { row: 'T2 :197 21세', character: {} },
    { row: 'T3 :198 class 9 18세', character: { class: 9, playedSeconds: 0 } },
    { row: 'T3 :198 class 12 18세', character: { class: 12, playedSeconds: 0 } },
  ])('$row → 통과한다', async ({ character }) => {
    const h = setupVote({ character })

    expect(run(h)).toBeUndefined()
    await settle()

    expect(h.sent()).toMatchObject([{ type: expect.stringMatching(/^vote:/) as string }])
  })

  it.each([
    { row: 'T6 :207-212 안건 없음', agenda: null, message: NO_AGENDA },
    { row: 'T7 :214-218 마감', agenda: { ...AGENDA, open: false }, message: CLOSED },
  ])('$row → 원문으로 거부하고 명령 id를 반향한다', async ({ agenda, message }) => {
    const h = setupVote({ agenda })

    expect(run(h)).toBeUndefined()
    await settle()

    expect(h.sent()).toEqual([ruleError(message, 'corr')])
    expect(h.store.readBallot).not.toHaveBeenCalled()
    expect(h.store.writeBallot).not.toHaveBeenCalled()
  })
})

describe('투표 열기 — 문항과 이미 투표 여부', () => {
  // 정확 일치라 correlationId가 없는 것도 함께 고정한다.
  it.each([
    { row: 'T8 :266-287 투표 없음', ballot: undefined, alreadyVoted: false },
    { row: 'T9 :288-296 투표 rev 2', ballot: { revision: 2, choices: 'AAA' }, alreadyVoted: true },
    { row: 'T9 교체 전 투표 rev 1', ballot: { revision: 1, choices: 'AAA' }, alreadyVoted: false },
  ])('$row → alreadyVoted $alreadyVoted', async ({ ballot, alreadyVoted }) => {
    const h = setupVote(ballot === undefined ? {} : { ballot })

    h.open()
    await settle()

    expect(h.sent()).toEqual([{ ...COMPOSING, alreadyVoted }])
    expect(h.store.readBallot).toHaveBeenCalledExactlyOnceWith(CHAR_ID)
    expect(h.store.writeBallot).not.toHaveBeenCalled()
  })

  it('T16 포트 D15 이미 투표한 사람이 열기만 하고 중단해도 기존 투표가 남는다', async () => {
    const h = setupVote({ ballot: { revision: 2, choices: 'AAA' } })

    h.open()
    await settle()

    expect(h.store.ballots.get(CHAR_ID)).toMatchObject({ revision: 2, choices: 'AAA' })
    expect(h.store.writeBallot).not.toHaveBeenCalled()
    expect(h.store.removeAgenda).not.toHaveBeenCalled()
    expect(h.store.replaceAgenda).not.toHaveBeenCalled()
  })
})

describe('투표 확정 — 저장', () => {
  it('T14 :374-387 투표를 쓰고 vote:recorded를 보낸다', async () => {
    const h = setupVote()

    expect(h.cast('ABG')).toBeUndefined()
    await settle()

    expect(h.store.writeBallot).toHaveBeenCalledExactlyOnceWith(CHAR_ID, 2, 'ABG')
    expect(h.sent()).toEqual([RECORDED])
  })

  it('T15 :384 다시 투표하면 통째로 덮어쓴다', async () => {
    const h = setupVote({ ballot: { revision: 2, choices: 'AAA' } })

    h.cast('BBB')
    await settle()

    expect([...h.store.ballots]).toMatchObject([[CHAR_ID, { revision: 2, choices: 'BBB' }]])
    expect(h.sent()).toEqual([RECORDED])
  })

  it('T17 포트 D16 열기 뒤 투표소를 떠나면 확정이 거부된다', async () => {
    const h = setupVote()
    h.open()
    await settle()

    h.updateLive({ currentRoom: PLAIN_ROOM })

    expect(h.cast('ABG', 2, 'corr')).toEqual(ruleError(NOT_BOOTH, 'corr'))
    await settle()
    expect(h.store.writeBallot).not.toHaveBeenCalled()
    expect(h.sent()).toEqual([COMPOSING])
  })

  it('T18 포트 D10 열기 뒤 안건이 교체되면 옛 revision 확정이 거부된다', async () => {
    const h = setupVote()
    h.open()
    await settle()

    h.store.replaceAgenda(['새 하나', '새 둘', '새 셋'])
    h.cast('ABG', 2, 'corr')
    await settle()

    expect(h.sent()).toEqual([COMPOSING, ruleError(AGENDA_CHANGED, 'corr')])
    expect(h.store.writeBallot).not.toHaveBeenCalled()
  })

  it('마감된 안건에 옛 revision으로 확정하면 안건 교체보다 마감(:214-218)을 먼저 알린다', async () => {
    const h = setupVote({ agenda: { ...AGENDA, revision: 3, open: false } })

    h.cast('ABG', 2)
    await settle()

    expect(h.sent()).toEqual([ruleError(CLOSED)])
    expect(h.store.writeBallot).not.toHaveBeenCalled()
  })

  it.each(['AB', 'ABGA'])('T19 선택 %s의 길이가 문항 수와 다르면 거부한다', async (choices) => {
    const h = setupVote()

    h.cast(choices)
    await settle()

    expect(h.sent()).toEqual([ruleError(AGENDA_CHANGED)])
    expect(h.store.writeBallot).not.toHaveBeenCalled()
  })

  it('T23 :242 79문항 안건에 79자 확정이 저장된다', async () => {
    const questions = Array.from({ length: 79 }, (_, i) => `문항 ${i + 1}`)
    const h = setupVote({ agenda: { revision: 2, open: true, questions } })
    const choices = 'ABCDEFG'.repeat(12).slice(0, 79)

    h.open()
    h.cast(choices)
    await settle()

    expect(h.sent()).toEqual([{ ...COMPOSING, questions }, RECORDED])
    expect(h.store.writeBallot).toHaveBeenCalledExactlyOnceWith(CHAR_ID, 2, choices)
  })
})
