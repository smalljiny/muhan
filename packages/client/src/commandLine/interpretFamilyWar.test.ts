// 선전포고 입력란 해석(family-war 스펙 §3.2·§3.4) — 원본은 call_war(special1.c:178-256)다.
// 인자가 정확히 하나일 때만 대상을 싣는다. 두목 판정(W1)이 대상 없음(W2)보다 먼저라 빈 대상도 보낸다.
import { CHARACTER_NAME_MAX, clientCommandSchema } from 'shared/protocol'
import { describe, expect, it } from 'vitest'

import { interpretCommandLine } from './interpretCommandLine.js'

const LONGEST = '가'.repeat(CHARACTER_NAME_MAX)
const TOO_LONG = `${LONGEST}가`

describe('선전포고 해석', () => {
  it.each([
    ['선전포고', ''],
    ['   선전포고', ''],
    ['낭인 선전포고', '낭인'],
    // 토크나이저가 ASCII를 소문자로 바꾼다. 서버가 대소문자를 가리지 않고 찾는다.
    ['Wolf 선전포고', 'wolf'],
    ['낭인 사악파 선전포고', ''],
    ['낭인 사악파 무영문 선전포고', ''],
    // 다른 패거리 명령처럼 서수는 버리고 인자 수에도 들지 않는다.
    ['낭인 2 선전포고', '낭인'],
    ['2 선전포고', ''],
    [`${LONGEST} 선전포고`, LONGEST],
    // 둘 이상이면 길이를 보지 않는다.
    [`${TOO_LONG} 낭인 선전포고`, ''],
    [`낭인 ${TOO_LONG} 선전포고`, ''],
  ])('%j는 대상 %j로 보낸다', (line, target) => {
    const command = { type: 'family:war', target }
    expect(interpretCommandLine(line)).toEqual({ kind: 'command', command })
    expect(clientCommandSchema.safeParse(command).success).toBe(true)
  })

  it('이름 상한을 넘는 대상은 보내지 않고 거부한다', () => {
    expect(interpretCommandLine(`${TOO_LONG} 선전포고`)).toEqual({
      kind: 'reject',
      message: '그런 패거리는 없습니다.',
    })
  })
})
