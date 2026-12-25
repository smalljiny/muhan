import { describe, it, expect } from 'vitest'
import { SPELL_CATALOG, serverEventSchema } from '../index.js'

/** 배운 주문 목록 이벤트(`character:spells`, known-spells-event 스펙 §3.1). */

const SPELL = { name: '회복', group: 'heal', manaCost: 2, targets: ['self', 'player'] }
const listOf = (...spells: readonly unknown[]) => ({ type: 'character:spells', spells })
const listOfLength = (length: number) => listOf(...Array.from({ length }, () => SPELL))

/** 첫 위반의 자리와 코드. 다른 까닭(모르는 type 등)으로 거부된 것을 통과로 세지 않으려고 본다. */
function firstIssue(event: unknown) {
  const issue = serverEventSchema.safeParse(event).error?.issues[0]
  return issue && { path: issue.path, code: issue.code }
}

describe('character:spells', () => {
  it.each([
    ['빈 목록', listOf()],
    ['주문 표의 종류 수인 56개', listOfLength(56)],
    ['공격 묶음', listOf({ ...SPELL, group: 'attack', targets: ['creature', 'player'] })],
    ['보조 묶음', listOf({ ...SPELL, group: 'aid', targets: ['self'] })],
    ['도력 0', listOf({ ...SPELL, manaCost: 0 })],
    ['대상 셋 모두', listOf({ ...SPELL, targets: ['self', 'creature', 'player'] })],
  ])('입력과 같은 값으로 돌려준다: %s', (_label, event) => {
    expect(serverEventSchema.parse(event)).toEqual(event)
  })

  it('개수 상한이 주문 표의 종류 수와 같다', () => {
    const { length } = SPELL_CATALOG
    expect(serverEventSchema.safeParse(listOfLength(length)).success).toBe(true)
    expect(firstIssue(listOfLength(length + 1))).toEqual({ path: ['spells'], code: 'too_big' })
  })

  it.each([
    ['57개', listOfLength(57), ['spells'], 'too_big'],
    ['목록 누락', { type: 'character:spells' }, ['spells'], 'invalid_type'],
    ['빈 이름', listOf({ ...SPELL, name: '' }), ['spells', 0, 'name'], 'too_small'],
    ['음수 도력', listOf({ ...SPELL, manaCost: -1 }), ['spells', 0, 'manaCost'], 'too_small'],
    ['소수 도력', listOf({ ...SPELL, manaCost: 1.5 }), ['spells', 0, 'manaCost'], 'invalid_type'],
    ['빈 targets', listOf({ ...SPELL, targets: [] }), ['spells', 0, 'targets'], 'too_small'],
    [
      '겹친 targets',
      listOf({ ...SPELL, targets: ['self', 'self'] }),
      ['spells', 0, 'targets'],
      'custom',
    ],
    [
      '모르는 대상',
      listOf({ ...SPELL, targets: ['room'] }),
      ['spells', 0, 'targets', 0],
      'invalid_value',
    ],
    ['모르는 group', listOf({ ...SPELL, group: 'buff' }), ['spells', 0, 'group'], 'invalid_value'],
    ['주문의 모르는 키', listOf({ ...SPELL, spellNo: 0 }), ['spells', 0], 'unrecognized_keys'],
    ['모르는 키', { ...listOf(SPELL), reason: 'entry' }, [], 'unrecognized_keys'],
    ['상관 키', { ...listOf(SPELL), correlationId: 'h1' }, [], 'unrecognized_keys'],
  ])('거부한다: %s', (_label, event, path, code) => {
    expect(firstIssue(event)).toEqual({ path, code })
  })
})
