// 사용자정보 입력란 해석(user-finger-lookup 스펙 §3.7, D17). interpretCommandLine을 거쳐 동사 표의
// `사용자정보`가 고른 handler로 해석되는지 본다.
import { clientCommandSchema } from 'shared/protocol'
import { describe, expect, it } from 'vitest'

import { interpretCommandLine } from './interpretCommandLine.js'
import { FINGER_NAME_MAX } from './interpretFingerCommand.js'

const NO_SUCH_USER = { kind: 'reject', message: '그런 사용자는 없습니다.' }

function lookup(name: string) {
  return { kind: 'command', command: { type: 'finger:lookup', name } }
}

describe('interpretFingerCommand', () => {
  it.each([
    // 인자 없음(command11.c:405-408)의 거부 문구는 서버가 낸다.
    ['인자 없음은 빈 이름', '사용자정보', ''],
    ['동사의 서수만 있는 줄도 인자 없음', '2 사용자정보', ''],
    ['기본', '철수 사용자정보', '철수'],
    ['줄 앞뒤 인자 공백', '  철수   사용자정보', '철수'],
    ['서수는 버린다', '철수#2 사용자정보', '철수'],
    ['띄어 쓴 서수도 버린다', '철수 3 사용자정보', '철수'],
    ['범위 밖 서수도 버린다', '철수 -1 사용자정보', '철수'],
    ['뒤 인자는 버린다', '철수 영희 사용자정보', '철수'],
    // 첫 글자 대문자화는 서버의 이름 찾기가 맡는다(ASCII 접기).
    ['ASCII는 토크나이저가 소문자로 바꾼다', 'Bob 사용자정보', 'bob'],
    ['이름 금지 문자는 지운다', '철\u200d수 사용자정보', '철수'],
  ])('%s', (_name, line, name) => {
    expect(interpretCommandLine(line)).toEqual(lookup(name))
  })

  it('이름 금지 문자뿐이면 거부한다', () => {
    expect(interpretCommandLine('\u200b\u200c 사용자정보')).toEqual(NO_SUCH_USER)
  })

  it('금지 문자뿐인 첫 인자 대신 뒤 인자를 쓰지 않는다', () => {
    expect(interpretCommandLine('\u200b 철수 사용자정보')).toEqual(NO_SUCH_USER)
  })

  it('40자까지 보내고 41자는 거부한다', () => {
    const longest = '가'.repeat(FINGER_NAME_MAX)
    expect(interpretCommandLine(`${longest} 사용자정보`)).toEqual(lookup(longest))
    expect(interpretCommandLine(`${longest}나 사용자정보`)).toEqual(NO_SUCH_USER)
  })

  it('길이는 금지 문자를 지운 뒤에 잰다', () => {
    const longest = '가'.repeat(FINGER_NAME_MAX)
    expect(interpretCommandLine(`\u200b${longest} 사용자정보`)).toEqual(lookup(longest))
  })

  it('이름 상한은 와이어 스키마의 상한과 같다', () => {
    const passes = (length: number) =>
      clientCommandSchema.safeParse({ type: 'finger:lookup', name: 'a'.repeat(length) }).success
    expect(FINGER_NAME_MAX).toBe(40)
    expect(passes(FINGER_NAME_MAX)).toBe(true)
    expect(passes(FINGER_NAME_MAX + 1)).toBe(false)
  })
})
