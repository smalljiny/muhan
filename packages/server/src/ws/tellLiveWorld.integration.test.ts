import { describe, expect, it } from 'vitest'
import type { ServerEvent } from 'shared'
import { waitFor } from './wsTestClient.testutil.js'
import {
  enterAs,
  liveAccount,
  makeMultiAccountApp,
  shutdownApp,
  useLiveWorldTestEnv,
  type LiveAccount,
  type MultiAccountApp,
} from './multiAccountLiveWorld.testutil.js'

/*
 * 이야기·대답·듣기거부 라이브 월드 통합 테스트(스펙 §3.5·§3.10 server 통합) — plugin 조립의 세션 레지스트리
 * 연결 리졸버(`createResolveLiveConnection`)와 접속 단위 상태(D9)를 계정 둘의 소켓으로 관통한다. A와 B는 서로 다른
 * 방에 있다 — 개인 채널은 방과 무관하다.
 */

const ROOM_A = 1
const ROOM_B = 1001
const SENDER = 'char-tell-sender'
const RECEIVER = 'char-tell-receiver'

const send = (ws: { send(data: string): void }, command: object) => ws.send(JSON.stringify(command))
const ofType = <T extends ServerEvent['type']>(events: readonly ServerEvent[], type: T) =>
  events.filter((e): e is Extract<ServerEvent, { type: T }> => e.type === type)
const errorWith = (events: readonly ServerEvent[], id: string) =>
  ofType(events, 'error').filter((e) => e.correlationId === id)

async function enterPair(): Promise<{
  app: MultiAccountApp
  a: Awaited<ReturnType<typeof enterAs>>
  b: Awaited<ReturnType<typeof enterAs>>
}> {
  const sender: LiveAccount = liveAccount(SENDER, '철수', { currentRoom: ROOM_A })
  const receiver: LiveAccount = liveAccount(RECEIVER, 'Bobby', { currentRoom: ROOM_B })
  const { app } = makeMultiAccountApp([sender, receiver])
  await app.ready()
  const a = await enterAs(app, sender)
  const b = await enterAs(app, receiver)
  return { app, a, b }
}

describe('이야기·대답·듣기거부 — 실제 라이브 월드 (§3.5)', () => {
  useLiveWorldTestEnv()

  it('소문자 접두로 이야기하면 B가 chat:told를 받고, B의 대답은 A에게 간다', async () => {
    const { app, a, b } = await enterPair()

    send(a.ws, { type: 'chat:tell', target: 'bob', text: 'Hi There', id: 't1' })

    await waitFor(() => ofType(b.events, 'chat:told').length > 0)
    expect(ofType(b.events, 'chat:told')).toEqual([
      { type: 'chat:told', speakerName: '철수', text: 'Hi There' },
    ])
    await waitFor(() => ofType(a.events, 'chat:tellSent').length > 0)
    expect(ofType(a.events, 'chat:tellSent')).toEqual([
      { type: 'chat:tellSent', targetName: 'Bobby', text: 'Hi There' },
    ])

    send(b.ws, { type: 'chat:reply', text: '고마워', id: 'r1' })

    await waitFor(() => ofType(a.events, 'chat:told').length > 0)
    expect(ofType(a.events, 'chat:told')).toEqual([
      { type: 'chat:told', speakerName: 'Bobby', text: '고마워' },
    ])

    await shutdownApp(app, [a.ws, b.ws])
  })

  it('B가 A를 듣기거부하면 거부 목록 문구, 이야기듣기를 설정하면 수신 거부 문구다', async () => {
    const { app, a, b } = await enterPair()

    send(b.ws, { type: 'chat:ignore', target: '철수', id: 'i1' })
    await waitFor(() => ofType(b.events, 'chat:ignoreChanged').length > 0)
    expect(ofType(b.events, 'chat:ignoreChanged')).toEqual([
      { type: 'chat:ignoreChanged', name: '철수', change: 'added' },
    ])

    send(a.ws, { type: 'chat:tell', target: 'Bobby', text: '안녕', id: 't2' })
    await waitFor(() => errorWith(a.events, 't2').length > 0)
    expect(errorWith(a.events, 't2')).toEqual([
      {
        type: 'error',
        code: 'rule_rejected',
        message: 'Bobby님은 이야기 거부중입니다.',
        correlationId: 't2',
      },
    ])

    send(b.ws, { type: 'character:setOption', option: 'tells', id: 'o1' })
    await waitFor(() => b.events.some((e) => e.type === 'character:options' && !e.tells))

    send(a.ws, { type: 'chat:tell', target: 'Bobby', text: '안녕', id: 't3' })
    await waitFor(() => errorWith(a.events, 't3').length > 0)
    expect(errorWith(a.events, 't3')).toEqual([
      {
        type: 'error',
        code: 'rule_rejected',
        message: 'Bobby님은 이야기 듣기 거부 상태입니다.',
        correlationId: 't3',
      },
    ])
    expect(ofType(b.events, 'chat:told')).toEqual([])

    await shutdownApp(app, [a.ws, b.ws])
  })
})
