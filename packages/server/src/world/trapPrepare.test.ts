import { describe, it, expect } from 'vitest'
import { DM, FIGHTER, SUB_DM } from '../combat/constants.js'
import {
  PREPARE_MESSAGES,
  clearsPrepareOnArrival,
  judgePrepare,
  nextTrapPrepare,
  prepareInterval,
} from './trapPrepare.js'

describe('PREPARE_MESSAGES', () => {
  it('이미 경계 중 문구는 원본 command9.c:449 원문이다', () => {
    expect(PREPARE_MESSAGES.already).toBe('당신은 이미 함정들을 주의하고 있습니다.')
  })
})

describe('judgePrepare — 원본 prepare 판정 순서(이미 경계 → 대기)', () => {
  it.each([
    ['키 부재', undefined],
    ['null', null],
  ])('상태가 없으면(%s) ok', (_label, trapPrepare) => {
    expect(judgePrepare(trapPrepare, 1000)).toEqual({ kind: 'ok' })
  })

  it('이미 경계 중이면 대기 중이어도 already가 먼저다', () => {
    expect(judgePrepare({ active: true, readyAt: 2000 }, 1000)).toEqual({ kind: 'already' })
  })

  it('이미 경계 중이고 대기가 끝났어도 already다', () => {
    expect(judgePrepare({ active: true, readyAt: 0 }, 1000)).toEqual({ kind: 'already' })
  })

  it('now == readyAt이면 ok(원본 t < LT가 아니므로 통과)', () => {
    expect(judgePrepare({ active: false, readyAt: 1000 }, 1000)).toEqual({ kind: 'ok' })
  })

  it('now > readyAt이면 ok', () => {
    expect(judgePrepare({ active: false, readyAt: 900 }, 1000)).toEqual({ kind: 'ok' })
  })

  it('now < readyAt이면 남은 초를 담은 wait', () => {
    expect(judgePrepare({ active: false, readyAt: 1015 }, 1000)).toEqual({
      kind: 'wait',
      seconds: 15,
    })
  })

  it('남은 시간이 1초면 seconds 1의 wait', () => {
    expect(judgePrepare({ active: false, readyAt: 1001 }, 1000)).toEqual({
      kind: 'wait',
      seconds: 1,
    })
  })
})

describe('prepareInterval — 원본 interval = (class == DM) ? 0 : 15', () => {
  it('DM은 0', () => {
    expect(prepareInterval(DM)).toBe(0)
  })

  it.each([
    ['FIGHTER', FIGHTER],
    ['SUB_DM', SUB_DM],
    ['class 0', 0],
  ])('그 밖(%s)은 15', (_label, classId) => {
    expect(prepareInterval(classId)).toBe(15)
  })
})

describe('nextTrapPrepare — 경계 성공 뒤 상태', () => {
  it('실명이 아니면 active true, readyAt = now + 15', () => {
    expect(nextTrapPrepare({ now: 1000, classId: FIGHTER, blind: false })).toEqual({
      active: true,
      readyAt: 1015,
    })
  })

  it('실명이면 대기는 쓰되 active false(D16)', () => {
    expect(nextTrapPrepare({ now: 1000, classId: FIGHTER, blind: true })).toEqual({
      active: false,
      readyAt: 1015,
    })
  })

  it('DM은 readyAt = now', () => {
    expect(nextTrapPrepare({ now: 1000, classId: DM, blind: false })).toEqual({
      active: true,
      readyAt: 1000,
    })
  })
})

describe('clearsPrepareOnArrival — 원본 check_traps의 PPREPA 해제 규칙(D8)', () => {
  it.each([0, 1, 2, 3, 4, 5, 6, 7])('함정 %i이면 해제한다', (trap) => {
    expect(clearsPrepareOnArrival(trap)).toBe(true)
  })

  it.each([8, 49, -1, 100])('함정 %i이면 해제하지 않는다(default: return)', (trap) => {
    expect(clearsPrepareOnArrival(trap)).toBe(false)
  })
})
