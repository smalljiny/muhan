import { expect, it } from 'vitest'
import { FAMILY_TEXT } from 'shared/protocol'

import { describeSocialEvent } from './describeSocialEvent'

/** 패거리 가입·탈퇴 전 서버 공지 문구(family-guild-membership 스펙 §3.6, `command11.c:642·716`). */

it.each([
  ['familyJoined', FAMILY_TEXT.joinedNotice('철수', '낭인')],
  ['familyLeft', FAMILY_TEXT.leftNotice('철수', '낭인')],
] as const)('chat:notice %s → %s', (kind, expected) => {
  const notice = { kind, name: '철수', family: '낭인' }
  expect(describeSocialEvent({ type: 'chat:notice', notice })).toBe(expected)
})
