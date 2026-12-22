import { beforeEach, describe, expect, it } from 'vitest'
import { createMarriageLedger, type MarriageLedger } from './marriageLedger.js'

/** 청혼·이혼 신청 원장(marriage-commands 스펙 §3.3). */
describe('createMarriageLedger', () => {
  let ledger: MarriageLedger

  beforeEach(() => {
    ledger = createMarriageLedger()
  })

  it('빈 원장에는 청혼도 이혼 신청도 없다', () => {
    expect(ledger.proposalOf('a')).toBeUndefined()
    expect(ledger.hasDivorceRequest('a')).toBe(false)
  })

  it('청혼하면 청혼한 쪽에만 상대 id가 남는다', () => {
    ledger.propose('a', 'b')
    expect(ledger.proposalOf('a')).toBe('b')
    expect(ledger.proposalOf('b')).toBeUndefined()
  })

  it('다시 청혼하면 상대를 덮어쓴다', () => {
    ledger.propose('a', 'b')
    ledger.propose('a', 'c')
    expect(ledger.proposalOf('a')).toBe('c')
  })

  it('청혼 취소는 있었을 때만 true다', () => {
    ledger.propose('a', 'b')
    expect(ledger.cancelProposal('a')).toBe(true)
    expect(ledger.proposalOf('a')).toBeUndefined()
    expect(ledger.cancelProposal('a')).toBe(false)
  })

  it('이혼 신청은 신청한 쪽에만 남고 취소는 있었을 때만 true다', () => {
    ledger.requestDivorce('a')
    expect(ledger.hasDivorceRequest('a')).toBe(true)
    expect(ledger.hasDivorceRequest('b')).toBe(false)
    expect(ledger.cancelDivorce('a')).toBe(true)
    expect(ledger.hasDivorceRequest('a')).toBe(false)
    expect(ledger.cancelDivorce('a')).toBe(false)
  })

  it('청혼 취소와 이혼 취소는 서로를 건드리지 않는다', () => {
    ledger.propose('a', 'b')
    ledger.requestDivorce('a')
    ledger.cancelProposal('a')
    expect(ledger.hasDivorceRequest('a')).toBe(true)
    ledger.propose('a', 'b')
    ledger.cancelDivorce('a')
    expect(ledger.proposalOf('a')).toBe('b')
  })

  it('clear는 그 사람의 둘 다 지우고 다른 사람은 그대로 둔다', () => {
    for (const id of ['a', 'b']) {
      ledger.propose(id, 'c')
      ledger.requestDivorce(id)
    }
    ledger.clear('a')
    expect(ledger.proposalOf('a')).toBeUndefined()
    expect(ledger.hasDivorceRequest('a')).toBe(false)
    expect(ledger.proposalOf('b')).toBe('c')
    expect(ledger.hasDivorceRequest('b')).toBe(true)
  })

  it('원장 두 개는 서로 독립이다', () => {
    const other = createMarriageLedger()
    ledger.propose('a', 'b')
    ledger.requestDivorce('a')
    expect(other.proposalOf('a')).toBeUndefined()
    expect(other.hasDivorceRequest('a')).toBe(false)
  })
})
