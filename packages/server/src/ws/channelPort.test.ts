import { describe, it, expect } from 'vitest'
import { CHANNEL_METADATA } from './channelPort.js'

// 선언적 채널 메타데이터 검증 — E3는 어느 항목도 강제하지 않는다(선언만). 이 스펙은 테이블에
// 필수 선언 항목이 존재함만 고정한다(강제는 E4/E5/E7 어댑터의 책임).
describe('CHANNEL_METADATA (선언만·미강제)', () => {
  // 전역 채널(잡담·환호)은 ChannelPort를 거치지 않아 방 채널만 선언한다(D1·D4).
  it('4개 방 채널(say·yell·pose·emote)을 선언한다', () => {
    expect(Object.keys(CHANNEL_METADATA).sort()).toEqual(['emote', 'pose', 'say', 'yell'].sort())
  })

  it('표현(pose)은 방 내부 전파다', () => {
    expect(CHANNEL_METADATA.pose.audience).toBe('room')
  })

  it('각 채널이 audience·cost·gate 선언을 갖는다', () => {
    for (const meta of Object.values(CHANNEL_METADATA)) {
      expect(meta).toHaveProperty('audience')
      expect(meta).toHaveProperty('cost')
      expect(meta).toHaveProperty('gate')
    }
  })
})
