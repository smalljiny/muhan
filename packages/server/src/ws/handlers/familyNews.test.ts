import { describe, expect, it, vi } from 'vitest'
import { FAMILY_NEWS_MAX_LINES, FAMILY_TEXT, type ClientCommand, type ServerEvent } from 'shared'
import { makeFamily } from '../../family/fakeFamilyStore.testutil.js'
import {
  holdOnce,
  membershipOf,
  NOW_DATE,
  playFamily,
  setupFamily,
  type FamilySetupOptions,
} from './family.testutil.js'
import { SELF } from './follow.testutil.js'
import { ruleError, settle } from './mail.testutil.js'

/** family:news·family:newsWrite 핸들러 — 패거리공지 N1~N9(post.c:287-393), family-talk-news 스펙 §3.3·D5~D8. */

type NewsAction = Extract<ClientCommand, { type: 'family:news' }>['action']

const news = (action: NewsAction): ClientCommand => ({ type: 'family:news', id: 'm1', action })
const write = (...lines: string[]): ClientCommand => ({ type: 'family:newsWrite', id: 'm1', lines })

const IN_FAMILY = { family: { id: 1 } }
/** 두목이 아닌 패거리원. */
const MEMBER: FamilySetupOptions = {
  families: [makeFamily(), makeFamily({ id: 2, name: '무영', bossName: '나래' })],
  self: IN_FAMILY,
  memberships: [membershipOf(SELF)],
}
const BOSS: FamilySetupOptions = { ...MEMBER, self: { ...IN_FAMILY, name: '가람' } }
const APPLICANT: FamilySetupOptions = {
  ...MEMBER,
  self: {},
  memberships: [membershipOf(SELF, 'applicant')],
}
const NEWS = { 1: ['첫 줄', '', '셋째 줄'], 2: ['남의 공지'] }
const FULL = { 1: Array.from({ length: FAMILY_NEWS_MAX_LINES }, () => '줄') }

const WRITTEN: ServerEvent = { type: 'family:result', result: { kind: 'newsWritten' } }
const DELETED: ServerEvent = { type: 'family:result', result: { kind: 'newsDeleted' } }

const NEWS_METHODS = ['readNews', 'appendNews', 'clearNews']
const newsCalls = ({ calls }: ReturnType<typeof setupFamily>) =>
  calls.filter(({ method }) => NEWS_METHODS.includes(method))

describe('family:news', () => {
  it.each<[string, FamilySetupOptions, NewsAction, ServerEvent]>([
    ['N2 패거리원도 쓰기를 시작', MEMBER, 'write', { type: 'family:composing', step: 'news' }],
    ['N3 패거리원은 지우지 못함', MEMBER, 'delete', ruleError(FAMILY_TEXT.newsNotBoss)],
    ['N5 잘못된 옵션', MEMBER, 'invalid', ruleError(FAMILY_TEXT.newsBadOption)],
    ['N6 읽기', MEMBER, 'read', { type: 'family:newsShown', lines: NEWS[1] }],
  ])('%s — 공지를 바꾸지 않는다', async (_name, options, action, event) => {
    const h = await playFamily({ ...options, news: NEWS }, news(action))

    expect(h.sent).toEqual([{ to: SELF, event }])
    expect(Object.fromEntries(h.news)).toEqual(NEWS)
  })

  it('N4 두목은 자기 패거리의 공지만 지운다 // post.c:329', async () => {
    const h = await playFamily({ ...BOSS, news: NEWS }, news('delete'))

    expect(h.sent).toEqual([{ to: SELF, event: DELETED }])
    expect(Object.fromEntries(h.news)).toEqual({ 2: NEWS[2] })
  })

  it('N4 공지가 없어도 지웠다고 답한다 // post.c:329-331', async () => {
    const h = await playFamily(BOSS, news('delete'))

    expect(h.sent).toEqual([{ to: SELF, event: DELETED }])
  })

  it('N7 다른 패거리의 공지만 있으면 없다고 답한다 // post.c:342', async () => {
    const h = await playFamily({ ...MEMBER, news: { 2: NEWS[2] } }, news('read'))

    expect(h.sent).toEqual([{ to: SELF, event: ruleError(FAMILY_TEXT.newsNone) }])
    expect(newsCalls(h)).toEqual([{ method: 'readNews', args: [1] }])
  })

  it.each<NewsAction>(['read', 'write', 'delete', 'invalid'])(
    'N1 신청자의 %s는 공지를 건드리지 않고 거부한다 // post.c:299',
    async (action) => {
      const h = await playFamily({ ...APPLICANT, news: NEWS }, news(action))

      expect(h.sent).toEqual([{ to: SELF, event: ruleError(FAMILY_TEXT.rosterNotMember) }])
      expect(newsCalls(h)).toEqual([])
    },
  )

  it('금지 문자가 든 저장 줄은 지워서 보낸다', async () => {
    const h = await playFamily({ ...MEMBER, news: { 1: ['가\u202E나', ''] } }, news('read'))

    expect(h.eventsTo()).toEqual([{ type: 'family:newsShown', lines: ['가나', ''] }])
  })
})

describe('family:newsWrite', () => {
  it('N9 패거리원이 쓴 줄을 빈 줄까지 공지 끝에 붙인다 // post.c:362-392', async () => {
    const h = await playFamily({ ...MEMBER, news: NEWS }, write('', '새 줄'))

    expect(h.sent).toEqual([{ to: SELF, event: WRITTEN }])
    expect(Object.fromEntries(h.news)).toEqual({ ...NEWS, 1: [...NEWS[1], '', '새 줄'] })
    expect(newsCalls(h)).toEqual([{ method: 'appendNews', args: [1, ['', '새 줄'], NOW_DATE] }])
  })

  it('N8 줄이 없으면 저장하지 않고 남겼다고 답한다 // post.c:362', async () => {
    const h = await playFamily(MEMBER, write())

    expect(h.sent).toEqual([{ to: SELF, event: WRITTEN }])
    expect(newsCalls(h)).toEqual([])
  })

  it('가득 차면 거부하고 공지를 그대로 둔다(D6)', async () => {
    const h = await playFamily({ ...MEMBER, news: FULL }, write('새 줄'))

    expect(h.sent).toEqual([{ to: SELF, event: ruleError(FAMILY_TEXT.newsFull) }])
    expect(Object.fromEntries(h.news)).toEqual(FULL)
  })

  it.each([
    ['줄이 있는', ['새 줄']],
    ['빈', []],
  ])('N1 신청자의 %s 쓰기는 저장하지 않고 거부한다 // post.c:299', async (_name, lines) => {
    const h = await playFamily({ ...APPLICANT, news: FULL }, write(...lines))

    expect(h.sent).toEqual([{ to: SELF, event: ruleError(FAMILY_TEXT.rosterNotMember) }])
    expect(newsCalls(h)).toEqual([])
  })

  it('쓰기를 시작한 뒤 추방된 사람의 쓰기는 거울이 남아 있어도 N1로 거부한다', async () => {
    const h = setupFamily({ ...MEMBER, news: NEWS })
    h.run(news('write'))
    await settle()
    h.memberships.delete(SELF)
    h.run(write('새 줄'))
    await settle()

    expect(h.eventsTo()).toEqual([
      { type: 'family:composing', step: 'news' },
      ruleError(FAMILY_TEXT.rosterNotMember),
    ])
    expect(Object.fromEntries(h.news)).toEqual(NEWS)
  })
})

describe('패거리 레인', () => {
  it('앞 명령이 소속을 읽는 동안 넣은 읽기는 그 쓰기가 끝난 뒤 돈다', async () => {
    const h = setupFamily(MEMBER)
    const release = holdOnce(h.store, 'findMembership')
    h.run(write('새 줄'))
    h.run(news('read'))
    await settle()
    expect(h.sent).toEqual([])

    release()
    await settle()

    expect(h.eventsTo()).toEqual([WRITTEN, { type: 'family:newsShown', lines: ['새 줄'] }])
  })
})

describe('오류', () => {
  it.each([news('read'), write('비밀 공지')])(
    '라이브가 없으면 $type은 error{internal}',
    (command) => {
      const h = setupFamily({ ...MEMBER, self: null })

      expect(h.run(command)).toMatchObject({ type: 'error', code: 'internal', correlationId: 'm1' })
    },
  )

  it.each<[string, 'readNews' | 'appendNews' | 'clearNews', ClientCommand]>([
    ['읽기', 'readNews', news('read')],
    ['쓰기', 'appendNews', write('비밀 공지')],
    ['지우기', 'clearNews', news('delete')],
  ])(
    '%s 저장소 오류는 error{internal}이고 로그에 공지 본문이 없다',
    async (_n, method, command) => {
      const h = setupFamily({ ...BOSS, news: { 1: ['비밀 공지'] } })
      const err = new Error('db down')
      vi.spyOn(h.store, method).mockRejectedValueOnce(err)
      h.run(command)
      await settle()

      expect(h.eventsTo()).toMatchObject([{ type: 'error', code: 'internal', correlationId: 'm1' }])
      expect(h.logError).toHaveBeenCalledTimes(1)
      expect(h.logError.mock.calls[0]?.[0]).toEqual({ err, characterId: SELF, type: command.type })
      expect(JSON.stringify(h.logError.mock.calls)).not.toContain('비밀 공지')
    },
  )
})
