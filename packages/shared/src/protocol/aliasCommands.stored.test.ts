import { describe, it, expect } from 'vitest'
import {
  aliasDefineCommandSchema,
  aliasDeleteCommandSchema,
  characterSchema,
  serverEventSchema,
  type Character,
} from '../index.js'

/**
 * 줄임말 이름의 저장 규칙과 와이어 규칙 분리(name-invisible-char-hardening 스펙 §3.5·D9).
 * 저장 문서는 이름의 구조·길이만 보고, 이름 금지 문자는 정의 명령만 막는다. 삭제 명령은 저장된 이름을
 * 지울 수 있게 받는다(stored-name-rule-gaps 스펙 §3.2).
 */
const INVISIBLE_NAME = 'a\uFE0F'

function characterWithAlias(name: string): Character {
  return {
    _id: 'char-1',
    accountId: 'acc-1',
    name: '타이',
    class: 3,
    race: 1,
    stats: [10, 12, 14, 8, 16],
    gold: 500,
    currentRoom: 1,
    hpCurrent: 54,
    mpCurrent: 50,
    level: 1,
    experience: 0,
    spells: new Array<number>(16).fill(0),
    realm: [0, 0, 0, 0],
    schemaVersion: 1,
    status: 'active',
    alignment: 1,
    dailyUses: { fullHeal: { cur: 10, lastReset: 0 } },
    aliases: [{ name, body: '북' }],
  }
}

const stored = (name: string) => characterSchema.safeParse(characterWithAlias(name)).success
const defined = (name: string) =>
  aliasDefineCommandSchema.safeParse({ type: 'alias:define', name, body: '북' }).success
const deleted = (name: string) =>
  aliasDeleteCommandSchema.safeParse({ type: 'alias:delete', name }).success

describe('이름 금지 문자가 든 줄임말 이름', () => {
  it.each([
    ['변이 선택자', INVISIBLE_NAME],
    ['점자 빈칸', 'a\u2800'],
    ['기존 금지 문자(ZWJ)', 'a\u200D'],
  ])('%s: 캐릭터 문서는 로드한다', (_name, name) => {
    const result = characterSchema.safeParse(characterWithAlias(name))
    expect(result.success && result.data.aliases).toEqual([{ name, body: '북' }])
  })

  it('alias:table은 저장된 이름을 그대로 싣는다', () => {
    const entries = [{ name: INVISIBLE_NAME, body: '북' }]
    const result = serverEventSchema.safeParse({ type: 'alias:table', reason: 'sync', entries })
    expect(result.success && result.data).toMatchObject({ entries })
  })

  it('정의 명령은 거부한다', () => {
    expect(defined(INVISIBLE_NAME)).toBe(false)
  })

  it('삭제 명령은 받는다', () => {
    expect(deleted(INVISIBLE_NAME)).toBe(true)
  })
})

describe('줄임말 이름 구조 규칙', () => {
  it.each([
    ['빈 이름', ''],
    ['공백', 'a b'],
    ['#', 'a#b'],
    ['예약 코드', '~!'],
    ['ASCII 15바이트', 'a'.repeat(15)],
    ['한글 섞인 15바이트', `${'가'.repeat(7)}a`],
  ])('%s은 저장과 정의에서 모두 거부한다', (_name, name) => {
    expect(stored(name)).toBe(false)
    expect(defined(name)).toBe(false)
  })

  it.each([
    ['ASCII 14바이트', 'a'.repeat(14)],
    ['한글 14바이트', '가'.repeat(7)],
  ])('%s는 저장과 정의에서 모두 받는다', (_name, name) => {
    expect(stored(name)).toBe(true)
    expect(defined(name)).toBe(true)
  })
})
