import { describe, expect, it } from 'vitest'
import type { ServerEvent } from 'shared'
import { GLOBAL_CHAT_MESSAGES } from '../chat/chatMessages.js'
import { waitFor } from './wsTestClient.testutil.js'
import {
  enterAs,
  liveAccount,
  makeMultiAccountApp,
  shutdownApp,
  useLiveWorldTestEnv,
} from './multiAccountLiveWorld.testutil.js'

/*
 * 잡담·환호 라이브 월드 통합 테스트(스펙 §3.4·§3.10 server 통합) — 실제 방 그래프와 plugin 조립
 * (`buildGameCommandDeps(…, createResolveLiveConnection(registry))`)을 계정 둘의 소켓으로 관통한다. 화자 A와
 * 청자 B는 서로 다른 방에 있다 — 전역 채널은 방과 무관하게 라이브 접속자 전원에게 간다.
 */

const ROOM_A = 1
const ROOM_B = 1001
const SPEAKER = 'char-global-speaker'
const LISTENER = 'char-global-listener'
const SPEAKER_HP = 42

const global = (channel: 'broadcast' | 'cheer', id: string) =>
  JSON.stringify({ type: 'chat:global', channel, text: '안녕하세요', id })

const saidOf = (events: readonly ServerEvent[], channel: 'broadcast' | 'cheer') =>
  events.filter((e) => e.type === 'chat:said' && e.channel === channel)

describe('잡담·환호 — 실제 라이브 월드 (§3.4)', () => {
  useLiveWorldTestEnv()

  it('레벨 20 A의 잡담이 다른 방 B에게 chat:said{broadcast}로 가고 A는 비용 2만큼 준 hp를 받는다', async () => {
    const speaker = liveAccount(SPEAKER, '잡담이', {
      level: 20,
      currentRoom: ROOM_A,
      hpCurrent: SPEAKER_HP,
    })
    const listener = liveAccount(LISTENER, '듣는이', { currentRoom: ROOM_B })
    const { app } = makeMultiAccountApp([speaker, listener])
    await app.ready()
    const a = await enterAs(app, speaker)
    const b = await enterAs(app, listener)
    const statsBefore = a.events.filter((e) => e.type === 'character:stats').length

    a.ws.send(global('broadcast', 'g1'))

    await waitFor(() => saidOf(b.events, 'broadcast').length > 0)
    expect(saidOf(b.events, 'broadcast')).toEqual([
      {
        type: 'chat:said',
        channel: 'broadcast',
        speakerCharacterId: SPEAKER,
        speakerName: '잡담이',
        text: '안녕하세요',
      },
    ])
    await waitFor(() => a.events.filter((e) => e.type === 'character:stats').length > statsBefore)
    const stats = a.events.filter((e) => e.type === 'character:stats').slice(statsBefore)
    expect(stats).toEqual([expect.objectContaining({ hpCurrent: SPEAKER_HP - 2 })])
    // 발화자도 수신 필터를 통과하면 자기 잡담을 받는다.
    await waitFor(() => saidOf(a.events, 'broadcast').length > 0)

    await shutdownApp(app, [a.ws, b.ws])
  })

  it('레벨 19의 잡담은 rule_rejected 원문이다', async () => {
    const speaker = liveAccount(SPEAKER, '잡담이', { level: 19, currentRoom: ROOM_A })
    const { app } = makeMultiAccountApp([speaker])
    await app.ready()
    const a = await enterAs(app, speaker)

    a.ws.send(global('broadcast', 'g2'))

    await waitFor(() => a.events.some((e) => e.type === 'error'))
    expect(a.events.filter((e) => e.type === 'error')).toEqual([
      {
        type: 'error',
        code: 'rule_rejected',
        message: '당신의 레벨로는 잡담을 할 수 없습니다.',
        correlationId: 'g2',
      },
    ])
    expect(GLOBAL_CHAT_MESSAGES.broadcast.lowLevel).toBe('당신의 레벨로는 잡담을 할 수 없습니다.')

    await shutdownApp(app, [a.ws])
  })

  it('B가 잡담듣기를 설정하면 A의 잡담은 받지 않고 환호는 받는다', async () => {
    const speaker = liveAccount(SPEAKER, '잡담이', {
      level: 20,
      currentRoom: ROOM_A,
      hpCurrent: 200,
    })
    const listener = liveAccount(LISTENER, '듣는이', { currentRoom: ROOM_B })
    const { app } = makeMultiAccountApp([speaker, listener])
    await app.ready()
    const a = await enterAs(app, speaker)
    const b = await enterAs(app, listener)

    b.ws.send(JSON.stringify({ type: 'character:setOption', option: 'broadcast', id: 'o1' }))
    await waitFor(() => b.events.some((e) => e.type === 'character:options' && !e.broadcast))

    a.ws.send(global('broadcast', 'g3'))
    await waitFor(() => saidOf(a.events, 'broadcast').length > 0)
    a.ws.send(global('cheer', 'g4'))
    await waitFor(() => saidOf(b.events, 'cheer').length > 0)

    // 잡담은 환호보다 먼저 같은 fan-out 순서로 보냈으므로, 환호가 도착했으면 잡담은 오지 않은 것이다.
    expect(saidOf(b.events, 'broadcast')).toEqual([])
    expect(saidOf(b.events, 'cheer')).toEqual([
      expect.objectContaining({ channel: 'cheer', speakerName: '잡담이', text: '안녕하세요' }),
    ])

    await shutdownApp(app, [a.ws, b.ws])
  })
})
