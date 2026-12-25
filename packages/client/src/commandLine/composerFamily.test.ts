// composer 패거리 갈래 전이 표(family-guild-membership 스펙 §3.7·D12). 원본은 command11.c add_family(:523-583)와
// exit_family(:662-727)의 PREADI 줄 대화다. 기대 문자열은 구현이 쓰는 FAMILY_TEXT 대신 리터럴로 적는다.
import type { FamilyJoinEntry } from 'shared/protocol'
import { describe, expect, it } from 'vitest'
import { composerHint, composerPrompt, feedLine, startComposer } from './composer.js'
import type { ComposerEffect, ComposerState, FamilyComposerState } from './composerState.js'

const IDLE: ComposerState = { kind: 'idle' }
const FAMILIES: FamilyJoinEntry[] = [
  { name: '낭인', boss: '철수', bossOnline: true },
  { name: '회용사', boss: '영희', bossOnline: false },
  { name: '사악파', boss: null, bossOnline: false },
]

const JOIN_NAME: FamilyComposerState = { kind: 'family', step: 'joinName', families: FAMILIES }
const JOIN_CONFIRM: FamilyComposerState = { kind: 'family', step: 'joinConfirm', name: '낭인' }
const LEAVE_CONFIRM: FamilyComposerState = { kind: 'family', step: 'leaveConfirm' }

const startJoin = (state: ComposerState): ComposerState =>
  startComposer(state, { type: 'family:composing', step: 'join', families: FAMILIES })
const startLeave = (state: ComposerState): ComposerState =>
  startComposer(state, { type: 'family:composing', step: 'leave' })

const notice = (message: string): ComposerEffect => ({ kind: 'notice', message })

/** 줄 하나로 갈래가 끝나고 effect 하나만 남는지 본다. */
function expectFinish(state: ComposerState, line: string, effect: ComposerEffect): void {
  expect(feedLine(state, line)).toEqual({ state: IDLE, effects: [effect], consumed: true })
}

describe('composer 패거리 갈래 — 시작과 표시', () => {
  it('가입은 이름부터 묻는다 (command11.c:542-544)', () => {
    const state = startJoin(IDLE)
    expect(state).toEqual(JOIN_NAME)
    expect(composerPrompt(state)).toBe('패거리의 이름을 입력해 주십시요.  ')
    expect(composerHint(state)).toBe('당신은 어떤 패거리에 가입을 원하십니까? ')
  })

  it('탈퇴는 확인을 묻는다 (command11.c:700)', () => {
    const state = startLeave(IDLE)
    const question = '당신은 지금 현재의 패거리를 탈퇴하실 생각입니까? (예/아니오) '
    expect(state).toEqual(LEAVE_CONFIRM)
    expect(composerPrompt(state)).toBe(question)
    expect(composerHint(state)).toBe(question)
  })

  it('새 시작 이벤트는 진행 중인 단계를 덮는다', () => {
    expect(startLeave(JOIN_CONFIRM)).toEqual(LEAVE_CONFIRM)
    expect(startJoin(JOIN_CONFIRM)).toEqual(JOIN_NAME)
    expect(startJoin(LEAVE_CONFIRM)).toEqual(JOIN_NAME)
  })
})

describe('composer 패거리 갈래 — 가입 이름', () => {
  it('두목이 접속 중인 패거리면 확인을 묻는다 (J6, command11.c:559-561)', () => {
    const step = feedLine(JOIN_NAME, '낭인')
    const question = '낭인에 가입을 하시겠습니까? (예/아니오) '
    expect(step).toEqual({ state: JOIN_CONFIRM, effects: [], consumed: true })
    expect(composerPrompt(step.state)).toBe(question)
    expect(composerHint(step.state)).toBe(question)
  })

  it.each(['', '낭', '낭인파', ' 낭인', '낭인 ', '*해체*'])(
    '%j처럼 똑같은 이름이 없으면 끝낸다 (J7, command11.c:563-566)',
    (line) => {
      expectFinish(JOIN_NAME, line, notice('잘못된 선택입니다.'))
    },
  )

  it('해체된 패거리면 끝낸다 (J4, command11.c:548-551)', () => {
    expectFinish(JOIN_NAME, '사악파', notice('해체된 패거리입니다.'))
  })

  it('두목이 접속 중이 아니면 끝낸다 (J5, command11.c:552-557)', () => {
    expectFinish(JOIN_NAME, '회용사', notice('패거리의 두목인 영희님이 현재 이용중이 아닙니다.'))
  })
})

// 원본은 strcmp라 `예`와 완전히 같은 줄만 받는다.
const NOT_YES = ['네', '', ' 예 ', '예.', '예예', '아니오']

describe('composer 패거리 갈래 — 확인', () => {
  it('가입 확인에 예면 신청을 보낸다', () => {
    expectFinish(JOIN_CONFIRM, '예', {
      kind: 'send',
      command: { type: 'family:apply', name: '낭인' },
    })
  })

  it.each(NOT_YES)('가입 확인에 %j면 취소한다 (J8, command11.c:568-573)', (line) => {
    expectFinish(JOIN_CONFIRM, line, notice('가입 신청을 취소합니다.'))
  })

  it('탈퇴 확인에 예면 탈퇴를 보낸다', () => {
    expectFinish(LEAVE_CONFIRM, '예', { kind: 'send', command: { type: 'family:leave' } })
  })

  it.each(NOT_YES)('탈퇴 확인에 %j면 그만둔다 (L5, command11.c:703-707)', (line) => {
    expectFinish(LEAVE_CONFIRM, line, notice('패거리를 탈퇴하지 않았습니다.'))
  })
})
