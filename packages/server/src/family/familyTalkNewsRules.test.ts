import { describe, expect, it } from 'vitest'
import { FAMILY_TEXT } from 'shared'
import { judgeFamilySay, type FamilySayInput } from './familyTalkNewsRules.js'

/**
 * 원본 줄 번호 대조 표(family-talk-news 스펙 §1.1.1). 거부 행은 앞선 판정을 모두 통과하고, 뒤 판정이 있으면
 * 거기서도 걸릴 입력을 골라 순서까지 고정한다.
 */

const MEMBER: FamilySayInput = { isMember: true, silenced: false, text: '안녕' }

describe('judgeFamilySay — 패거리말(command11.c:729-771)', () => {
  it.each<{ name: string; input: Partial<FamilySayInput>; message: string }>([
    {
      name: 'W1 패거리원이 아니면 침묵·빈 말보다 먼저 거부한다 // command11.c:743',
      input: { isMember: false, silenced: true, text: '' },
      message: FAMILY_TEXT.sayNotMember,
    },
    {
      name: 'W1 말할 수 있는 상태여도 패거리원이 아니면 거부한다 // command11.c:743',
      input: { isMember: false },
      message: FAMILY_TEXT.sayNotMember,
    },
    {
      name: 'W2 침묵한 패거리원은 빈 말보다 먼저 거부한다 // command11.c:747',
      input: { silenced: true, text: '' },
      message: FAMILY_TEXT.saySilenced,
    },
    {
      name: 'W2 침묵한 패거리원은 본문이 있어도 거부한다 // command11.c:747',
      input: { silenced: true },
      message: FAMILY_TEXT.saySilenced,
    },
    {
      name: 'W3 본문이 비었다 // command11.c:752',
      input: { text: '' },
      message: FAMILY_TEXT.sayEmpty,
    },
    {
      name: 'W3 정규화하면 비는 본문 // command11.c:752',
      input: { text: ' \n\u200B\u200D ' },
      message: FAMILY_TEXT.sayEmpty,
    },
  ])('$name', ({ input, message }) => {
    expect(judgeFamilySay({ ...MEMBER, ...input })).toEqual({ ok: false, message })
  })

  it('W4 통과하면 정규화한 본문을 돌려준다 // command11.c:760', () => {
    expect(judgeFamilySay({ ...MEMBER, text: ' 안\r\n녕\u202E하세요 ' })).toEqual({
      ok: true,
      text: '안 녕하세요',
    })
  })
})
