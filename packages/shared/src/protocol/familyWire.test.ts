import { describe, expect, it } from 'vitest'
import {
  clientCommandSchema,
  FAMILY_COMMAND_SCHEMAS,
  FAMILY_EVENT_SCHEMAS,
  serverEventSchema,
} from '../index.js'

/**
 * 패거리 명령·이벤트의 와이어 등록(family-guild-membership 스펙 §3.6). 개별 스키마 규칙은
 * familyCommands.test.ts·familyEvents.test.ts가 맡고, 여기서는 판별 유니온이 묶음의 type을 모두
 * 알아보고 그 규칙을 적용하는지만 본다. 판별 키가 겹치면 zod가 첫 parse에서 던지므로 통과 단언이
 * 유니온 전체의 중복 없음도 확인한다.
 */

const COMMANDS = [
  { type: 'family:joinOpen' },
  { type: 'family:apply', name: '낭인' },
  { type: 'family:approve', target: '' },
  { type: 'family:leaveOpen' },
  { type: 'family:leave' },
  { type: 'family:expel', target: '' },
  { type: 'family:who' },
  { type: 'family:members' },
  { type: 'family:list' },
  { type: 'family:say', text: '' },
  { type: 'family:news', action: 'read' },
  { type: 'family:newsWrite', lines: ['모여라'] },
  { type: 'family:war', target: '' },
]

const EVENTS = [
  { type: 'family:composing', step: 'leave' },
  { type: 'family:result', result: { kind: 'applicationCancelled' } },
  { type: 'family:notice', notice: { kind: 'expelled' } },
  { type: 'family:listing', view: { kind: 'all', families: [] } },
  { type: 'family:said', speakerCharacterId: 'c1', speakerName: '가람', text: '안녕' },
  { type: 'family:newsShown', lines: ['모여라'] },
]

describe.each([
  {
    name: 'clientCommandSchema',
    union: clientCommandSchema,
    bundle: FAMILY_COMMAND_SCHEMAS,
    messages: COMMANDS,
  },
  {
    name: 'serverEventSchema',
    union: serverEventSchema,
    bundle: FAMILY_EVENT_SCHEMAS,
    messages: EVENTS,
  },
])('$name — 패거리', ({ union, bundle, messages }) => {
  it('묶음 길이는 스펙 목록과 같다', () => {
    expect(bundle).toHaveLength(messages.length)
  })

  it.each(messages)('$type을 받고 여분 키가 있으면 거부한다', (message) => {
    expect(union.parse(message)).toEqual(message)
    expect(union.safeParse({ ...message, extra: 1 }).success).toBe(false)
  })
})
