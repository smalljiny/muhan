import { expect, it } from 'vitest'
import type { ServerEvent } from 'shared/protocol'

import { describeSocialEvent } from './describeSocialEvent'
import { logCategoryOf } from './logCategory'

/** 전쟁의 전 서버 공지 문구(family-war 스펙 §3.2, §3.3, `special1.c:223-240`, `creature.c:511-514`). */

type Notice = Extract<ServerEvent, { type: 'chat:notice' }>['notice']

const CASES: readonly [notice: Notice, expected: string][] = [
  [
    { kind: 'warDeclared', family: '낭인', target: '사악파' },
    '### 낭인 패거리가 사악파에게 선전포고를 합니다.',
  ],
  [{ kind: 'warCancelled', family: '낭인' }, '### 낭인 패거리에서 선전포고를 취소합니다.'],
  [{ kind: 'warAccepted', family: '낭인' }, '### 낭인 패거리에서 선전포고를 받아들였습니다.'],
  [
    { kind: 'warLost', family: '낭인' },
    '### [낭인] 패거리의 문주가 죽었습니다.\n### [낭인] 패거리는 전쟁에서 패했습니다.',
  ],
]

it.each(CASES)('chat:notice $kind의 글이 스펙과 같다', (notice, expected) => {
  expect(describeSocialEvent({ type: 'chat:notice', notice })).toBe(expected)
})

it.each(CASES)('chat:notice $kind는 다른 전 서버 공지와 같은 분류다', (notice) => {
  const prestige: ServerEvent = { type: 'chat:notice', notice: { kind: 'prestige', name: '가람' } }
  expect(logCategoryOf({ type: 'chat:notice', notice }, null)).toEqual(
    logCategoryOf(prestige, null),
  )
})
