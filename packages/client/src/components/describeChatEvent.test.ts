import { describe, expect, it } from 'vitest'
import type { ServerEvent } from 'shared/protocol'

import { chatSaidParts, type ChatSaidEvent } from './chatSaidParts'
import { describeChatEvent } from './describeChatEvent'
import { logCategoryOf } from './logCategory'

/**
 * 채팅 결과 문구(chat-channels-and-tell 스펙 D8) — 이야기 보냄·받음(c4:460-469), 인접 방 외침(c6:56-63),
 * 듣기거부 목록·추가·삭제(c9:577-637)를 원문 문장으로 그린다.
 */

describe('describeChatEvent — 이야기', () => {
  it('chat:tellSent는 발신자 확인 문장을 쓴다', () => {
    const event: ServerEvent = { type: 'chat:tellSent', targetName: '철수', text: '안녕' }
    expect(describeChatEvent(event)).toBe('당신은 철수에게 "안녕"라고 이야기합니다.')
  })

  it('chat:told는 발신자 이름으로 수신 문장을 쓴다', () => {
    const event: ServerEvent = { type: 'chat:told', speakerName: '철수', text: '안녕' }
    expect(describeChatEvent(event)).toBe('철수가 당신에게 "안녕"라고 이야기합니다.')
  })

  it('chat:told의 발신자가 가려지면(null) 누군가로 쓴다', () => {
    const event: ServerEvent = { type: 'chat:told', speakerName: null, text: '안녕' }
    expect(describeChatEvent(event)).toBe('누군가가 당신에게 "안녕"라고 이야기합니다.')
  })
})

describe('describeChatEvent — 외침 인접 전파', () => {
  it('chat:yellEchoed는 본문 끝에 느낌표를 붙여 익명 문장으로 쓴다', () => {
    const event: ServerEvent = { type: 'chat:yellEchoed', text: '도와줘' }
    expect(describeChatEvent(event)).toBe('누군가가 "도와줘!"라고 외쳤습니다.')
  })
})

describe('describeChatEvent — 듣기거부', () => {
  it('chat:ignoreList는 이름을 쉼표로 이어 마침표로 끝낸다', () => {
    const event: ServerEvent = { type: 'chat:ignoreList', names: ['a', 'b'] }
    expect(describeChatEvent(event)).toBe('듣기 거부된 사용자: a, b.')
  })

  it('chat:ignoreList가 비면 없음으로 쓴다', () => {
    const event: ServerEvent = { type: 'chat:ignoreList', names: [] }
    expect(describeChatEvent(event)).toBe('듣기 거부된 사용자: 없음.')
  })

  it('chat:ignoreChanged added는 추가 문장을 쓴다', () => {
    const event: ServerEvent = { type: 'chat:ignoreChanged', name: '철수', change: 'added' }
    expect(describeChatEvent(event)).toBe('철수님을 이야기 듣기 거부 대상에 추가합니다.')
  })

  it('chat:ignoreChanged removed는 삭제 문장을 쓴다', () => {
    const event: ServerEvent = { type: 'chat:ignoreChanged', name: '철수', change: 'removed' }
    expect(describeChatEvent(event)).toBe('철수님을 이야기 듣기 거부 대상에서 삭제합니다.')
  })
})

describe('chat:said — 채널은 분류 이름이 전한다', () => {
  const cases: ReadonlyArray<[ChatSaidEvent['channel'], string]> = [
    ['say', '말'],
    ['yell', '외침'],
    ['pose', '표현'],
    ['broadcast', '잡담'],
    ['cheer', '환호'],
  ]

  it.each(cases)('%s 채널의 분류 이름 — %s', (channel, label) => {
    const event: ChatSaidEvent = {
      type: 'chat:said',
      channel,
      speakerCharacterId: 'c1',
      speakerName: '가람',
      text: '안녕',
    }
    expect(logCategoryOf(event, null).label).toBe(label)
    expect(chatSaidParts(event)).toEqual({ speaker: '가람', text: '안녕' })
    expect(describeChatEvent(event)).toBe('가람: 안녕')
  })
})
