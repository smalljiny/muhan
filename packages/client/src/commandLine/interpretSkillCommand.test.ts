// 자기 강화 기술 동사(활보법·신원법·기공집결·살기충전·참선)의 handler 해석(class-self-buff-skills G6·D16).
// 생성 명령은 모두 shared clientCommandSchema를 통과해야 한다.
import { clientCommandSchema, type ClientCommand } from 'shared/protocol'
import { describe, expect, it } from 'vitest'

import { interpretSkillCommand, type SkillHandler } from './interpretSkillCommand.js'
import { tokenizeCommandLine } from './tokenizeCommandLine.js'

describe('interpretSkillCommand', () => {
  it.each<SkillHandler>(['haste', 'pray', 'power', 'accurate', 'meditate'])(
    'handler %s → skill:selfBuff{skill: handler}',
    (handler) => {
      const expected: ClientCommand = { type: 'skill:selfBuff', skill: handler }
      expect(interpretSkillCommand(handler, tokenizeCommandLine('아무개 3 활보법'))).toStrictEqual({
        kind: 'command',
        command: expected,
      })
      expect(clientCommandSchema.safeParse(expected).success).toBe(true)
    },
  )
})
