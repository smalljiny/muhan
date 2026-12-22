import { describe, it, expect } from 'vitest'
import type { VoteAgenda } from '../repo/voteRepository.js'
import { roomFlags } from '../world/roomFixtures.testutil.js'
import { RELECT } from '../world/roomFlags.js'
import { judgeAgenda, judgeCast, judgeVoteGate } from './voteRules.js'

/** 투표 순수 판정(vote-booth-ballot 스펙 §3.5.1) — 행 이름의 줄 번호는 command11.c다. */

const BOOTH = roomFlags(RELECT)
const PLAIN = roomFlags()
/** 21세가 되는 누적 초. */
const ADULT = 3 * 86_400

describe('judgeVoteGate — 나이(V1)와 투표소(V2)', () => {
  it.each([
    { row: 'T1 :197-201 누적 시간 없음', character: { class: 0 }, expected: 'tooYoung' },
    {
      row: 'T2 :197 20세 마지막 초',
      character: { class: 0, playedSeconds: ADULT - 1 },
      expected: 'tooYoung',
    },
    { row: 'T2 :197 21세', character: { class: 0, playedSeconds: ADULT }, expected: null },
    {
      row: 'T3 :198 class 8 20세',
      character: { class: 8, playedSeconds: ADULT - 1 },
      expected: 'tooYoung',
    },
    { row: 'T3 :198 class 9 18세', character: { class: 9 }, expected: null },
    { row: 'T3 :198 class 12 18세', character: { class: 12 }, expected: null },
  ])('$row → $expected', ({ character, expected }) => {
    expect(judgeVoteGate(character, BOOTH)).toBe(expected)
  })

  it('T4 :197-205 투표소 밖의 20세는 나이로 먼저 거부된다', () => {
    expect(judgeVoteGate({ class: 0, playedSeconds: ADULT - 1 }, PLAIN)).toBe('tooYoung')
  })

  it.each([
    { name: 'RELECT 없는 방', flags: PLAIN },
    { name: '찾지 못한 방', flags: undefined },
  ])('T5 :202-205 21세도 $name에서는 notBooth다', ({ flags }) => {
    expect(judgeVoteGate({ class: 0, playedSeconds: ADULT }, flags)).toBe('notBooth')
  })

  it('T5 :202-205 나이를 보지 않는 class 12도 투표소는 본다', () => {
    expect(judgeVoteGate({ class: 12 }, PLAIN)).toBe('notBooth')
  })
})

const AGENDA: VoteAgenda = { revision: 2, open: true, questions: ['하나', '둘', '셋'] }

describe('judgeAgenda — 안건 없음(V3)과 마감(V4)', () => {
  it.each([
    { row: 'T6 :207-212 안건 없음', agenda: null, expected: 'noAgenda' },
    { row: 'T7 :214-218 마감', agenda: { ...AGENDA, open: false }, expected: 'closed' },
    { row: '진행 중', agenda: AGENDA, expected: null },
  ])('$row → $expected', ({ agenda, expected }) => {
    expect(judgeAgenda(agenda)).toBe(expected)
  })
})

describe('judgeCast — 개정 번호와 선택 길이(D10)', () => {
  it.each([
    { row: '일치', revision: 2, choices: 'ABG', expected: null },
    { row: 'T18 지난 revision', revision: 1, choices: 'ABG', expected: 'agendaChanged' },
    { row: '앞선 revision', revision: 3, choices: 'ABG', expected: 'agendaChanged' },
    { row: 'T19 선택이 짧다', revision: 2, choices: 'AB', expected: 'agendaChanged' },
    { row: 'T19 선택이 길다', revision: 2, choices: 'ABGA', expected: 'agendaChanged' },
  ])('$row → $expected', ({ revision, choices, expected }) => {
    expect(judgeCast(AGENDA, revision, choices)).toBe(expected)
  })
})
