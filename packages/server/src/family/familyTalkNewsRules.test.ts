import { describe, expect, it } from 'vitest'
import { FAMILY_NEWS_LINE_MAX_BYTES, FAMILY_TEXT, legacyByteWidth } from 'shared'
import { makeFamily } from './fakeFamilyStore.testutil.js'
import type { FamilyStanding } from './familyReconcile.js'
import {
  judgeFamilySay,
  judgeNews,
  judgeNewsWrite,
  toNewsView,
  type FamilySayInput,
  type NewsInput,
} from './familyTalkNewsRules.js'

/**
 * 원본 줄 번호 대조 표(family-talk-news 스펙 §1.1.1·§1.1.2). 거부 행은 앞선 판정을 모두 통과하고, 뒤 판정이 있으면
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

const FAMILY = makeFamily()
const NONE: FamilyStanding = { status: 'none' }
const APPLICANT: FamilyStanding = { status: 'applicant', family: FAMILY }
const PLAIN: FamilyStanding = {
  status: 'member',
  family: FAMILY,
  since: FAMILY.createdAt,
  isBoss: false,
}
const BOSS: FamilyStanding = { ...PLAIN, isBoss: true }

describe('judgeNews — 패거리공지(post.c:287-347)', () => {
  const OUTSIDERS = [
    ['무소속', NONE],
    ['신청자', APPLICANT],
  ] as const
  const ACTIONS = ['read', 'write', 'delete', 'invalid'] as const

  it.each(OUTSIDERS.flatMap(([who, actor]) => ACTIONS.map((action) => ({ who, actor, action }))))(
    'N1 $who의 $action은 다른 판정보다 먼저 거부한다 // post.c:299',
    ({ actor, action }) => {
      expect(judgeNews({ actor, action, lines: [] })).toEqual({ kind: 'rosterNotMember' })
    },
  )

  it.each<{ name: string; input: NewsInput; kind: string }>([
    {
      name: 'N2 두목이 아니어도 쓰기를 시작한다 // post.c:313',
      input: { actor: PLAIN, action: 'write', lines: [] },
      kind: 'write',
    },
    {
      name: 'N3 두목이 아닌 패거리원은 지우지 못한다 // post.c:324',
      input: { actor: PLAIN, action: 'delete', lines: [] },
      kind: 'newsNotBoss',
    },
    {
      name: 'N4 두목은 지운다 // post.c:329',
      input: { actor: BOSS, action: 'delete', lines: [] },
      kind: 'delete',
    },
    {
      name: 'N5 두목이어도 잘못된 옵션은 거부한다 // post.c:333',
      input: { actor: BOSS, action: 'invalid', lines: ['공지'] },
      kind: 'newsBadOption',
    },
    {
      name: 'N6 공지가 있으면 읽는다 // post.c:339',
      input: { actor: PLAIN, action: 'read', lines: [''] },
      kind: 'read',
    },
    {
      name: 'N7 공지가 없다 // post.c:342',
      input: { actor: PLAIN, action: 'read', lines: [] },
      kind: 'newsNone',
    },
  ])('$name', ({ input, kind }) => {
    expect(judgeNews(input)).toEqual({ kind })
  })
})

describe('judgeNewsWrite — 공지 남기기(post.c:353-393)', () => {
  it.each([NONE, APPLICANT])(
    'N1 $status는 저장 결과와 상관없이 거부한다 // post.c:299',
    (actor) => {
      expect(judgeNewsWrite({ actor, appended: false })).toEqual({ kind: 'rosterNotMember' })
      expect(judgeNewsWrite({ actor, appended: null })).toEqual({ kind: 'rosterNotMember' })
    },
  )

  it('전체 상한에 걸려 붙이지 못했으면 거부한다(D6)', () => {
    expect(judgeNewsWrite({ actor: PLAIN, appended: false })).toEqual({ kind: 'newsFull' })
  })

  it.each([true, null])(
    'N8 붙였거나 붙일 줄이 없으면(%s) 남긴 것이다 // post.c:362',
    (appended) => {
      expect(judgeNewsWrite({ actor: PLAIN, appended })).toEqual({ kind: 'newsWritten' })
    },
  )
})

describe('toNewsView — 송출 정규화', () => {
  it('금지 문자를 지우고 줄 수·빈 줄·앞뒤 공백을 지킨다', () => {
    expect(toNewsView(['  가\u202E나 ', '', '\u200B', '셋째\u0007'])).toEqual([
      '  가나 ',
      '',
      '',
      '셋째',
    ])
  })

  it('폭을 넘는 줄은 글자 경계에서 자른다', () => {
    const [line = ''] = toNewsView(['가'.repeat(40)])

    expect(line).toBe('가'.repeat(39))
    expect(legacyByteWidth(line)).toBeLessThanOrEqual(FAMILY_NEWS_LINE_MAX_BYTES)
  })
})
