// 서버가 만드는 promptId는 클라이언트가 session:reply로 되돌려 보내므로 명령의 id 상한 안에 들어야 한다
// (alias-followups 스펙 §3.2). 넘는 id를 만들면 그 질문에 아무도 답할 수 없다.
import { clientCommandSchema } from 'shared/protocol'
import { describe, expect, it } from 'vitest'
import * as sessionModel from './sessionModel.js'

/** `…_PROMPT_ID` 상수와 `…_PROMPT_IDS` 표를 모두 모은다 — 새 상수도 저절로 든다. */
const promptIds = Object.entries(sessionModel).flatMap(([name, value]): unknown[] => {
  if (name.endsWith('_PROMPT_ID')) return [value]
  return name.endsWith('_PROMPT_IDS') ? Object.values(value) : []
})

describe('서버 promptId의 길이', () => {
  it('알려진 promptId가 빠짐없이 모인다', () => {
    expect(promptIds).toEqual(
      expect.arrayContaining([
        sessionModel.SELECT_CHARACTER_PROMPT_ID,
        sessionModel.DELETE_SELECT_PROMPT_ID,
        sessionModel.DELETE_CONFIRM_PROMPT_ID,
        ...Object.values(sessionModel.CREATE_PROMPT_IDS),
      ]),
    )
  })

  it.each(promptIds.map((promptId) => [promptId]))('%s는 64자 안이고 답할 수 있다', (promptId) => {
    expect(String(promptId).length).toBeLessThanOrEqual(64)
    const reply = { type: 'session:reply', promptId, value: '1' }
    expect(clientCommandSchema.safeParse(reply).success).toBe(true)
  })
})
