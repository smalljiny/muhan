import { describe, expect, it } from 'vitest'
import { recordIssue, type IssueRecords } from './issueLimit.js'

const T0 = 1_000_000
const MINUTE = 60_000

/** 같은 계정이 times의 시각마다 시도한 허용 여부와 마지막 기록. */
function attempt(accountId: string, times: readonly number[], start: IssueRecords = new Map()) {
  let records = start
  const allowed = times.map((nowMs) => {
    const result = recordIssue(records, accountId, nowMs)
    records = result.records
    return result.allowed
  })
  return { allowed, records }
}

const TEN = Array.from({ length: 10 }, (_, i) => T0 + i)
const ALL_ALLOWED = TEN.map(() => true)

describe('recordIssue', () => {
  it('1분에 10번까지 허용하고 11번째를 막는다', () => {
    const { allowed } = attempt('uid-1', [...TEN, T0 + 10])
    expect(allowed).toEqual([...ALL_ALLOWED, false])
  })

  it('첫 발급에서 1분이 되는 순간 풀린다', () => {
    const { records } = attempt('uid-1', TEN)
    expect(recordIssue(records, 'uid-1', T0 + MINUTE - 1).allowed).toBe(false)
    expect(recordIssue(records, 'uid-1', T0 + MINUTE).allowed).toBe(true)
  })

  it('1분의 경계를 걸쳐도 10번을 넘지 않는다', () => {
    const { records } = attempt('uid-1', TEN)
    // T0의 발급 하나만 1분이 지났으므로 한 번만 더 된다.
    expect(attempt('uid-1', [T0 + MINUTE, T0 + MINUTE], records).allowed).toEqual([true, false])
  })

  it('막힌 시도는 세지 않아, 계속 시도해도 1분 뒤 풀린다', () => {
    const { records } = attempt('uid-1', TEN)
    const retries = Array.from({ length: 59 }, (_, i) => T0 + (i + 1) * 1_000)
    const blocked = attempt('uid-1', retries, records)
    expect(blocked.allowed).not.toContain(true)
    expect(recordIssue(blocked.records, 'uid-1', T0 + MINUTE).allowed).toBe(true)
  })

  it('다른 계정에는 영향이 없다', () => {
    const { records } = attempt('uid-1', TEN)
    expect(attempt('uid-2', TEN, records).allowed).toEqual(ALL_ALLOWED)
  })

  it('1분이 지난 계정의 기록은 다른 계정이 들어올 때 지운다', () => {
    const first = attempt('uid-1', [T0])
    const second = attempt('uid-2', [T0 + 1], first.records)
    expect([...second.records.keys()].sort()).toEqual(['uid-1', 'uid-2'])

    const third = attempt('uid-3', [T0 + MINUTE], second.records)
    expect([...third.records.keys()].sort()).toEqual(['uid-2', 'uid-3'])
  })

  it('막힌 시도에서도 지난 계정의 기록을 지운다', () => {
    const old = attempt('uid-old', [T0 - MINUTE])
    const full = attempt('uid-1', TEN)
    const blocked = recordIssue(new Map([...old.records, ...full.records]), 'uid-1', T0 + 20)
    expect(blocked.allowed).toBe(false)
    expect([...blocked.records.keys()]).toEqual(['uid-1'])
  })

  it('넘겨받은 기록을 바꾸지 않는다', () => {
    const { records } = attempt('uid-1', [T0])
    recordIssue(records, 'uid-1', T0 + 1)
    expect([...records]).toEqual([['uid-1', [T0]]])
  })
})
