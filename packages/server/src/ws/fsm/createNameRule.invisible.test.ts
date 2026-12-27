import { describe, it, expect } from 'vitest'
import { serverEventSchema } from 'shared'
import { CREATE, nameRejected, openSelect } from './characterRequests.testutil.js'

/**
 * 보이지 않는 문자가 든 생성 이름(name-invisible-char-hardening 스펙 §3.10) — 캐릭터 생성과
 * chat:said.speakerName이 같은 판정을 내는지 본다. 기존 금지 문자는 createNameRule.cross.test.ts가,
 * 두 판정이 갈리는 안쪽 공백은 createNameRule.space.test.ts가, 이어진 결합 문자는 sessionFsm.stackedMarks.test.ts가
 * 맡는다.
 */
async function createReply(name: string) {
  const s = openSelect()
  await s.send({ ...CREATE, name })
  return s.events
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

describe('보이지 않는 문자가 든 캐릭터 이름', () => {
  it.each([
    ['점자 빈칸', '가\u2800'],
    ['변이 선택자', '가\uFE0F'],
    ['태그 문자', '\u{E0041}가'],
    ['짝 없는 서로게이트', '가\uDB40'],
  ])('%s: 생성과 화자 이름 모두 거부한다', async (_name, name) => {
    expect(await createReply(name)).toEqual([nameRejected('forbidden_char')])
    expect(speakerNameAccepted(name)).toBe(false)
  })

  it('보이는 글자만 든 이름은 생성과 화자 이름 모두 통과한다', async () => {
    expect(await createReply('가나')).toMatchObject([{ type: 'session:entered' }])
    expect(speakerNameAccepted('가나')).toBe(true)
  })
})
