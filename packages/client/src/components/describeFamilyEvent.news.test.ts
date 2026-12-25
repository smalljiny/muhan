import { describe, expect, it } from 'vitest'

import { describeEvent } from './describeEvent'

// 패거리말·패거리공지 표시 문구(family-talk-news 스펙 §3.5·§3.6). 기대값은 FAMILY_TEXT 대신 원문 리터럴로 적는다.

describe('패거리말', () => {
  it('이름과 본문을 원문 모양으로 그린다 (command11.c:764)', () => {
    const text = describeEvent({
      type: 'family:said',
      speakerCharacterId: 'c1',
      speakerName: '가람',
      text: '안녕',
    })
    expect(text).toBe('가람>>> 안녕')
  })
})

describe('패거리공지', () => {
  it('머리줄·빈 줄·본문 순서이고 본문의 빈 줄과 앞 공백을 남긴다 (post.c:371)', () => {
    const text = describeEvent({ type: 'family:newsShown', lines: ['  모여라', '', '끝 '] })
    expect(text).toBe('                      === 패거리 공지 ===\n\n  모여라\n\n끝 ')
  })

  it('쓰기 시작은 탈퇴 확인이 아니라 공지 질문을 보인다 (post.c:316)', () => {
    expect(describeEvent({ type: 'family:composing', step: 'news' })).toBe('패거리 공지:')
  })

  it.each([
    { kind: 'newsWritten', expected: '공지를 남겼습니다.' },
    { kind: 'newsDeleted', expected: '공지 내용을 지웠습니다.' },
  ] as const)('결과 $kind (post.c:364·:330)', ({ kind, expected }) => {
    expect(describeEvent({ type: 'family:result', result: { kind } })).toBe(expected)
  })
})
