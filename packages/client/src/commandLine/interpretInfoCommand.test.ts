// 정보 명령(비교·상태·시간, info-compare-status-time 스펙 §3.3·계획 P6)의 입력란 해석 — 이름·서수 2·인자 없음·
// 범위 밖 서수·긴 인자 절단을 단정한다. 생성 명령은 모두 shared clientCommandSchema를 통과해야 한다.
import { clientCommandSchema, type ClientCommand } from 'shared/protocol'
import { describe, expect, it } from 'vitest'

import { INFO_LOCAL_REJECT } from './interpretInfoCommand.js'
import { interpretCommandLine } from './interpretCommandLine.js'

const LONG_NAME = 'ㄱ'.repeat(40)
const TRUNCATED = 'ㄱ'.repeat(32)

describe('interpretCommandLine — 정보 명령 동사', () => {
  it.each<[string, ClientCommand]>([
    // 비교 — 인자가 없으면 빈 target으로 보내 서버가 "무엇을 비교하시려고요?"를 돌려준다.
    ['장검 비교', { type: 'info:query', action: 'compare', target: '장검' }],
    ['장검 2 비교', { type: 'info:query', action: 'compare', target: '장검', ordinal: 2 }],
    ['장검 1 비교', { type: 'info:query', action: 'compare', target: '장검' }],
    ['장검 갑옷 비교', { type: 'info:query', action: 'compare', target: '장검' }],
    ['비교', { type: 'info:query', action: 'compare', target: '' }],
    // 상태 — 인자가 없으면 빈 target으로 보내 서버가 "누구의 상태를 보시겠습니까?"를 돌려준다.
    ['오크 상태', { type: 'info:query', action: 'status', target: '오크' }],
    ['오크 3 상태', { type: 'info:query', action: 'status', target: '오크', ordinal: 3 }],
    ['상태', { type: 'info:query', action: 'status', target: '' }],
    // 시간 — 인자를 모두 버린다(time variant는 strict라 target·ordinal을 싣지 않는다).
    ['시간', { type: 'info:query', action: 'time' }],
    ['아무거나 시간', { type: 'info:query', action: 'time' }],
    ['아무거나 0 시간', { type: 'info:query', action: 'time' }],
    // 봐 — 인자가 없으면 빈 target으로 보내 서버가 현재 방을 보여 준다(info-look-target 스펙 §3.2).
    ['봐', { type: 'info:query', action: 'look', target: '' }],
    ['오크 봐', { type: 'info:query', action: 'look', target: '오크' }],
    ['오크 2 봐', { type: 'info:query', action: 'look', target: '오크', ordinal: 2 }],
    ['나 봐', { type: 'info:query', action: 'look', target: '나' }],
    ['오크 장검 봐', { type: 'info:query', action: 'look', target: '오크' }],
    // 보다·조사도 동사 표에서 같은 handler(look)로 풀린다.
    ['오크 보다', { type: 'info:query', action: 'look', target: '오크' }],
    ['조사', { type: 'info:query', action: 'look', target: '' }],
    ['장검 3 조사', { type: 'info:query', action: 'look', target: '장검', ordinal: 3 }],
  ])('%j → 명령', (line, expected) => {
    expect(interpretCommandLine(line)).toStrictEqual({ kind: 'command', command: expected })
    expect(clientCommandSchema.safeParse(expected).success).toBe(true)
  })

  it.each<[string, ClientCommand]>([
    [`${LONG_NAME} 비교`, { type: 'info:query', action: 'compare', target: TRUNCATED }],
    [`${LONG_NAME} 상태`, { type: 'info:query', action: 'status', target: TRUNCATED }],
    [`${LONG_NAME} 봐`, { type: 'info:query', action: 'look', target: TRUNCATED }],
  ])('33자 이상 인자는 와이어 상한 32자로 자른다(%#)', (line, expected) => {
    expect(interpretCommandLine(line)).toStrictEqual({ kind: 'command', command: expected })
    expect(clientCommandSchema.safeParse(expected).success).toBe(true)
  })

  it.each([
    ['장검 0 비교', INFO_LOCAL_REJECT.compareNotCarried],
    ['장검 100 비교', INFO_LOCAL_REJECT.compareNotCarried],
    ['장검 -1 비교', INFO_LOCAL_REJECT.compareNotCarried],
    ['오크 0 상태', INFO_LOCAL_REJECT.statusNotFound],
    ['오크 100 상태', INFO_LOCAL_REJECT.statusNotFound],
    ['오크 0 봐', INFO_LOCAL_REJECT.lookNotFound],
    ['오크 100 봐', INFO_LOCAL_REJECT.lookNotFound],
    ['오크 0 조사', INFO_LOCAL_REJECT.lookNotFound],
  ])('서수가 와이어 범위 밖인 %j는 보내지 않고 원문으로 로컬 거부한다', (line, message) => {
    expect(interpretCommandLine(line)).toStrictEqual({ kind: 'reject', message })
  })

  it('로컬 거부 문구는 원본 원문이다', () => {
    expect(INFO_LOCAL_REJECT).toStrictEqual({
      compareNotCarried: '당신은 그런 것을 갖고 있지 않습니다.',
      statusNotFound: '그런것은 여기에 없습니다.',
      lookNotFound: '그런 건 보이지 않습니다.',
    })
  })
})
