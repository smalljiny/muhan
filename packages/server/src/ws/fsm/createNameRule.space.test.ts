import { describe, it, expect } from 'vitest'
import { serverEventSchema } from 'shared'
import {
  CREATE_CONFIRM_VALUE,
  CREATE_PROMPT_IDS,
  decideCreateInput,
  type CreateCollected,
} from './sessionFsm.js'
import type { CreateDecision } from './sessionDeciders.js'

/**
 * 생성 이름의 공백 규칙 — 앞뒤 공백은 지우고 받고, 안쪽 공백은 거부한다. 화자 이름 계약
 * (chat:said.speakerName)은 이미 있는 이름을 위해 안쪽 공백을 계속 받는다. 앞뒤 공백이 없는 이름이면
 * 두 판정은 안쪽 공백에서만 갈린다. 그 밖의 문자에서 두 판정이 같다는 단언은 createNameRule.cross.test.ts가 맡는다.
 */

const SPACES: readonly (readonly [string, string])[] = [
  ['U+0020', '\u0020'],
  ['U+00A0', '\u00A0'],
  ['U+1680', '\u1680'],
  ['U+2000', '\u2000'],
  ['U+200A', '\u200A'],
  ['U+202F', '\u202F'],
  ['U+205F', '\u205F'],
  ['U+3000', '\u3000'],
]

const REJECT: CreateDecision = { kind: 'reject', code: 'session_state' }

function answerName(name: string): CreateDecision {
  return decideCreateInput(
    { step: 'name', collected: {} },
    { type: 'session:reply', promptId: CREATE_PROMPT_IDS.name, value: name },
  )
}

/** 이름만 바꾼 완성 누적 값으로 확인 단계에 승인 답을 보낸다. */
function confirmWithName(name: string): CreateDecision {
  const collected: CreateCollected = {
    name,
    gender: 1,
    class: 2,
    stats: [12, 10, 11, 13, 4],
    weapon: 3,
    alignment: 1,
    race: 5,
  }
  return decideCreateInput(
    { step: 'confirm', collected },
    { type: 'session:reply', promptId: CREATE_PROMPT_IDS.confirm, value: CREATE_CONFIRM_VALUE },
  )
}

function speakerNameAccepted(name: string): boolean {
  return serverEventSchema.safeParse({
    type: 'chat:said',
    channel: 'say',
    speakerCharacterId: 'char-1',
    speakerName: name,
    text: '안녕',
  }).success
}

describe('생성 이름의 공백', () => {
  it.each(SPACES)('%s가 안쪽에 있으면 이름 단계가 거부한다', (_label, space) => {
    expect(answerName(`가${space}람`)).toEqual(REJECT)
  })

  it.each(SPACES)('%s가 앞뒤에만 있으면 지우고 받는다', (_label, space) => {
    expect(answerName(`${space}가람${space}`)).toEqual({
      kind: 'advance',
      nextStep: 'gender',
      collected: { name: '가람' },
    })
  })

  it.each(SPACES)('%s가 안쪽에 든 이름의 누적 값은 확인 단계가 거부한다', (_label, space) => {
    expect(confirmWithName(`가${space}람`)).toEqual(REJECT)
  })

  it('같은 누적 값에 공백 없는 이름이면 확인 단계가 받는다', () => {
    expect(confirmWithName('가람')).toMatchObject({ kind: 'complete', dto: { name: '가람' } })
  })

  it.each(SPACES)('%s가 안쪽에 든 이름은 만들 수 없지만 화자 이름 계약은 통과한다', (_label, space) => {
    const name = `가${space}람`
    expect(speakerNameAccepted(name)).toBe(true)
    expect(answerName(name).kind).toBe('reject')
  })
})
