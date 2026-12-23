import { describe, it, expect } from 'vitest'
import {
  ALIAS_BODY_MAX,
  aliasDefineCommandSchema,
  aliasDeleteCommandSchema,
  characterSchema,
  serverEventSchema,
  type Character,
} from '../index.js'

/**
 * 줄임말 이름의 저장 규칙과 와이어 규칙 분리(name-invisible-char-hardening 스펙 §3.5·D9).
 * 저장 문서는 이름의 구조·길이만 보고, 이름 금지 문자는 정의 명령만 막는다. 삭제 명령은 저장된 이름을
 * 지울 수 있게 받는다(stored-name-rule-gaps 스펙 §3.2). 본문도 저장 문서와 표는 길이만 보고, 본문 금지
 * 문자는 정의 명령만 막는다(stored-alias-body-rule 스펙 §3.1).
 */
const INVISIBLE_NAME = 'a\uFE0F'

function characterWithAlias(name: string, body = '북'): Character {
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
    aliases: [{ name, body }],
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

const parseStoredBody = (body: string) => characterSchema.safeParse(characterWithAlias('ㄱ', body))
const parseTableBody = (body: string) =>
  serverEventSchema.safeParse({
    type: 'alias:table',
    reason: 'sync',
    entries: [{ name: 'ㄱ', body }],
  })
const parseDefinedBody = (body: string) =>
  aliasDefineCommandSchema.safeParse({ type: 'alias:define', name: 'ㄱ', body })

describe('본문 금지 문자가 든 줄임말 본문', () => {
  const FORBIDDEN_BODIES = [
    ['제어문자', '공\u0007격'],
    ['양방향 서식 문자', '공\u202E격'],
    ['폭 0 문자', '공\u200B격'],
  ] as const

  it.each(FORBIDDEN_BODIES)('%s: 캐릭터 문서는 값 그대로 로드한다', (_name, body) => {
    const result = parseStoredBody(body)
    expect(result.success && result.data.aliases).toEqual([{ name: 'ㄱ', body }])
  })

  it.each(FORBIDDEN_BODIES)('%s: alias:table은 값 그대로 싣는다', (_name, body) => {
    const result = parseTableBody(body)
    expect(result.success && result.data).toMatchObject({ entries: [{ name: 'ㄱ', body }] })
  })

  it.each(FORBIDDEN_BODIES)('%s: 정의 명령은 거부한다', (_name, body) => {
    expect(parseDefinedBody(body).success).toBe(false)
  })
})

describe('줄임말 본문 길이 규칙', () => {
  it.each([
    ['빈 본문', '', false],
    ['1자 본문', '북', true],
    ['256자 본문', 'a'.repeat(ALIAS_BODY_MAX), true],
    ['257자 본문', 'a'.repeat(ALIAS_BODY_MAX + 1), false],
  ])('%s의 판정이 문서·표·정의에서 같다', (_name, body, accepted) => {
    expect(parseStoredBody(body).success).toBe(accepted)
    expect(parseTableBody(body).success).toBe(accepted)
    expect(parseDefinedBody(body).success).toBe(accepted)
  })
})
