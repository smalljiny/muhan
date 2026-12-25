import { describe, expect, it } from 'vitest'
import type { ServerEvent } from 'shared/protocol'

import { describeEvent } from './describeEvent'
import { describeTitleDescriptionEvent } from './describeTitleDescriptionEvent'

// 칭호·묘사 결과 이벤트의 로그 문구 표(title-description-commands 스펙 §3.7). 원문의 앞뒤 줄바꿈은 버린다.
// 검사(4)·레벨 5의 직업·레벨 칭호는 "백정"이다.

type TitleEvent = Extract<ServerEvent, { type: 'character:title' }>

// 한글 20자(40바이트). 35바이트에서 자르면 반쪽 글자를 내지 않아 17자(34바이트)다(alias.c:426-429).
const LONG_TITLE = '가나다라마바사아자차카타파하거너더러머버'

function title(change: TitleEvent['change'], value: string | null): TitleEvent {
  return { type: 'character:title', change, name: '철수', class: 4, level: 5, title: value }
}

type Case = readonly [string, ServerEvent, string]

describe('describeTitleDescriptionEvent 원문 문구', () => {
  const cases: readonly Case[] = [
    ['T1 alias.c:331 칭호 없음', title('current', null), '당신은 백정 철수입니다.'], // alias.c:331
    [
      'T1 alias.c:331·426-429 40바이트 칭호',
      title('current', LONG_TITLE),
      '당신은 가나다라마바사아자차카타파하거너더 철수입니다.', // alias.c:331
    ],
    [
      'T4 alias.c:344 40바이트 칭호 설정',
      title('set', LONG_TITLE),
      '당신은 이제부터 가나다라마바사아자차카타파하거너더 철수입니다.', // alias.c:344
    ],
    [
      'T4 alias.c:344 색 코드 칭호',
      title('set', '{빨무한}검객'),
      '당신은 이제부터 무한검객 철수입니다.', // alias.c:344
    ],
    ['X3 alias.c:368 칭호삭제', title('cleared', null), '당신은 이제부터 백정 철수입니다.'], // alias.c:368
    [
      'X3 alias.c:368 칭호삭제는 title 값을 보지 않는다',
      title('cleared', LONG_TITLE),
      '당신은 이제부터 백정 철수입니다.', // alias.c:368
    ],
    [
      'D2 command12.c:482 묘사 지움',
      { type: 'character:described', description: '' },
      '당신은 서 있습니다.', // command12.c:482
    ],
    [
      'D5 command12.c:496 묘사 설정',
      { type: 'character:described', description: '웃으며 ' },
      '당신은 이제부터 웃으며 서 있습니다.', // command12.c:496
    ],
  ]

  it.each(cases)('%s', (_label, event, expected) => {
    expect(describeTitleDescriptionEvent(event)).toBe(expected)
    expect(describeEvent(event)).toBe(expected)
  })
})

describe('describeTitleDescriptionEvent 그 밖 이벤트', () => {
  it('칭호·묘사 이벤트가 아니면 undefined', () => {
    expect(describeTitleDescriptionEvent({ type: 'forge:made' })).toBe(undefined)
    expect(describeTitleDescriptionEvent({ type: 'progress:classChanged' })).toBe(undefined)
  })
})
