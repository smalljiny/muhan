import { describe, expect, it } from 'vitest'
import { HELP_COMMAND_NO } from 'shared/protocol'

import { ORACLE_VERB_TABLE } from './oracleVerbTable'

// 동사 표와 명령 번호 표의 교차 검사(help-welcome-commands 스펙 §3.3). 클라이언트가 도움말 주제로 고른 handler는
// 서버가 HELP_COMMAND_NO로 명령 문서를 찾으므로, 두 표는 원본 cmdlist(global.c:203-557)의 같은 handler 집합이다.

describe('ORACLE_VERB_TABLE ↔ HELP_COMMAND_NO', () => {
  it('동사 표의 handler 집합과 명령 번호 표의 키 집합이 같다', () => {
    const verbHandlers = new Set(ORACLE_VERB_TABLE.map((entry) => entry.handler))
    const numbered = new Set(Object.keys(HELP_COMMAND_NO))
    expect([...verbHandlers].sort()).toEqual([...numbered].sort())
  })
})
