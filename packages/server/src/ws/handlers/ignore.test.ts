import { describe, expect, it } from 'vitest'
import type { ActorContext } from '../actorContext.js'
import { IGNORE_MESSAGES } from '../../chat/chatMessages.js'
import { F_SET, PDMINV } from '../../world/hexFlags.js'
import { normalizeHandlerEvents } from '../router.js'
import { ruleRejected, socialChatHarness } from '../socialChatDeps.testutil.js'
import { createIgnoreHandler } from './ignore.js'

/**
 * 듣기거부 핸들러(스펙 §3.5, §1.1.1 듣기거부 1~4) — 목록 조회(최근 추가가 앞), 대소문자 무시 삭제, 접속 중인 대상
 * 추가, 미접속·DM 투명 대상 거부, 연결 없음 internal, 새 연결 뒤 빈 목록(D9)을 고정한다.
 */

const ME = 'char-me'
const KIM = 'char-kim'
const LEE = 'char-lee'
const ACTOR: ActorContext = { accountId: 'acct-me', characterId: ME }
const NOT_CONNECTED = '그 사용자는 접속중이 아닙니다.'

function harness(opts: { flags?: Record<string, string>; offline?: string[] } = {}) {
  const h = socialChatHarness({
    characters: [
      { _id: ME, name: '나' },
      { _id: KIM, name: 'Kim' },
      { _id: LEE, name: '이순신' },
    ],
    flags: opts.flags,
    offline: opts.offline,
  })
  const handler = createIgnoreHandler(h.deps)
  const run = (target?: string, id = 'i1') =>
    normalizeHandlerEvents(
      handler(
        target === undefined ? { type: 'chat:ignore', id } : { type: 'chat:ignore', target, id },
        ACTOR,
      ),
    )
  return { ...h, run }
}

describe('createIgnoreHandler', () => {
  it('target 생략은 빈 목록이면 names: []다', () => {
    expect(harness().run()).toEqual([{ type: 'chat:ignoreList', names: [] }])
  })

  it('접속 중인 대상은 캐릭터 이름을 앞에 넣고 added를 돌려준다', () => {
    const h = harness()
    expect(h.run('kim')).toEqual([{ type: 'chat:ignoreChanged', name: 'Kim', change: 'added' }])
    expect(h.run('이순신')).toEqual([
      { type: 'chat:ignoreChanged', name: '이순신', change: 'added' },
    ])
    expect(h.stateOf(ME).ignored).toEqual(['이순신', 'Kim'])
    // 목록은 최근 추가가 앞이다.
    expect(h.run()).toEqual([{ type: 'chat:ignoreList', names: ['이순신', 'Kim'] }])
  })

  it('목록에 있는 이름(대소문자 무시)은 삭제하고 removed를 돌려준다', () => {
    const h = harness()
    h.run('Kim')
    expect(h.run('KIM')).toEqual([{ type: 'chat:ignoreChanged', name: 'Kim', change: 'removed' }])
    expect(h.stateOf(ME).ignored).toEqual([])
  })

  it('삭제는 대상이 미접속이어도 된다(접속 검사보다 앞선다)', () => {
    const h = harness()
    h.run('Kim')
    h.offline.add(KIM)
    expect(h.run('kim')).toEqual([{ type: 'chat:ignoreChanged', name: 'Kim', change: 'removed' }])
  })

  it('미접속(link-dead) 대상은 rule_rejected 원문이다', () => {
    const h = harness({ offline: [KIM] })
    expect(h.run('Kim')).toEqual(ruleRejected(NOT_CONNECTED, 'i1'))
    expect(IGNORE_MESSAGES.notConnected).toBe(NOT_CONNECTED)
    expect(h.stateOf(ME).ignored).toEqual([])
  })

  it('없는 이름과 접두만 맞는 이름은 rule_rejected다(완전 일치)', () => {
    const h = harness()
    expect(h.run('민수')).toEqual(ruleRejected(NOT_CONNECTED, 'i1'))
    expect(h.run('이순')).toEqual(ruleRejected(NOT_CONNECTED, 'i1'))
  })

  it('dmInvisible 대상은 rule_rejected다', () => {
    const h = harness({ flags: { [KIM]: F_SET('0000000000000000', PDMINV) } })
    expect(h.run('Kim')).toEqual(ruleRejected(NOT_CONNECTED, 'i1'))
  })

  it('연결이 없으면 error{internal}이다', () => {
    const h = harness({ offline: [ME] })
    expect(h.run()).toEqual([
      expect.objectContaining({ type: 'error', code: 'internal', correlationId: 'i1' }),
    ])
    expect(h.run('Kim')).toEqual([
      expect.objectContaining({ type: 'error', code: 'internal', correlationId: 'i1' }),
    ])
  })

  it('새 연결(같은 캐릭터 재로그인) 뒤에는 목록이 비어 있다', () => {
    const h = harness()
    h.run('Kim')
    h.reconnect(ME)
    expect(h.run()).toEqual([{ type: 'chat:ignoreList', names: [] }])
  })
})
