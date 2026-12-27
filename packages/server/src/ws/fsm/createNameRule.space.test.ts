import { describe, it, expect } from 'vitest'
import { serverEventSchema } from 'shared'
import { CREATE, nameRejected, openSelect } from './characterRequests.testutil.js'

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

/** 만들기 명령에 이름을 실어 보낸 연결. */
async function answerName(name: string) {
  const s = openSelect()
  await s.send({ ...CREATE, name })
  return s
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
  it.each(SPACES)('%s가 안쪽에 있으면 space로 거부하고 만들지 않는다', async (_label, space) => {
    const s = await answerName(`가${space}람`)
    expect(s.events).toEqual([nameRejected('space')])
    expect(s.auth.createCharacter).not.toHaveBeenCalled()
  })

  it.each(SPACES)('%s가 앞뒤에만 있으면 지우고 받는다', async (_label, space) => {
    const s = await answerName(`${space}가람${space}`)
    expect(s.auth.createCharacter.mock.calls[0]?.[1].name).toBe('가람')
  })

  it.each(SPACES)(
    '%s가 안쪽에 든 이름은 만들 수 없지만 화자 이름 계약은 통과한다',
    async (_label, space) => {
      const name = `가${space}람`
      expect(speakerNameAccepted(name)).toBe(true)
      expect((await answerName(name)).auth.createCharacter).not.toHaveBeenCalled()
    },
  )
})
