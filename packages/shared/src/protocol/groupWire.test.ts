import { describe, it, expect } from 'vitest'
import { clientCommandSchema, GROUP_TEXT, serverEventSchema } from '../index.js'

/**
 * 추종·그룹 명령·이벤트의 와이어 등록(follow-group-commands 스펙 §3.4). 개별 스키마 규칙은
 * groupCommands.test.ts·groupEvents.test.ts가 맡고, 여기서는 판별 유니온이 group type을
 * 알아보고 그 규칙을 그대로 적용하는지만 본다.
 */

const parsesCommand = (command: unknown) => clientCommandSchema.safeParse(command).success
const parsesEvent = (event: unknown) => serverEventSchema.safeParse(event).success

const LEADER = { name: '가람', invisible: false, hp: 100, mp: 20 }

describe('clientCommandSchema — 추종·그룹 명령', () => {
  it.each([
    { type: 'group:follow', target: '가람', ordinal: 2, id: 'g1' },
    { type: 'group:lose' },
    { type: 'group:lose', target: '가람' },
    { type: 'group:list' },
    { type: 'group:say', text: '' },
  ])('$type 명령을 통과시킨다', (command) => {
    expect(parsesCommand(command)).toBe(true)
  })

  it.each([
    { type: 'group:follow' },
    { type: 'group:lose', ordinal: 2 },
    { type: 'group:list', target: '가람' },
    { type: 'group:say' },
  ])('형식이 어긋난 $type 명령을 거부한다', (command) => {
    expect(parsesCommand(command)).toBe(false)
  })
})

describe('serverEventSchema — 추종·그룹 이벤트', () => {
  it.each([
    { type: 'group:followed', previousLeader: null, leader: '가람' },
    { type: 'group:lost', role: 'follower', name: null },
    { type: 'group:members', leader: LEADER, members: [] },
    { type: 'group:said', speakerCharacterId: null, speakerName: null, text: '모여' },
    { type: 'group:notice', notice: { kind: 'refusing', name: '가람', leader: true } },
  ])('$type 이벤트를 통과시킨다', (event) => {
    expect(parsesEvent(event)).toBe(true)
  })

  it.each([
    { type: 'group:followed', previousLeader: null, leader: null },
    { type: 'group:lost', role: 'member', name: null },
    { type: 'group:members', members: [] },
    { type: 'group:said', speakerCharacterId: null, speakerName: '가람', text: '모여' },
    { type: 'group:notice', notice: { kind: 'unknown' } },
  ])('형식이 어긋난 $type 이벤트를 거부한다', (event) => {
    expect(parsesEvent(event)).toBe(false)
  })
})

describe('공개 export', () => {
  it('서버·클라이언트가 함께 쓰는 문구 표를 내보낸다', () => {
    expect(GROUP_TEXT.followNotHere).toBe('그런 사람은 여기 없습니다.')
  })
})
