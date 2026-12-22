import { describe, expect, it } from 'vitest'
import { MARRIAGE_TEXT } from 'shared'
import { DETECTS, INVISIBLE } from './follow.testutil.js'
import {
  AWAY,
  BRIDE,
  BRIDE_NAME,
  GROOM,
  GROOM_NAME,
  NOW,
  rejected,
  setupMarriage,
  type MarriageSetupOptions,
} from './marriage.testutil.js'
import { createMarriageSayHandler } from './marriageSay.js'

/** marriage:say 핸들러 — 스펙 §3.4 사랑말 1~3단계와 §1.1.3 S1~S5(원본 command11.c:1235-1274). */

const TEXT = '안녕'

/** 부부에서 시작해 신랑이 사랑말을 보낸다. `null`은 접속하지 않은 배우자다. */
function run(options: MarriageSetupOptions = {}, text = TEXT) {
  const h = setupMarriage({
    ...options,
    groom: { spouseName: BRIDE_NAME, ...options.groom },
    bride: options.bride === null ? null : { spouseName: GROOM_NAME, ...options.bride },
  })
  const events = h.fire(createMarriageSayHandler, GROOM, { type: 'marriage:say', text, id: 'm1' })
  return { ...h, events }
}

const sentBy = (name: string | null, text = TEXT) => ({
  type: 'marriage:said',
  direction: 'sent',
  name,
  text,
})
const receivedFrom = (name: string | null, text = TEXT) => ({
  to: BRIDE,
  event: { type: 'marriage:said', direction: 'received', name, text },
})

describe('createMarriageSayHandler — 거부', () => {
  it.each<{ name: string; options: MarriageSetupOptions; text: string; message: string }>([
    {
      name: 'S1 미혼이면 빈 본문보다 먼저 거부한다 // command11.c:1246',
      options: { groom: { spouseName: null } },
      text: '',
      message: MARRIAGE_TEXT.notMarried,
    },
    {
      name: 'S2 배우자가 접속하지 않았으면 빈 본문보다 먼저 거부한다 // command11.c:1253',
      options: { bride: null },
      text: '',
      message: MARRIAGE_TEXT.spouseAway,
    },
    {
      name: '한쪽만 저장돼 상대가 미혼이면 배우자가 없는 것으로 본다',
      options: { bride: { spouseName: null } },
      text: TEXT,
      message: MARRIAGE_TEXT.spouseAway,
    },
    {
      name: '한쪽만 저장돼 상대가 재혼했으면 배우자가 없는 것으로 본다',
      options: { bride: { spouseName: '연적' } },
      text: TEXT,
      message: MARRIAGE_TEXT.spouseAway,
    },
    {
      name: 'S3 본문이 없다 // command11.c:1260',
      options: {},
      text: '',
      message: MARRIAGE_TEXT.sayEmpty,
    },
    {
      name: 'S3 공백과 보이지 않는 문자만 있다 // command11.c:1260',
      options: {},
      text: ' \n\u200E ',
      message: MARRIAGE_TEXT.sayEmpty,
    },
  ])('$name', ({ options, text, message }) => {
    const h = run(options, text)

    expect(h.events).toEqual(rejected(message))
    expect(h.sent).toEqual([])
  })

  it('라이브에 없는 행위자는 error{internal}이다', () => {
    const h = setupMarriage({ groom: null })

    expect(
      h.fire(createMarriageSayHandler, GROOM, { type: 'marriage:say', text: TEXT, id: 'm1' }),
    ).toEqual([expect.objectContaining({ type: 'error', code: 'internal', correlationId: 'm1' })])
  })

  it('다른 명령에는 응답하지 않는다', () => {
    const h = setupMarriage()

    expect(h.fire(createMarriageSayHandler, GROOM, { type: 'marriage:divorce' })).toEqual([])
  })
})

describe('createMarriageSayHandler — 전달(S4·S5)', () => {
  it('다른 방의 배우자에게만 가고 본인은 확인을 받는다 // command11.c:1264-1271', () => {
    const h = run({ bride: { currentRoom: AWAY }, others: [{ _id: 'guest', name: '하객' }] })

    expect(h.events).toEqual([sentBy(BRIDE_NAME)])
    expect(h.sent).toEqual([receivedFrom(GROOM_NAME)])
  })

  it('본문은 정규화해 두 사람에게 같게 보낸다', () => {
    const h = run({}, '  안녕\n하세요 ')

    expect(h.events).toEqual([sentBy(BRIDE_NAME, '안녕 하세요')])
    expect(h.sent).toEqual([receivedFrom(GROOM_NAME, '안녕 하세요')])
  })

  it('침묵·실명과 이야기·잡담 듣기 거부를 보지 않는다(D7)', () => {
    const until = { until: NOW + 100 }
    const h = run({
      groom: { statusEffects: { silence: until, blind: until } },
      bride: { noTells: true, noBroadcast: true, statusEffects: { blind: until } },
    })

    expect(h.events).toEqual([sentBy(BRIDE_NAME)])
    expect(h.sent).toEqual([receivedFrom(GROOM_NAME)])
  })

  it.each([
    ['투명한 화자는 배우자에게 가려진다', INVISIBLE, {}, null, BRIDE_NAME],
    ['투명 감지가 있으면 투명한 화자를 본다', INVISIBLE, DETECTS, GROOM_NAME, BRIDE_NAME],
    ['투명한 배우자는 화자에게 가려진다', {}, INVISIBLE, GROOM_NAME, null],
    ['투명 감지가 있으면 투명한 배우자를 본다', DETECTS, INVISIBLE, GROOM_NAME, BRIDE_NAME],
  ])('%s // command11.c:1265·1271', (_, groom, bride, received, sent) => {
    const h = run({ groom, bride })

    expect(h.sent).toEqual([receivedFrom(received)])
    expect(h.events).toEqual([sentBy(sent)])
  })

  it('은신과 투명을 풀지 않고 시계를 한 번만 읽는다', () => {
    const concealed = { ...INVISIBLE, hidden: { until: NOW + 100 } }
    const h = run({ groom: concealed })

    expect(h.liveRegistry.get(GROOM)?.character).toMatchObject(concealed)
    expect(h.now).toHaveBeenCalledTimes(1)
    expect(h.markCharacterDirty).not.toHaveBeenCalled()
  })

  it('배우자에게 보내지 못해도(유예 중 포함) 거부하지 않는다', () => {
    const h = run({ throwsFor: [BRIDE] })

    expect(h.events).toEqual([sentBy(BRIDE_NAME)])
    expect(h.logError).toHaveBeenCalledTimes(1)
  })
})
