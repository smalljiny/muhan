// 메모 입력란 해석(offline-memo-notes 스펙 §3.6). interpretCommandLine을 거쳐 동사 표의 `메모`가
// 고른 handler로 해석되는지 본다.
import { MEMO_LINE_MAX_BYTES, MEMO_RECIPIENT_MAX, MEMO_TEXT } from 'shared/protocol'
import { describe, expect, it } from 'vitest'

import { interpretCommandLine } from './interpretCommandLine.js'

function memo(recipient: string, text: string) {
  return { kind: 'command', command: { type: 'memo:write', recipient, text } }
}

describe('interpretMemoCommand', () => {
  it.each(['메모', '철수 메모', '철수#2 메모'])('인자가 둘보다 적으면 거부한다: %s', (line) => {
    expect(interpretCommandLine(line)).toEqual({
      kind: 'reject',
      message: '누구에게 어떤 메모를 남기시려고요?',
    })
  })

  it('받는 사람이 이름 금지 문자뿐이면 거부한다', () => {
    expect(interpretCommandLine('\u200b\u200c 안녕 메모')).toEqual({
      kind: 'reject',
      message: MEMO_TEXT.noSuchUser,
    })
    expect(MEMO_TEXT.noSuchUser).toBe('그런 사용자는 없습니다.')
  })

  it.each([
    ['기본', '철수 안녕 메모', '철수', '안녕'],
    ['서수는 버린다', '철수#2 안녕 메모', '철수', '안녕'],
    // 받는 사람은 토크나이저가 소문자로 바꾼 값이다. 대문자화는 서버가 맡는다.
    ['본문 대소문자를 지킨다', 'Bob Hello World 메모', 'bob', 'Hello World'],
    ['본문 앞 공백만 버린다', '철수   안녕   하세요 메모', '철수', '안녕   하세요'],
    ['줄 앞 공백', '  철수 안녕 메모', '철수', '안녕'],
    ['본문 제어문자는 공백 하나', '철수 안녕\t\u0007하세요 메모', '철수', '안녕 하세요'],
    ['이름 금지 문자는 지운다', '철\u200d수 안녕 메모', '철수', '안녕'],
    ['토크나이저 인자 상한을 넘는 본문', '철수 a b c d e f g h 메모', '철수', 'a b c d e f g h'],
    // 빈 본문 판정(W7)은 받는 사람 확인 뒤에 서버가 한다.
    ['정규화하면 비는 본문', '철수 \u200b 메모', '철수', ''],
    ['`#`로만 나뉘어 본문 자리가 없는 줄', '철수#안녕 메모', '철수', ''],
    // 원본처럼 본문은 줄의 첫 공백 뒤다 — 받는 사람 토큰의 위치와 무관하다.
    ['`#`로 붙은 낱말은 본문에 들지 않는다', '철수#안녕 하세요 메모', '철수', '하세요'],
    ['줄 앞 서수 뒤는 이름까지 본문이다', '2 철수 안녕 메모', '철수', '철수 안녕'],
  ])('%s', (_name, line, recipient, text) => {
    expect(interpretCommandLine(line)).toEqual(memo(recipient, text))
  })

  it('한글 41자 본문은 80바이트(40자)로 자른다', () => {
    expect(interpretCommandLine(`철수 ${'가'.repeat(41)} 메모`)).toEqual(
      memo('철수', '가'.repeat(MEMO_LINE_MAX_BYTES / 2)),
    )
  })

  it('폭을 넘기는 글자는 반쪽으로 자르지 않는다', () => {
    const kept = `a${'가'.repeat(39)}`
    expect(interpretCommandLine(`철수 ${kept}나 메모`)).toEqual(memo('철수', kept))
  })

  it('받는 사람을 와이어 상한 안에서 코드 포인트 단위로 자른다', () => {
    const kept = '가'.repeat(MEMO_RECIPIENT_MAX - 1)
    expect(interpretCommandLine(`${kept}나다 안녕 메모`)).toEqual(memo(`${kept}나`, '안녕'))
    expect(interpretCommandLine(`${kept}😀 안녕 메모`)).toEqual(memo(kept, '안녕'))
  })
})
