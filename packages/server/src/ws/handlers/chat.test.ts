import { describe, it, expect, vi } from 'vitest'
import { createChatHandler, noActorFlags } from './chat.js'
import type { ChannelDeliveryContext, ChannelPort } from '../channelPort.js'
import type { ActorContext } from '../actorContext.js'
import type { ReleaseStealth } from '../stealthRelease.js'
import { F_SET, PSILNC } from '../../world/hexFlags.js'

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

  it('chat:message(pose)는 channel: pose 컨텍스트로 deliver한다', () => {
    const { port, deliver } = spyPort()
    const handler = createChatHandler(port, resolveName)

    handler({ type: 'chat:message', channel: 'pose', text: '웃는다' }, actor)

    expect(deliver).toHaveBeenCalledTimes(1)
    expect(deliver).toHaveBeenCalledWith({
      speaker: actor,
      speakerName: '가람',
      channel: 'pose',
      text: '웃는다',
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

    it('정규화 뒤 빈 본문이면 deliver하지 않고 은신도 풀지 않은 채 빈 본문 원문으로 거부한다', () => {
      const { port, deliver } = spyPort()
      const release = vi.fn<ReleaseStealth>(() => undefined)
      const handler = createChatHandler(port, resolveName, release)

      const result = handler(
        { type: 'chat:message', channel: 'say', text: '\n\t\u200E', id: 'c1' },
        actor,
      )

      expect(result).toEqual({
        type: 'error',
        code: 'rule_rejected',
        message: '뭘 말하고 싶으세요?',
        correlationId: 'c1',
      })
      expect(release).not.toHaveBeenCalled()
      expect(deliver).not.toHaveBeenCalled()
    })
  })

  /**
   * 은신 해제 지점(#247, 스펙 §3.3) — say·yell(command2.c:672·command6.c:50)과 소셜(action.c:58)은 전달 전에
   * PHIDDN을 푼다. say·yell·pose는 빈 본문·침묵 판정 뒤, 감정표현은 침묵 판정 앞에서 푼다(스펙 §3.3 1).
   */
  describe('은신 해제', () => {
    function spyRelease() {
      return vi.fn<ReleaseStealth>(() => undefined)
    }

    // 표현(pose)도 말과 같이 은신을 푼다(D7).
    it.each(['say', 'yell', 'pose'] as const)(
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

  /**
   * 빈 본문·침묵 거부(스펙 §1.1.1·§3.3 1, D19). say·yell·pose는 정규화 → 빈 본문 → PSILNC → 은신 해제 순서이고,
   * 감정표현은 은신 해제 → PSILNC 순서다. 침묵은 합성 플래그(`resolveActorFlags`)의 PSILNC만 보고 클래스 예외가 없다.
   */
  describe('빈 본문·침묵 거부', () => {
    const SILENCED = F_SET('0000000000000000', PSILNC)
    const silenced = () => SILENCED

    function spies() {
      const { port, deliver } = spyPort()
      const release = vi.fn<ReleaseStealth>(() => undefined)
      return { port, deliver, release }
    }

    const EMPTY = [
      ['say', '뭘 말하고 싶으세요?'],
      ['yell', '무슨말을 외치려구요?'],
      ['pose', '무슨말을 표현하시려구요?'],
    ] as const

    const SILENCE = [
      ['say', '말을 해 보았지만 이 방 밖의 사람들은 들리지 않는듯 하군요.'],
      ['yell', '당신의 목소리가 너무 약해서 외칠수 없습니다.'],
      ['pose', '당신은 지금당장 그것을 할 수 없습니다.'],
    ] as const

    it.each(EMPTY)(
      '%s 본문이 정규화 뒤 비면 원문 %s로 거부하고 해제·전달이 없다',
      (channel, message) => {
        const { port, deliver, release } = spies()
        const handler = createChatHandler(port, resolveName, release)

        const result = handler(
          { type: 'chat:message', channel, text: ' \u200B\n', id: 'm1' },
          actor,
        )

        expect(result).toEqual({
          type: 'error',
          code: 'rule_rejected',
          message,
          correlationId: 'm1',
        })
        expect(release).not.toHaveBeenCalled()
        expect(deliver).not.toHaveBeenCalled()
      },
    )

    it.each(SILENCE)(
      '%s 화자가 PSILNC면 원문 %s로 거부하고 해제·전달이 없다',
      (channel, message) => {
        const { port, deliver, release } = spies()
        const flags = vi.fn(silenced)
        const handler = createChatHandler(port, resolveName, release, flags)

        const result = handler({ type: 'chat:message', channel, text: '안녕', id: 'm2' }, actor)

        expect(result).toEqual({
          type: 'error',
          code: 'rule_rejected',
          message,
          correlationId: 'm2',
        })
        expect(flags).toHaveBeenCalledWith('char-1')
        expect(release).not.toHaveBeenCalled()
        expect(deliver).not.toHaveBeenCalled()
      },
    )

    it.each(EMPTY)('%s 빈 본문이면서 침묵이면 빈 본문 원문 %s가 먼저다', (channel, message) => {
      const { port, deliver, release } = spies()
      const handler = createChatHandler(port, resolveName, release, silenced)

      const result = handler({ type: 'chat:message', channel, text: '', id: 'm3' }, actor)

      expect(result).toEqual({ type: 'error', code: 'rule_rejected', message, correlationId: 'm3' })
      expect(release).not.toHaveBeenCalled()
      expect(deliver).not.toHaveBeenCalled()
    })

    it('id가 없는 명령의 거부에는 correlationId 키가 없다', () => {
      const { port } = spies()
      const handler = createChatHandler(port, resolveName, undefined, silenced)

      const result = handler({ type: 'chat:message', channel: 'say', text: '안녕' }, actor)

      expect(result).toEqual({
        type: 'error',
        code: 'rule_rejected',
        message: '말을 해 보았지만 이 방 밖의 사람들은 들리지 않는듯 하군요.',
      })
    })

    it('chat:emote가 침묵이면 은신을 1회 푼 뒤 "한마디도 할수 없습니다!"로 거부하고 전달하지 않는다', () => {
      const { port, deliver, release } = spies()
      const flags = vi.fn(silenced)
      const handler = createChatHandler(port, resolveName, release, flags)

      const result = handler({ type: 'chat:emote', emote: '인사', id: 'e1' }, actor)

      expect(result).toEqual({
        type: 'error',
        code: 'rule_rejected',
        message: '한마디도 할수 없습니다!',
        correlationId: 'e1',
      })
      expect(release).toHaveBeenCalledTimes(1)
      expect(release).toHaveBeenCalledWith('char-1')
      expect(release.mock.invocationCallOrder[0]).toBeLessThan(
        flags.mock.invocationCallOrder[0] ?? 0,
      )
      expect(deliver).not.toHaveBeenCalled()
    })

    it('chat:emote 빈 별칭은 침묵이 아니면 조용히 버린다(응답 없음, 은신 해제는 일어남)', () => {
      const { port, deliver, release } = spies()
      const handler = createChatHandler(port, resolveName, release, () => '0000000000000000')

      const result = handler({ type: 'chat:emote', emote: '\u200B', id: 'e2' }, actor)

      expect(result).toBeUndefined()
      expect(release).toHaveBeenCalledTimes(1)
      expect(deliver).not.toHaveBeenCalled()
    })

    // 핸들러는 클래스를 읽지 않는다 — class 12(DM) 캐릭터도 합성 플래그에 PSILNC가 있으면 거부된다.
    it('클래스 예외가 없다 — class 12 캐릭터도 PSILNC면 거부한다', () => {
      const { port, deliver } = spies()
      const dmFlags = (characterId: string) => (characterId === 'char-1' ? SILENCED : '')
      const handler = createChatHandler(port, resolveName, undefined, dmFlags)

      const result = handler(
        { type: 'chat:message', channel: 'yell', text: '도와줘', id: 'm4' },
        actor,
      )

      expect(result).toMatchObject({
        code: 'rule_rejected',
        message: '당신의 목소리가 너무 약해서 외칠수 없습니다.',
      })
      expect(deliver).not.toHaveBeenCalled()
    })

    it('resolveActorFlags 미주입(3-인자 팩토리)이면 침묵 판정 없이 전달한다', () => {
      const { port, deliver, release } = spies()
      const handler = createChatHandler(port, resolveName, release)

      const result = handler(
        { type: 'chat:message', channel: 'say', text: '안녕', id: 'm5' },
        actor,
      )

      expect(result).toBeUndefined()
      expect(release).toHaveBeenCalledTimes(1)
      expect(deliver).toHaveBeenCalledTimes(1)
    })

    it('noActorFlags는 플래그 없음(빈 문자열)이다', () => {
      expect(noActorFlags('char-1')).toBe('')
    })

    it.each(['say', 'yell', 'pose'] as const)(
      '%s 침묵이 아니면 은신 해제 뒤 이름 해석·전달이고, 이름 미해석이면 응답 없이 전달하지 않는다',
      (channel) => {
        const { port, deliver, release } = spies()
        const handler = createChatHandler(
          port,
          () => undefined,
          release,
          () => '0000000000000000',
        )

        const result = handler({ type: 'chat:message', channel, text: '안녕', id: 'm6' }, actor)

        expect(result).toBeUndefined()
        expect(release).toHaveBeenCalledTimes(1)
        expect(deliver).not.toHaveBeenCalled()
      },
    )
  })
})
