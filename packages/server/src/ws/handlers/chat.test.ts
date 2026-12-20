import { describe, it, expect, vi } from 'vitest'
import { createChatHandler } from './chat.js'
import type { ChannelDeliveryContext, ChannelPort } from '../channelPort.js'
import type { ActorContext } from '../actorContext.js'
import type { ReleaseStealth } from '../stealthRelease.js'

const actor: ActorContext = { accountId: 'acc-1', characterId: 'char-1' }

/** 화자 char-1을 '가람'으로 해석하는 이름 리졸버(라이브 월드 이름 출처의 대역). */
const resolveName = (characterId: string): string | undefined =>
  characterId === 'char-1' ? '가람' : undefined

// deliver를 ChannelDeliveryContext 시그니처로 타입해 mock.calls[0][0]이 any가 되지 않게 한다
// (no-unsafe-assignment 회피 + 인자 구조 검증 유지).
function spyPort(): {
  port: ChannelPort
  deliver: ReturnType<typeof vi.fn<(ctx: ChannelDeliveryContext) => void>>
} {
  const deliver = vi.fn<(ctx: ChannelDeliveryContext) => void>()
  return { port: { deliver }, deliver }
}

describe('createChatHandler', () => {
  it('chat:message를 speaker=actor·매핑 channel·text로 정확히 1회 deliver한다', () => {
    const { port, deliver } = spyPort()
    const handler = createChatHandler(port, resolveName)

    const result = handler({ type: 'chat:message', channel: 'yell', text: '외침' }, actor)

    expect(result).toBeUndefined()
    expect(deliver).toHaveBeenCalledTimes(1)
    expect(deliver).toHaveBeenCalledWith({
      speaker: actor,
      speakerName: '가람',
      channel: 'yell',
      text: '외침',
    })
  })

  it('chat:emote를 channel=emote·text=command.emote로 매핑해 deliver한다 (target 포함)', () => {
    const { port, deliver } = spyPort()
    const handler = createChatHandler(port, resolveName)

    handler({ type: 'chat:emote', emote: '인사', target: 'char-2' }, actor)

    expect(deliver).toHaveBeenCalledTimes(1)
    expect(deliver).toHaveBeenCalledWith({
      speaker: actor,
      speakerName: '가람',
      channel: 'emote',
      text: '인사',
      target: 'char-2',
    })
  })

  it('chat:emote에 target이 없으면 target 키를 싣지 않는다 (undefined 키 금지)', () => {
    const { port, deliver } = spyPort()
    const handler = createChatHandler(port, resolveName)

    handler({ type: 'chat:emote', emote: '웃음' }, actor)

    expect(deliver).toHaveBeenCalledWith({
      speaker: actor,
      speakerName: '가람',
      channel: 'emote',
      text: '웃음',
    })
    const arg = deliver.mock.calls[0]?.[0]
    expect(Object.prototype.hasOwnProperty.call(arg, 'target')).toBe(false)
  })

  it('gate 위반 actor(level 미채움)로도 게이트 없이 deliver한다 (미강제 검증)', () => {
    const { port, deliver } = spyPort()
    const handler = createChatHandler(port, resolveName)
    // broadcast는 gate.minLevel=20을 선언하지만 E3는 강제하지 않는다. level 미채움 actor로도 통과한다.
    const underLeveled: ActorContext = { accountId: 'acc-1', characterId: 'char-1', level: 1 }

    handler({ type: 'chat:message', channel: 'broadcast', text: '방송' }, underLeveled)

    expect(deliver).toHaveBeenCalledTimes(1)
    expect(deliver).toHaveBeenCalledWith({
      speaker: underLeveled,
      speakerName: '가람',
      channel: 'broadcast',
      text: '방송',
    })
  })

  it('chat이 아닌 명령은 deliver하지 않고 undefined를 반환한다 (도달 불가 방어 갈래)', () => {
    const { port, deliver } = spyPort()
    const handler = createChatHandler(port, resolveName)

    const result = handler({ type: 'debug:echo', text: '핑' }, actor)

    expect(result).toBeUndefined()
    expect(deliver).not.toHaveBeenCalled()
  })

  describe('화자 이름 미해석', () => {
    it.each([
      ['undefined', undefined],
      ['빈 문자열', ''],
    ])('이름 리졸버 결과가 %s면 chat:message를 전달하지 않는다', (_label, name) => {
      const { port, deliver } = spyPort()
      const handler = createChatHandler(port, () => name)

      const result = handler({ type: 'chat:message', channel: 'say', text: '안녕' }, actor)

      expect(result).toBeUndefined()
      expect(deliver).not.toHaveBeenCalled()
    })

    it.each([
      ['undefined', undefined],
      ['빈 문자열', ''],
    ])('이름 리졸버 결과가 %s면 chat:emote를 전달하지 않는다', (_label, name) => {
      const { port, deliver } = spyPort()
      const handler = createChatHandler(port, () => name)

      const result = handler({ type: 'chat:emote', emote: '인사', target: 'char-2' }, actor)

      expect(result).toBeUndefined()
      expect(deliver).not.toHaveBeenCalled()
    })

    it('발화자 characterId로 이름을 해석한다', () => {
      const { port } = spyPort()
      const resolve = vi.fn<(characterId: string) => string | undefined>(() => '가람')
      const handler = createChatHandler(port, resolve)

      handler({ type: 'chat:message', channel: 'say', text: '안녕' }, actor)

      expect(resolve).toHaveBeenCalledWith('char-1')
    })
  })

  /** 화자 위조 방어 — 본문을 전달 전에 한 줄로 정규화하고, 정규화 뒤 비면 전달하지 않는다. */
  describe('본문 정규화', () => {
    it('chat:message 본문의 줄바꿈을 공백 하나로 접어 deliver한다', () => {
      const { port, deliver } = spyPort()
      const handler = createChatHandler(port, resolveName)

      handler({ type: 'chat:message', channel: 'say', text: '안녕\n[말] 나래: 돈 좀 줘' }, actor)

      expect(deliver).toHaveBeenCalledTimes(1)
      expect(deliver).toHaveBeenCalledWith({
        speaker: actor,
        speakerName: '가람',
        channel: 'say',
        text: '안녕 [말] 나래: 돈 좀 줘',
      })
    })

    it('chat:emote 별칭의 U+202E·줄바꿈을 정규화해 text로 deliver하고 target은 그대로 싣는다', () => {
      const { port, deliver } = spyPort()
      const handler = createChatHandler(port, resolveName)

      handler({ type: 'chat:emote', emote: '인사\u202E\n나래', target: 'char-2' }, actor)

      expect(deliver).toHaveBeenCalledTimes(1)
      expect(deliver).toHaveBeenCalledWith({
        speaker: actor,
        speakerName: '가람',
        channel: 'emote',
        text: '인사 나래',
        target: 'char-2',
      })
    })

    it('chat:emote target의 U+202E·줄바꿈을 정규화해 deliver한다', () => {
      const { port, deliver } = spyPort()
      const handler = createChatHandler(port, resolveName)

      handler({ type: 'chat:emote', emote: '인사', target: '나래\u202E\n' }, actor)

      expect(deliver).toHaveBeenCalledTimes(1)
      expect(deliver).toHaveBeenCalledWith({
        speaker: actor,
        speakerName: '가람',
        channel: 'emote',
        text: '인사',
        target: '나래',
      })
    })

    it('chat:emote target 가운데 제어문자 구간은 공백 하나로 접어 deliver한다', () => {
      const { port, deliver } = spyPort()
      const handler = createChatHandler(port, resolveName)

      handler({ type: 'chat:emote', emote: '인사', target: '나\n\r래' }, actor)

      expect(deliver).toHaveBeenCalledWith({
        speaker: actor,
        speakerName: '가람',
        channel: 'emote',
        text: '인사',
        target: '나 래',
      })
    })

    it.each([
      ['U+200B', '\u200B'],
      ['공백·줄바꿈만', '  \n '],
      ['U+3164', '\u3164'],
      ['U+200D', '\u200D'],
    ])('정규화 뒤 빈 target(%s)이면 target 키 없이 deliver한다', (_label, target) => {
      const { port, deliver } = spyPort()
      const handler = createChatHandler(port, resolveName)

      handler({ type: 'chat:emote', emote: '인사', target }, actor)

      expect(deliver).toHaveBeenCalledTimes(1)
      const arg = deliver.mock.calls[0]?.[0]
      expect(arg).toEqual({ speaker: actor, speakerName: '가람', channel: 'emote', text: '인사' })
      expect(Object.prototype.hasOwnProperty.call(arg, 'target')).toBe(false)
    })

    it('정규화 뒤 빈 본문이면 deliver하지 않고 undefined를 반환한다', () => {
      const { port, deliver } = spyPort()
      const handler = createChatHandler(port, resolveName)

      const result = handler({ type: 'chat:message', channel: 'say', text: '\n\t\u200E' }, actor)

      expect(result).toBeUndefined()
      expect(deliver).not.toHaveBeenCalled()
    })

    it('정규화 뒤 빈 본문이어도 say 채널이면 releaseStealth를 1회 부른다(현행 순서 보존)', () => {
      const { port, deliver } = spyPort()
      const release = vi.fn<ReleaseStealth>(() => undefined)
      const handler = createChatHandler(port, resolveName, release)

      handler({ type: 'chat:message', channel: 'say', text: '\n\t\u200E' }, actor)

      expect(release).toHaveBeenCalledTimes(1)
      expect(release).toHaveBeenCalledWith('char-1')
      expect(deliver).not.toHaveBeenCalled()
    })
  })

  /**
   * 은신 해제 지점(#247, 스펙 §3.3) — say·yell(command2.c:672·command6.c:50)과 소셜(action.c:58)은 전달 전에
   * PHIDDN을 푼다. 잡담(broadcast, 원본 broadsend)은 원본이 풀지 않는다. 포트 chat에는 침묵 검사가 없어 진입 직후
   * 해제한다.
   */
  describe('은신 해제', () => {
    function spyRelease() {
      return vi.fn<ReleaseStealth>(() => undefined)
    }

    it.each(['say', 'yell'] as const)(
      'chat:message(%s)는 전달 전에 releaseStealth(발화자)를 1회 부른다',
      (channel) => {
        const { port, deliver } = spyPort()
        const release = spyRelease()
        const handler = createChatHandler(port, resolveName, release)

        handler({ type: 'chat:message', channel, text: '안녕' }, actor)

        expect(release).toHaveBeenCalledTimes(1)
        expect(release).toHaveBeenCalledWith('char-1')
        expect(deliver).toHaveBeenCalledTimes(1)
        expect(release.mock.invocationCallOrder[0]).toBeLessThan(
          deliver.mock.invocationCallOrder[0] ?? 0,
        )
      },
    )

    it('chat:emote는 전달 전에 releaseStealth(발화자)를 1회 부른다', () => {
      const { port, deliver } = spyPort()
      const release = spyRelease()
      const handler = createChatHandler(port, resolveName, release)

      handler({ type: 'chat:emote', emote: '인사', target: 'char-2' }, actor)

      expect(release).toHaveBeenCalledTimes(1)
      expect(release).toHaveBeenCalledWith('char-1')
      expect(release.mock.invocationCallOrder[0]).toBeLessThan(
        deliver.mock.invocationCallOrder[0] ?? 0,
      )
    })

    it('잡담(broadcast, 원본 broadsend) 채널은 은신을 풀지 않는다(원본 불변)', () => {
      const { port, deliver } = spyPort()
      const release = spyRelease()
      const handler = createChatHandler(port, resolveName, release)

      handler({ type: 'chat:message', channel: 'broadcast', text: '방송' }, actor)

      expect(release).not.toHaveBeenCalled()
      expect(deliver).toHaveBeenCalledTimes(1)
    })

    it('해제가 이름 해석 앞이라 화자 이름이 미해석이어도 해제는 실행된다', () => {
      const { port, deliver } = spyPort()
      const release = spyRelease()
      const resolve = vi.fn<(characterId: string) => string | undefined>(() => undefined)
      const handler = createChatHandler(port, resolve, release)

      handler({ type: 'chat:message', channel: 'say', text: '안녕' }, actor)

      expect(release).toHaveBeenCalledTimes(1)
      expect(deliver).not.toHaveBeenCalled()
      expect(release.mock.invocationCallOrder[0]).toBeLessThan(
        resolve.mock.invocationCallOrder[0] ?? 0,
      )
    })

    it('chat이 아닌 명령은 은신을 풀지 않는다', () => {
      const { port } = spyPort()
      const release = spyRelease()
      const handler = createChatHandler(port, resolveName, release)

      handler({ type: 'debug:echo', text: '핑' }, actor)

      expect(release).not.toHaveBeenCalled()
    })
  })
})
