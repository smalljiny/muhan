import { describe, expect, it } from 'vitest'
import { FAMILY_TEXT, type ServerEvent } from 'shared'
import { useFamilyLiveWorld } from './familyLiveWorld.testutil.js'
import { framesUntilEcho, send } from './followLiveWorld.testutil.js'
import { nextOfType } from './mongoSocketHarness.testutil.js'

/**
 * 패거리말과 패거리공지의 실소켓·실 Mongo 통합(family-talk-news 스펙 §3.9) — 말 주고받기 → 공지 쓰기 → 서버를 다시
 * 켠 뒤의 접속 공지 → 지우기 → 없는 공지 읽기를 관통한다.
 */

const BOSS = { id: 'boss', name: '가람', member: true }
const MEMBER = { id: 'member', name: '나래', member: true }
const OUTSIDER = { id: 'outsider', name: '다솜' }
const LINES = ['오늘 저녁에 모입니다.', '', '늦지 마세요.']

const said = ({ id, name }: typeof BOSS, text: string): ServerEvent => ({
  type: 'family:said',
  speakerCharacterId: id,
  speakerName: name,
  text,
})

describe('패거리말과 패거리공지 (실 소켓 · 실 Mongo)', () => {
  const start = useFamilyLiveWorld('muhan_family_talk_news_live_world_test', [
    BOSS,
    MEMBER,
    OUTSIDER,
  ])

  it('패거리원끼리 말하고, 남긴 공지를 다시 켠 서버에 접속한 두목이 받고 지운다', async () => {
    const { families, enter } = await start()
    const boss = await enter(BOSS)
    const member = await enter(MEMBER)
    const outsider = await enter(OUTSIDER)
    // 입장 통지를 비운다.
    await Promise.all([boss, member, outsider].map(framesUntilEcho))

    // 패거리말 — 화자가 응답을 받은 뒤의 echo 앞에 그 말의 프레임이 모두 있다.
    send(boss, { type: 'family:say', text: '모두 모여라' })
    expect(await boss.reader.next()).toEqual(said(BOSS, '모두 모여라'))
    expect(await framesUntilEcho(member)).toEqual([said(BOSS, '모두 모여라')])
    send(member, { type: 'family:say', text: '갑니다' })
    expect(await member.reader.next()).toEqual(said(MEMBER, '갑니다'))
    expect(await framesUntilEcho(boss)).toEqual([said(MEMBER, '갑니다')])
    expect(await framesUntilEcho(outsider)).toEqual([])

    // 공지 쓰기 — 두목이 아닌 패거리원
    send(member, { type: 'family:news', action: 'write' })
    expect(await member.reader.next()).toEqual({ type: 'family:composing', step: 'news' })
    send(member, { type: 'family:newsWrite', lines: LINES })
    expect(await member.reader.next()).toEqual({
      type: 'family:result',
      result: { kind: 'newsWritten' },
    })
    expect(await families.readNews(1)).toEqual(LINES)

    // 같은 Mongo로 새 앱을 띄워 두목이 새로 접속한다.
    const restarted = await start()
    const returned = await restarted.enter(BOSS)
    expect(await nextOfType(returned.reader, 'family:newsShown')).toEqual({
      type: 'family:newsShown',
      lines: LINES,
    })

    // 지우기 — 지운 뒤 읽으면 없다(N7)
    send(returned, { type: 'family:news', action: 'delete' })
    expect(await returned.reader.next()).toEqual({
      type: 'family:result',
      result: { kind: 'newsDeleted' },
    })
    expect(await families.readNews(1)).toEqual([])
    send(returned, { type: 'family:news', action: 'read' })
    expect(await returned.reader.next()).toMatchObject({
      type: 'error',
      code: 'rule_rejected',
      message: FAMILY_TEXT.newsNone,
    })
  })
})
