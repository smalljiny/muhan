// 건강·점수·정보 입력란 해석(status-health-info-commands 스펙 §3.5·D11) — 인자·서수·동사 값을 모두 버리고
// 고정 프레임 { type:'info:query', action }을 보낸다. 입력은 SOV라 마지막 단어가 동사다.
import { clientCommandSchema, type ClientCommand } from 'shared/protocol'
import { describe, expect, it } from 'vitest'

import { interpretCommandLine } from './interpretCommandLine.js'

const HEALTH: ClientCommand = { type: 'info:query', action: 'health' }
const INFO: ClientCommand = { type: 'info:query', action: 'info' }

describe('interpretCommandLine — 건강·점수·정보', () => {
  it.each<[string, ClientCommand]>([
    ['건강', HEALTH],
    ['점수', HEALTH],
    // 원본 health(command4.c:30)는 인자를 읽지 않는다 — 이름·서수를 버린다.
    ['사과 3 건강', HEALTH],
    // 동사 접두 해석은 기존 resolveVerb를 따른다.
    ['건', HEALTH],
    ['정보', INFO],
    // 원본 info(command4.c:234)도 인자를 읽지 않는다.
    ['아무거나 정보', INFO],
    ['정', INFO],
  ])('%j → 고정 프레임', (line, expected) => {
    expect(interpretCommandLine(line)).toStrictEqual({ kind: 'command', command: expected })
    expect(clientCommandSchema.safeParse(expected).success).toBe(true)
  })
})
