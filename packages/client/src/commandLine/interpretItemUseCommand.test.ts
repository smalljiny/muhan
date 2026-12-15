// 아이템 사용 동사(마셔·먹어·읽어·zap·사용, #205 G7·T12.1)의 입력란 해석 — 동사 5개 × (대상 있음·없음·서수) 표.
// 생성 명령은 모두 shared clientCommandSchema를 통과해야 한다.
import { clientCommandSchema, type ClientCommand } from 'shared/protocol'
import { describe, expect, it } from 'vitest'

import { interpretCommandLine } from './interpretCommandLine.js'
import { ITEM_USE_LOCAL_REJECT } from './interpretItemUseCommand.js'

const LONG_NAME = 'ㄱ'.repeat(40)
const TRUNCATED = 'ㄱ'.repeat(32)

describe('interpretCommandLine — 아이템 사용 동사', () => {
  it.each<[string, ClientCommand]>([
    // 마셔·먹어 — 물약은 주문 대상을 받지 않아 셋째 단어를 버린다.
    ['마셔', { type: 'item:drink' }],
    ['회복약 마셔', { type: 'item:drink', target: '회복약' }],
    ['회복약 2 마셔', { type: 'item:drink', target: '회복약', ordinal: 2 }],
    ['회복약 생쥐 마셔', { type: 'item:drink', target: '회복약' }],
    ['먹어', { type: 'item:drink' }],
    ['회복약 먹어', { type: 'item:drink', target: '회복약' }],
    ['회복약 3 먹어', { type: 'item:drink', target: '회복약', ordinal: 3 }],
    // 읽어 — 셋째 단어는 주문 대상(castTarget·castOrdinal)이다.
    ['읽어', { type: 'item:read' }],
    ['두루마리 읽어', { type: 'item:read', target: '두루마리' }],
    ['두루마리 2 읽어', { type: 'item:read', target: '두루마리', ordinal: 2 }],
    ['두루마리 생쥐 읽어', { type: 'item:read', target: '두루마리', castTarget: '생쥐' }],
    [
      '두루마리 2 생쥐 3 읽어',
      { type: 'item:read', target: '두루마리', ordinal: 2, castTarget: '생쥐', castOrdinal: 3 },
    ],
    // zap — 대문자도 소문자로 읽는다(lowercize).
    ['zap', { type: 'item:zap' }],
    ['지팡이 zap', { type: 'item:zap', target: '지팡이' }],
    ['지팡이 2 ZAP', { type: 'item:zap', target: '지팡이', ordinal: 2 }],
    [
      '지팡이 생쥐 2 zap',
      { type: 'item:zap', target: '지팡이', castTarget: '생쥐', castOrdinal: 2 },
    ],
    // 사용 — 대상 단어를 그대로 싣는다(물약이면 서버가 버린다). `모두`는 all로만 보낸다.
    ['사용', { type: 'item:use' }],
    ['목탁 사용', { type: 'item:use', target: '목탁' }],
    ['목탁 2 사용', { type: 'item:use', target: '목탁', ordinal: 2 }],
    ['목탁 생쥐 사용', { type: 'item:use', target: '목탁', castTarget: '생쥐' }],
    ['목탁 생쥐 4 사용', { type: 'item:use', target: '목탁', castTarget: '생쥐', castOrdinal: 4 }],
    ['모두 사용', { type: 'item:use', all: true }],
    ['모두 3 생쥐 사용', { type: 'item:use', all: true }],
  ])('%j → 명령', (line, expected) => {
    const result = interpretCommandLine(line)
    expect(result).toStrictEqual({ kind: 'command', command: expected })
    expect(clientCommandSchema.safeParse(expected).success).toBe(true)
  })

  it('아이템 이름과 주문 대상 이름을 와이어 상한 32자로 자른다', () => {
    expect(interpretCommandLine(`${LONG_NAME} ${LONG_NAME} 읽어`)).toStrictEqual({
      kind: 'command',
      command: { type: 'item:read', target: TRUNCATED, castTarget: TRUNCATED },
    })
  })

  it('서수 1은 생략한다', () => {
    expect(interpretCommandLine('두루마리 1 생쥐 1 읽어')).toStrictEqual({
      kind: 'command',
      command: { type: 'item:read', target: '두루마리', castTarget: '생쥐' },
    })
  })

  it.each([
    ['회복약 0 마셔', ITEM_USE_LOCAL_REJECT.drinkNotFound],
    ['회복약 100 먹어', ITEM_USE_LOCAL_REJECT.drinkNotFound],
    ['두루마리 0 읽어', ITEM_USE_LOCAL_REJECT.readNotFound],
    ['지팡이 -1 zap', ITEM_USE_LOCAL_REJECT.zapNotFound],
    ['목탁 0 사용', ITEM_USE_LOCAL_REJECT.useNothing],
  ])('아이템 서수가 와이어 범위 밖인 %j는 원문으로 로컬 거부한다', (line, message) => {
    expect(interpretCommandLine(line)).toStrictEqual({ kind: 'reject', message })
  })

  it.each(['두루마리 생쥐 0 읽어', '지팡이 생쥐 100 zap', '목탁 생쥐 0 사용'])(
    '주문 대상 서수가 범위 밖인 %j는 대상 없음 원문으로 로컬 거부한다',
    (line) => {
      expect(interpretCommandLine(line)).toStrictEqual({
        kind: 'reject',
        message: ITEM_USE_LOCAL_REJECT.castTargetNotFound,
      })
    },
  )

  it('로컬 거부 문구는 원본 원문이다', () => {
    expect(ITEM_USE_LOCAL_REJECT).toStrictEqual({
      drinkNotFound: '그런것은 존재하지 않습니다.',
      readNotFound: ' 그런것이 존재하지 않습니다.',
      zapNotFound: '그런것이 존재하지 않습니다.',
      useNothing: '무엇을 사용하시려구요?',
      castTargetNotFound: '그런 것은 여기에 존재하지 않습니다.',
    })
  })
})
