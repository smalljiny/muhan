import { describe, expect, it } from 'vitest'

import { describeWho } from './describeWhoEvent'

// 상세 누구의 패거리 열 — 이름 앞 4바이트를 EUC-KR 폭으로 그린다(command5.c:470-478 `[%-4.4s] `·`[중립] `).

describe('describeWho 패거리 열(command5.c:470-478)', () => {
  it.each([
    ['한글 두 글자는 그대로다', 1, '낭인', '[낭인]'],
    ['한글 세 글자는 두 글자로 자른다', 1, '무영문', '[무영]'],
    ['ASCII는 네 글자로 자른다', 1, 'abcdef', '[abcd]'],
    ['4바이트보다 짧으면 공백으로 채운다', 1, 'ab', '[ab  ]'],
    ['한글이 경계에 걸리면 통째로 빼고 공백으로 채운다', 1, 'a사악', '[a사 ]'],
    ['번호만 있고 이름을 모르면 중립이다', 1, null, '[중립]'],
    ['소속이 없으면 중립이다', null, null, '[중립]'],
  ])('%s', (_label, familyId, familyName, expected) => {
    const player = { name: '홍길동', marked: false, level: 5, class: 2, race: 5 }
    const text = describeWho({
      type: 'info:result',
      action: 'who',
      layout: 'wide',
      players: [{ ...player, familyId, familyName }],
    })

    expect(text.split('\n')[2]).toBe(`홍길동           [ 05 ] 권법 인간족   ${expected} 초보`)
  })
})
