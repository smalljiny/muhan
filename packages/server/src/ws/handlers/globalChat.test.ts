import { describe, expect, it, vi } from 'vitest'
import type { Character, ServerEvent } from 'shared'
import type { ActorContext } from '../actorContext.js'
import { assemblePlayerCombatState } from '../../combat/assemblePlayerCombatState.js'
import { createCombatRegistry } from '../../combat/combatRegistry.js'
import { composeCharacterFlags } from '../../character/flags.js'
import { makeCharacter } from '../../world/characterFixtures.testutil.js'
import { F_SET, PINVIS, PSILNC } from '../../world/hexFlags.js'
import { createLiveCharacterRegistry } from '../../world/liveCharacterRegistry.js'
import { CARETAKER, SUB_DM } from '../../combat/constants.js'
import { GLOBAL_CHAT_MESSAGES } from '../../chat/chatMessages.js'
import { createChatSessionStore } from '../chatSessionState.js'
import { createConnectionContext, type ConnectionContext } from '../connection.js'
import type { SocialChatDeps } from '../chatChannelDeps.js'
import { createSendToCharacter } from '../roomChannelPortAssembly.js'
import { normalizeHandlerEvents } from '../router.js'
import { createGlobalChatHandler } from './globalChat.js'

/**
 * chat:global 핸들러(스펙 §3.4 1~9, §1.1.1 잡담·환호) — 판정 순서(빈 본문 → 침묵 → 레벨 → 비용·목숨),
 * SUB_DM·CARETAKER 예외, 전투상태 hp 차감 확정, 접속 단위 `lastGlobalAt`(D5·D9), 수신 필터 fan-out을 고정한다.
 */

const NOW = 1000
const SPEAKER = 'char-speaker'
const ACTOR: ActorContext = { accountId: 'acct-speaker', characterId: SPEAKER }
const LISTENER = 'char-listener'
const SILENCED = F_SET('0000000000000000', PSILNC)

interface HarnessOptions {
  readonly speaker?: Partial<Character>
  readonly listener?: Partial<Character>
  readonly flags?: string
  readonly combatHp?: number
  readonly connected?: boolean
  readonly speakerName?: string | undefined
}

function harness(opts: HarnessOptions = {}) {
  const clock = { now: NOW }
  const speaker = makeCharacter({
    _id: SPEAKER,
    name: '말하미',
    class: 4,
    level: 20,
    hpCurrent: 50,
    mpCurrent: 9,
    ...opts.speaker,
  })
  const listener = makeCharacter({ _id: LISTENER, name: '듣보', level: 1, ...opts.listener })
  const liveRegistry = createLiveCharacterRegistry()
  liveRegistry.register({ character: speaker, inventory: [] })
  liveRegistry.register({ character: listener, inventory: [] })
  const combatRegistry = createCombatRegistry()
  if (opts.combatHp !== undefined) {
    const entry = { character: speaker, inventory: [] }
    const state = assemblePlayerCombatState(entry, composeCharacterFlags(speaker, NOW))
    state.hpCurrent = opts.combatHp
    combatRegistry.register(state)
  }
  const connection: ConnectionContext = createConnectionContext()
  const chatSessions = createChatSessionStore()
  const sent: Array<[string, ServerEvent]> = []
  const markCharacterDirty = vi.fn()
  const deps: SocialChatDeps = {
    liveRegistry,
    combatRegistry,
    resolveActorFlags: (id) => (id === SPEAKER ? (opts.flags ?? '') : ''),
    resolveCharacterName: (id) =>
      'speakerName' in opts && id === SPEAKER
        ? opts.speakerName
        : liveRegistry.get(id)?.character.name,
    now: () => clock.now,
    markCharacterDirty,
    sendToCharacter: vi.fn((id: string, event: ServerEvent) => {
      sent.push([id, event])
    }),
    logger: { error: vi.fn() },
    resolveConnection: (id) =>
      id === SPEAKER && opts.connected !== false ? connection : undefined,
    chatSessions,
  }
  const handler = createGlobalChatHandler(deps)
  const run = (channel: 'broadcast' | 'cheer', text = '안녕', id = 'g1') =>
    normalizeHandlerEvents(handler({ type: 'chat:global', channel, text, id }, ACTOR))
  return {
    deps,
    run,
    clock,
    sent,
    connection,
    chatSessions,
    markCharacterDirty,
    liveRegistry,
    combatRegistry,
  }
}

const reject = (message: string, id = 'g1') => [
  { type: 'error', code: 'rule_rejected', message, correlationId: id },
]

describe('createGlobalChatHandler — 판정 순서별 원문', () => {
  it.each(['broadcast', 'cheer'] as const)(
    '%s 빈 본문(정규화 뒤)은 "무슨 말을 하시려구요?"',
    (ch) => {
      const h = harness({ flags: SILENCED, speaker: { level: 1 } })
      expect(h.run(ch, '   ')).toEqual(reject('무슨 말을 하시려구요?'))
      expect(GLOBAL_CHAT_MESSAGES.empty).toBe('무슨 말을 하시려구요?')
    },
  )

  it.each([
    ['broadcast', '당신의 목소리가 너무 작아 잡담을 할 수 없습니다.'],
    ['cheer', '당신의 목소리가 너무 작아 환호를 할 수 없습니다.'],
  ] as const)('%s 침묵(class < SUB_DM)은 레벨보다 먼저 "%s"', (ch, message) => {
    const h = harness({ flags: SILENCED, speaker: { level: 1 } })
    expect(h.run(ch)).toEqual(reject(message))
  })

  it.each([
    ['broadcast', '당신의 레벨로는 잡담을 할 수 없습니다.'],
    ['cheer', '당신의 레벨로는 환호를 할 수 없습니다.'],
  ] as const)('%s 레벨 19(class < CARETAKER)는 목숨보다 먼저 "%s"', (ch, message) => {
    const h = harness({ speaker: { level: 19, hpCurrent: 1 } })
    expect(h.run(ch)).toEqual(reject(message))
  })

  it.each([
    ['broadcast', '당신의 목숨이 위태로워 잡담을 할 수 없습니다.'],
    ['cheer', '당신의 목숨이 위태로워 환호를 할 수 없습니다.'],
  ] as const)('%s hp = 비용(2)이면 "%s"로 거부한다', (ch, message) => {
    const h = harness({ speaker: { hpCurrent: 2 } })
    expect(h.run(ch)).toEqual(reject(message))
    expect(h.sent).toEqual([])
    expect(h.markCharacterDirty).not.toHaveBeenCalled()
  })

  it('hp는 등록된 전투상태 값을 쓴다 — 문서 hp가 넉넉해도 전투상태 hp ≤ 비용이면 거부', () => {
    const h = harness({ speaker: { hpCurrent: 50 }, combatHp: 2 })
    expect(h.run('broadcast')).toEqual(reject(GLOBAL_CHAT_MESSAGES.broadcast.lowHp))
  })

  it('거부는 lastGlobalAt을 바꾸지 않는다', () => {
    const h = harness({ speaker: { level: 19 } })
    h.run('broadcast')
    expect(h.chatSessions.get(h.connection).lastGlobalAt).toBeNull()
  })
})

describe('createGlobalChatHandler — 통과', () => {
  it('비용을 전투상태 hp에서 빼고 전투상태·라이브 문서·마킹 문서가 같고 응답은 character:stats다', () => {
    const h = harness({ combatHp: 40 })
    const events = h.run('broadcast')
    expect(h.combatRegistry.get(SPEAKER)?.hpCurrent).toBe(38)
    expect(h.liveRegistry.get(SPEAKER)?.character.hpCurrent).toBe(38)
    expect(h.markCharacterDirty).toHaveBeenCalledTimes(1)
    expect(h.markCharacterDirty.mock.calls[0]?.[1]).toMatchObject({ hpCurrent: 38, mpCurrent: 9 })
    expect(events).toEqual([expect.objectContaining({ type: 'character:stats', hpCurrent: 38 })])
  })

  it('전투상태가 없으면 문서 hp에서 뺀다', () => {
    const h = harness({ speaker: { hpCurrent: 50 } })
    const events = h.run('cheer')
    expect(h.liveRegistry.get(SPEAKER)?.character.hpCurrent).toBe(48)
    expect(events).toEqual([expect.objectContaining({ type: 'character:stats', hpCurrent: 48 })])
  })

  it('통과하면 발화자 포함 필터 통과자에게 가림 없는 chat:said를 보낸다(투명 화자도 이름 그대로)', () => {
    const h = harness({ flags: F_SET('0000000000000000', PINVIS) })
    h.run('broadcast', '  안녕 하세요 ')
    const event = {
      type: 'chat:said',
      channel: 'broadcast',
      speakerCharacterId: SPEAKER,
      speakerName: '말하미',
      text: '안녕 하세요',
    }
    expect(h.sent).toEqual([
      [SPEAKER, event],
      [LISTENER, event],
    ])
  })

  it('잡담 수신 필터 — noBroadcast 청자는 받지 않고, noCheer 청자는 잡담을 받는다', () => {
    const deaf = harness({ listener: { noBroadcast: true } })
    deaf.run('broadcast')
    expect(deaf.sent.map(([id]) => id)).toEqual([SPEAKER])
    const noCheer = harness({ listener: { noCheer: true } })
    noCheer.run('broadcast')
    expect(noCheer.sent.map(([id]) => id)).toEqual([SPEAKER, LISTENER])
  })

  it('noBroadcast인 발화자 본인은 자기 잡담을 받지 않지만 비용은 낸다', () => {
    const h = harness({ speaker: { noBroadcast: true } })
    const events = h.run('broadcast')
    expect(h.sent.map(([id]) => id)).toEqual([LISTENER])
    expect(events).toEqual([expect.objectContaining({ type: 'character:stats', hpCurrent: 48 })])
  })

  it('수신자 하나의 송신 예외가 나머지 수신자를 막지 않는다', () => {
    const h = harness()
    const received: string[] = []
    const deps: SocialChatDeps = {
      ...h.deps,
      sendToCharacter: (id) => {
        if (id === SPEAKER) throw new Error('boom')
        received.push(id)
      },
    }
    const events = normalizeHandlerEvents(
      createGlobalChatHandler(deps)(
        { type: 'chat:global', channel: 'broadcast', text: '안녕' },
        ACTOR,
      ),
    )
    expect(received).toEqual([LISTENER])
    expect(h.deps.logger.error).toHaveBeenCalledTimes(1)
    expect(events).toEqual([expect.objectContaining({ type: 'character:stats' })])
  })

  it('link-dead 수신자는 건너뛴다 — sendToCharacter가 소켓 없는 바인딩을 스킵한다', () => {
    const h = harness()
    const liveSocket = { id: 'sock-speaker' }
    const speakerConn = createConnectionContext()
    const deadConn = createConnectionContext()
    const safeSend = vi.fn()
    const sendToCharacter = createSendToCharacter<typeof liveSocket>({
      registry: {
        get: (id: string) =>
          id === SPEAKER
            ? {
                characterId: id,
                accountId: 'a',
                connection: speakerConn,
                link: 'live',
                graceTimer: null,
              }
            : {
                characterId: id,
                accountId: 'b',
                connection: deadConn,
                link: 'link-dead',
                graceTimer: null,
              },
      } as never,
      resolveSocket: (ctx) => (ctx === speakerConn ? liveSocket : undefined),
      safeSend,
    })
    createGlobalChatHandler({ ...h.deps, sendToCharacter })(
      { type: 'chat:global', channel: 'broadcast', text: '안녕' },
      ACTOR,
    )
    expect(safeSend).toHaveBeenCalledTimes(1)
    expect(safeSend.mock.calls[0]?.[0]).toBe(liveSocket)
  })

  it('CARETAKER 레벨 1은 레벨 판정을 통과한다(비용은 낸다)', () => {
    const h = harness({ speaker: { class: CARETAKER, level: 1, hpCurrent: 50 } })
    const events = h.run('broadcast')
    expect(events).toEqual([expect.objectContaining({ type: 'character:stats' })])
    expect(h.sent).toHaveLength(2)
  })

  it('SUB_DM은 침묵·hp·비용을 면제받고 응답 이벤트가 없지만 lastGlobalAt은 갱신된다', () => {
    const h = harness({ flags: SILENCED, speaker: { class: SUB_DM, level: 1, hpCurrent: 1 } })
    const events = h.run('cheer')
    expect(events).toEqual([])
    expect(h.markCharacterDirty).not.toHaveBeenCalled()
    expect(h.liveRegistry.get(SPEAKER)?.character.hpCurrent).toBe(1)
    expect(h.sent.map(([id]) => id)).toEqual([SPEAKER, LISTENER])
    expect(h.chatSessions.get(h.connection).lastGlobalAt).toBe(NOW)
  })
})

describe('createGlobalChatHandler — 비용 기준 시각(D5·D9)', () => {
  it('첫 발화(lastGlobalAt null)는 비용 2이고 now를 기록한다', () => {
    const h = harness({ speaker: { hpCurrent: 50 } })
    h.run('broadcast')
    expect(h.liveRegistry.get(SPEAKER)?.character.hpCurrent).toBe(48)
    expect(h.chatSessions.get(h.connection).lastGlobalAt).toBe(NOW)
  })

  it('직전 발화 10틱 뒤 비용은 34다', () => {
    const h = harness({ speaker: { hpCurrent: 100 } })
    h.run('broadcast')
    h.clock.now = NOW + 10
    h.run('broadcast')
    expect(h.liveRegistry.get(SPEAKER)?.character.hpCurrent).toBe(100 - 2 - 34)
  })

  it('잡담 뒤 환호가 같은 lastGlobalAt을 쓴다(t = 0 → 60)', () => {
    const h = harness({ speaker: { hpCurrent: 100 } })
    h.run('broadcast')
    h.run('cheer')
    expect(h.liveRegistry.get(SPEAKER)?.character.hpCurrent).toBe(100 - 2 - 60)
  })

  it('연결이 없으면 매번 비용 2이고 기록하지 않는다', () => {
    const h = harness({ connected: false, speaker: { hpCurrent: 100 } })
    h.run('broadcast')
    h.run('broadcast')
    expect(h.liveRegistry.get(SPEAKER)?.character.hpCurrent).toBe(96)
    expect(h.chatSessions.get(h.connection).lastGlobalAt).toBeNull()
  })
})

describe('createGlobalChatHandler — 조립 오류·은신', () => {
  it('라이브 미등록은 error{internal}이다', () => {
    const h = harness()
    h.liveRegistry.remove(SPEAKER)
    expect(h.run('broadcast')).toEqual([
      expect.objectContaining({ type: 'error', code: 'internal', correlationId: 'g1' }),
    ])
  })

  it('화자 이름 미해석이면 차감 전에 error{internal}이고 아무에게도 보내지 않는다', () => {
    const h = harness({ speakerName: undefined })
    expect(h.run('broadcast')).toEqual([
      expect.objectContaining({ type: 'error', code: 'internal', correlationId: 'g1' }),
    ])
    expect(h.markCharacterDirty).not.toHaveBeenCalled()
    expect(h.sent).toEqual([])
    expect(h.chatSessions.get(h.connection).lastGlobalAt).toBeNull()
  })

  it('은신을 풀지 않는다 — deps에 은신 해제 헬퍼 필드가 없다', () => {
    const h = harness()
    h.run('broadcast')
    expect(Object.keys(h.deps).some((k) => /stealth/i.test(k))).toBe(false)
  })

  it('chat:global이 아닌 명령은 무시한다', () => {
    const h = harness()
    const handler = createGlobalChatHandler(h.deps)
    expect(handler({ type: 'chat:message', channel: 'say', text: '안녕' }, ACTOR)).toBeUndefined()
  })
})
