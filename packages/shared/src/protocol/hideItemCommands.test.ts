import { describe, it, expect } from 'vitest'
import { COMMAND_ID_MAX, COMMAND_ORDINAL_MAX, COMMAND_TARGET_MAX } from './payloads.js'
import { clientCommandSchema } from '../index.js'

/**
 * 물건 숨기기 명령(`world:hideItem`, hide-room-object 스펙 §3.1). 지목 필드의 규칙과 상한은 줍기 명령
 * (`item:get`)과 같아야 하므로, 같은 필드를 두 명령에 실어 판정을 나란히 단언한다. 줍기에만 있는 `all`은 없다.
 */

const accepts = (type: string, fields: Record<string, unknown>): boolean =>
  clientCommandSchema.safeParse({ type, ...fields }).success

describe('world:hideItem 명령', () => {
  it.each([
    ['이름만', { target: '사과' }],
    ['이름과 서수', { target: '사과', ordinal: 2 }],
    ['id만', { instanceId: 'room-1:0' }],
    ['이름과 상관 키', { target: '사과', id: 'h1' }],
    ['id와 상관 키', { instanceId: 'room-1:0', id: 'h1' }],
  ])('%s를 받아 입력과 같은 값으로 돌려준다', (_label, fields) => {
    const command = { type: 'world:hideItem', ...fields }
    expect(clientCommandSchema.parse(command)).toEqual(command)
  })

  describe('지목 규칙과 상한이 item:get과 같다', () => {
    const long = (length: number): string => 'a'.repeat(length)

    it.each([
      ['이름 상한', { target: long(COMMAND_TARGET_MAX) }, true],
      ['이름 상한 초과', { target: long(COMMAND_TARGET_MAX + 1) }, false],
      ['빈 이름', { target: '' }, false],
      ['서수 하한', { target: '사과', ordinal: 1 }, true],
      ['서수 하한 미만', { target: '사과', ordinal: 0 }, false],
      ['서수 상한', { target: '사과', ordinal: COMMAND_ORDINAL_MAX }, true],
      ['서수 상한 초과', { target: '사과', ordinal: COMMAND_ORDINAL_MAX + 1 }, false],
      ['정수가 아닌 서수', { target: '사과', ordinal: 1.5 }, false],
      ['id 상한', { instanceId: long(COMMAND_ID_MAX) }, true],
      ['id 상한 초과', { instanceId: long(COMMAND_ID_MAX + 1) }, false],
      ['빈 id', { instanceId: '' }, false],
      ['지목 없음', {}, false],
      ['이름과 id 둘 다', { target: '사과', instanceId: 'room-1:0' }, false],
      ['서수만', { ordinal: 2 }, false],
      ['id와 서수', { instanceId: 'room-1:0', ordinal: 2 }, false],
      ['null 이름', { target: null }, false],
      ['미지 키', { target: '사과', extra: 1 }, false],
    ])('%s', (_label, fields, accepted) => {
      expect(accepts('item:get', fields)).toBe(accepted)
      expect(accepts('world:hideItem', fields)).toBe(accepted)
    })
  })

  it('줍기에만 있는 all 지목은 거부한다', () => {
    expect(accepts('item:get', { all: true })).toBe(true)
    expect(accepts('world:hideItem', { all: true })).toBe(false)
    expect(accepts('world:hideItem', { target: '사과', all: true })).toBe(false)
  })

  it('자기 은신 명령은 여전히 지목을 받지 않는다', () => {
    expect(accepts('world:hide', {})).toBe(true)
    expect(accepts('world:hide', { target: '사과' })).toBe(false)
  })
})
