import { describe, expect, it } from 'vitest'
import { MARRIAGE_TEXT } from 'shared'
import { FEMALE } from '../../items/flags.js'
import { settle } from './mail.testutil.js'
import { createDivorceHandler } from './marriageDivorce.js'
import {
  BRIDE,
  GROOM,
  GROOM_NAME,
  rejected,
  setupMarriage,
  type MarriageSetupOptions,
} from './marriage.testutil.js'
import { createMarriageSayHandler } from './marriageSay.js'

/**
 * 배우자는 저장된 이름과 정확히 같은 사람이다. 이름은 대소문자를 구분해 유일해서 `Kim`과 `kim`이 함께 있을 수
 * 있다(mail.md "받는 사람 찾기"). 신랑의 배우자는 `Kim`, `kim`은 남이다.
 */

const SPOUSE_NAME = 'Kim'
const STRANGER = 'stranger'

function setup(bride: MarriageSetupOptions['bride']) {
  const h = setupMarriage({
    groom: { spouseName: SPOUSE_NAME },
    bride: null,
    others: [
      { _id: STRANGER, name: 'kim', gender: FEMALE },
      ...(bride === null
        ? []
        : [{ name: SPOUSE_NAME, gender: FEMALE, spouseName: GROOM_NAME, ...bride, _id: BRIDE }]),
    ],
  })
  h.findActiveByName.mockResolvedValue({ _id: BRIDE, name: SPOUSE_NAME })
  return h
}

describe('배우자 이름은 대소문자까지 같아야 한다', () => {
  it('배우자가 접속해 있지 않으면 비슷한 이름이 있어도 이혼이 거부되고 결혼이 남는다', async () => {
    const h = setup(null)

    expect(h.fire(createDivorceHandler, GROOM, { type: 'marriage:divorce', id: 'm1' })).toEqual([])
    await settle()

    expect(h.findActiveByName).toHaveBeenCalledWith(SPOUSE_NAME)
    expect(h.sent).toEqual([{ to: GROOM, event: rejected(MARRIAGE_TEXT.spouseOffline)[0] }])
    expect(h.spouseOf(GROOM)).toBe(SPOUSE_NAME)
  })

  it('비슷한 이름이 먼저 접속해 있어도 배우자에게 이혼을 신청한다', () => {
    const h = setup({})

    h.fire(createDivorceHandler, GROOM, { type: 'marriage:divorce' })

    expect(h.sent.map(({ to }) => to)).toEqual([BRIDE])
    expect(h.spouseOf(GROOM)).toBe(SPOUSE_NAME)
  })

  it('배우자가 접속해 있지 않으면 비슷한 이름에게 사랑말이 가지 않는다', () => {
    const h = setup(null)

    const events = h.fire(createMarriageSayHandler, GROOM, {
      type: 'marriage:say',
      text: '안녕',
      id: 'm1',
    })

    expect(events).toEqual(rejected(MARRIAGE_TEXT.spouseAway))
    expect(h.sent).toEqual([])
  })

  it('비슷한 이름이 먼저 접속해 있어도 배우자만 사랑말을 받는다', () => {
    const h = setup({})

    h.fire(createMarriageSayHandler, GROOM, { type: 'marriage:say', text: '안녕' })

    expect(h.sent.map(({ to }) => to)).toEqual([BRIDE])
  })
})
