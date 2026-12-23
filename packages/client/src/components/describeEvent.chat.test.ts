import { describe, expect, it } from 'vitest'
import type { ServerEvent } from 'shared'

import { describeEvent } from './describeEvent'
import { logCategoryOf } from './logCategory'

/**
 * chat:said null 화자 문구(v25, #259 D3) — 화자가 수신자에게 투명이면 서버가 화자 신원을 null 쌍으로 보낸다.
 * 클라이언트는 화자 자리에 `누군가`를 쓰고 포트의 채팅 한 줄 형식(`누군가: <text>`)을 유지한다.
 * 기존 chat:said 케이스(describeEvent.test.ts)는 손대지 않고 이 파일에 둔다.
 */

type ChatSaidEvent = Extract<ServerEvent, { type: 'chat:said' }>

function hiddenSpeaker(channel: ChatSaidEvent['channel']): ChatSaidEvent {
  return { type: 'chat:said', channel, speakerCharacterId: null, speakerName: null, text: '안녕' }
}

describe('describeEvent — chat:said null 화자', () => {
  it('say 채널 null 화자는 "누군가: 본문"으로 쓰고 분류 이름은 말이다', () => {
    expect(describeEvent(hiddenSpeaker('say'), 'self')).toBe('누군가: 안녕')
    expect(logCategoryOf(hiddenSpeaker('say'), 'self').label).toBe('말')
  })

  it('yell 채널 null 화자는 "누군가: 본문"으로 쓰고 분류 이름은 외침이다', () => {
    expect(describeEvent(hiddenSpeaker('yell'), 'self')).toBe('누군가: 안녕')
    expect(logCategoryOf(hiddenSpeaker('yell'), 'self').label).toBe('외침')
  })

  it('pose 채널 null 화자는 "누군가: 본문"으로 쓰고 분류 이름은 표현이다', () => {
    expect(describeEvent(hiddenSpeaker('pose'), 'self')).toBe('누군가: 안녕')
    expect(logCategoryOf(hiddenSpeaker('pose'), 'self').label).toBe('표현')
  })
})
