import { describe, it, expect } from 'vitest'
import { serverEventSchema } from 'shared'
import type { StoredMemo } from './memoStore.js'
import { toMemoView } from './memoService.js'

/**
 * 보낸이 이름의 송출 정규화(stored-name-rule-gaps 스펙 §3.3). 저장 스키마는 이름의 금지 문자를
 * 검사하지 않으므로(#338) 규칙보다 먼저 저장된 이름이 있을 수 있다. 우편과 같은 규칙을 따르므로
 * 사례도 `mailService.senderName.test.ts`와 같다.
 */

const NOW = new Date('2026-12-21T05:00:00.000Z')

function storedMemo(senderName: string, i: number): StoredMemo {
  return { _id: `m${i}`, senderId: `s${i}`, senderName, sentAt: NOW, text: '안녕' }
}

/** 저장된 이름들로 메모 목록을 만들어 나간 이름을 돌려준다. 이벤트가 와이어 스키마를 통과하는지도 본다. */
function sentNames(...senderNames: string[]): string[] {
  const memos = senderNames.map(storedMemo).map(toMemoView)
  const event = serverEventSchema.parse({ type: 'memo:delivered', memos })
  if (event.type !== 'memo:delivered') throw new Error('메모 이벤트가 아니다')
  return event.memos.map((memo) => memo.sender)
}

describe('toMemoView — 보낸이 이름의 송출', () => {
  it.each([
    ['제어문자', '철\u0007수', '철수'],
    ['양방향 서식 문자', '\u202E철수\u202C', '철수'],
    ['ZWJ', '철\u200D수', '철수'],
    ['폭 0 문자', '철\u200B수', '철수'],
    ['짝 없는 서로게이트', '철수\uD83D', '철수'],
  ])('%s를 지운다', (_name, stored, sent) => {
    expect(sentNames(stored)).toEqual([sent])
  })

  it.each([
    ['금지 문자뿐', '\u200B\u202E\u0007'],
    ['지운 뒤 공백뿐', ' \u200B '],
    ['공백뿐', '  '],
    ['자른 뒤 공백뿐', `${' '.repeat(64)}철수`],
  ])('%s인 이름은 "누군가"로 나간다', (_name, stored) => {
    expect(sentNames(stored)).toEqual(['누군가'])
  })

  it('64자 경계의 이모지를 반쪽으로 자르지 않는다', () => {
    const head = '가'.repeat(63)
    expect(sentNames(`${head}\u{1F600}`, `${head}\u{1F600}나`)).toEqual([
      `${head}\u{1F600}`,
      `${head}\u{1F600}`,
    ])
  })

  it('지운 다음에 자른다 — 금지 문자는 64자에 들지 않는다', () => {
    expect(sentNames(`\u200B${'가'.repeat(65)}`)).toEqual(['가'.repeat(64)])
  })

  it('금지 문자가 없는 이름은 앞뒤 공백까지 그대로다', () => {
    const names = ['철수', 'Kim', '김 철수', ' 철수 ', '\u{1F600}철수']
    expect(sentNames(...names)).toEqual(names)
  })

  it('이름이 깨진 메모와 정상 메모가 함께 있으면 둘 다 나간다', () => {
    expect(sentNames('\u200B', '영희', '철\u202E수')).toEqual(['누군가', '영희', '철수'])
  })
})
