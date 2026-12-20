import { describe, it, expect } from 'vitest'
import { SOCIAL_ACTION_VERBS } from 'shared/protocol'

import { ORACLE_VERB_TABLE } from './oracleVerbTable.js'
import { resolveVerbEntry } from './resolveVerb.js'

describe('resolveVerbEntry', () => {
  it('접두 입력은 표 순서상 첫 접두 일치 항목을 정규 동사와 함께 돌려준다', () => {
    expect(resolveVerbEntry('웃')).toEqual({ verb: '웃어', handler: 'action' })
  })

  it('정확 일치 항목을 돌려준다', () => {
    expect(resolveVerbEntry('응')).toEqual({ verb: '응', handler: 'action' })
  })

  it('빈 입력은 null', () => {
    expect(resolveVerbEntry('')).toBeNull()
  })

  it('일치하는 항목이 없으면 null', () => {
    expect(resolveVerbEntry('없는동사xyz')).toBeNull()
  })
})

describe('감정표현 동사 표 일치(스펙 §3.10, 계획 "스펙과 다르게 정한 점" 4)', () => {
  it('오라클 표의 action 항목이 shared SOCIAL_ACTION_VERBS와 같은 순서·같은 집합이다', () => {
    const oracleActionVerbs = ORACLE_VERB_TABLE.filter((entry) => entry.handler === 'action').map(
      (entry) => entry.verb,
    )
    expect(oracleActionVerbs).toEqual([...SOCIAL_ACTION_VERBS])
  })
})
