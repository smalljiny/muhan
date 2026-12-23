import { describe, expect, it } from 'vitest'
import type { WebSocket } from 'ws'
import type { ServerEvent } from 'shared'
import { waitFor } from './wsTestClient.testutil.js'
import {
  enterAs,
  liveAccount,
  makeMultiAccountApp,
  shutdownApp,
  useLiveWorldTestEnv,
} from './multiAccountLiveWorld.testutil.js'
import { arrivedNotice, departedNotice } from './worldNotice.js'

/*
 * 입장·퇴장 공지 라이브 월드 통합 테스트(스펙 §3.5, D11·D12·D13) — 실제 방 그래프와 plugin 조립
 * (`withEntryWirings(createLiveWorldWiring(…))`)을 계정 여럿의 소켓으로 관통한다. 관찰자와 입장·퇴장자는 서로
 * 다른 방에 있다 — 공지는 방과 무관하게 라이브 접속자에게 간다.
 */

const ROOM_A = 1
const ROOM_B = 1001
const WATCHER = 'char-notice-watcher'
const MOVER = 'char-notice-mover'
const WITNESS = 'char-notice-witness'

const watcher = () => liveAccount(WATCHER, '지켜봄', { currentRoom: ROOM_A })
const mover = () => liveAccount(MOVER, '오고감', { currentRoom: ROOM_B, class: 3 })
const witness = () => liveAccount(WITNESS, '증인', { currentRoom: ROOM_B })

const noticesOf = (events: readonly ServerEvent[]) => events.filter((e) => e.type === 'chat:notice')
const arrivedOf = (a: ReturnType<typeof mover>) => arrivedNotice(a.character)
const departedOf = (a: ReturnType<typeof mover>) => departedNotice(a.character.name)

/** 클라이언트 소켓이 닫혔는지 기록한다. */
function trackClose(ws: WebSocket): { closed: boolean } {
  const state = { closed: false }
  ws.on('close', () => {
    state.closed = true
  })
  return state
}

describe('입장·퇴장 공지 — 실제 라이브 월드 (§3.5)', () => {
  useLiveWorldTestEnv()

  it('두 번째 접속의 입장 공지가 첫 접속에 도착하고 입장자 본인에게는 오지 않는다', async () => {
    const w = watcher()
    const m = mover()
    const { app } = makeMultiAccountApp([w, m])
    await app.ready()
    const a = await enterAs(app, w)
    const b = await enterAs(app, m)

    await waitFor(() => noticesOf(a.events).length > 0)
    expect(noticesOf(a.events)).toEqual([arrivedOf(m)])
    // 입장 공지는 본인 진입 프레임보다 먼저 나가므로, 진입이 끝났으면 본인 공지는 오지 않은 것이다.
    expect(noticesOf(b.events)).toEqual([])

    await shutdownApp(app, [a.ws, b.ws])
  })

  it('설정 잡담듣기로 거부한 접속자에게는 입장 공지가 도착하지 않는다', async () => {
    const w = watcher()
    const x = witness()
    const m = mover()
    const { app } = makeMultiAccountApp([w, x, m])
    await app.ready()
    const a = await enterAs(app, w)
    const c = await enterAs(app, x)
    a.ws.send(JSON.stringify({ type: 'character:setOption', option: 'broadcast', id: 'o1' }))
    await waitFor(() => a.events.some((e) => e.type === 'character:options' && !e.broadcast))
    const before = noticesOf(a.events).length

    const b = await enterAs(app, m)

    // 같은 fan-out 순회에서 증인이 받았으면 거부자는 받지 않은 것이다.
    await waitFor(() => noticesOf(c.events).some((e) => e.notice.kind === 'arrived'))
    expect(noticesOf(c.events)).toEqual([arrivedOf(m)])
    expect(noticesOf(a.events).slice(before)).toEqual([])

    await shutdownApp(app, [a.ws, b.ws, c.ws])
  })

  it('끝(quit)으로 나가면 퇴장 공지가 남은 접속자에게 도착한다', async () => {
    const w = watcher()
    const m = mover()
    const { app } = makeMultiAccountApp([w, m])
    await app.ready()
    const a = await enterAs(app, w)
    const b = await enterAs(app, m)

    b.ws.send(JSON.stringify({ type: 'session:quit', id: 'q1' }))

    await waitFor(() => noticesOf(a.events).length > 1)
    expect(noticesOf(a.events)).toEqual([arrivedOf(m), departedOf(m)])

    await shutdownApp(app, [a.ws, b.ws])
  })

  it('link-dead 뒤 유예 안에 재연결하면 입장·퇴장 공지를 내지 않는다', async () => {
    const w = watcher()
    const m = mover()
    const x = witness()
    const { app } = makeMultiAccountApp([w, m, x])
    await app.ready()
    const a = await enterAs(app, w)
    const b1 = await enterAs(app, m)

    b1.ws.terminate()
    await waitFor(() => app.wsSessionRegistry.get(MOVER)?.link === 'link-dead')
    const b2 = await enterAs(app, m)
    expect(b2.events.some((e) => e.type === 'session:resumed')).toBe(true)
    // 표지 — 재연결 뒤 증인이 들어온다. 증인 입장 공지가 왔으면 그 앞의 공지는 모두 도착했다.
    const c = await enterAs(app, x)

    await waitFor(() => noticesOf(a.events).length > 1)
    expect(noticesOf(a.events)).toEqual([arrivedOf(m), arrivedOf(x)])

    await shutdownApp(app, [a.ws, b2.ws, c.ws])
  })

  it('같은 캐릭터 새 로그인(evict)은 퇴장 → 입장 공지를 각 1건 낸다', async () => {
    const w = watcher()
    const m = mover()
    const { app } = makeMultiAccountApp([w, m])
    await app.ready()
    const a = await enterAs(app, w)
    const b1 = await enterAs(app, m)

    const b2 = await enterAs(app, m)

    await waitFor(() => noticesOf(a.events).length > 2)
    expect(noticesOf(a.events)).toEqual([arrivedOf(m), departedOf(m), arrivedOf(m)])
    expect(noticesOf(b2.events)).toEqual([])

    await shutdownApp(app, [a.ws, b1.ws, b2.ws])
  })

  it('서버 종료 일괄 종결은 퇴장 공지를 내지 않는다', async () => {
    const w = watcher()
    const m = mover()
    const { app } = makeMultiAccountApp([w, m])
    await app.ready()
    const a = await enterAs(app, w)
    const b = await enterAs(app, m)
    const aClose = trackClose(a.ws)
    const bClose = trackClose(b.ws)

    app.wsShutdown.markShuttingDown()
    app.wsShutdown.converge()

    // 먼저 종결된 쪽의 퇴장 공지는 나중 쪽이 닫히기 전에 도착한다 — 둘 다 닫혔으면 공지는 없었다.
    await waitFor(() => aClose.closed && bClose.closed)
    expect(noticesOf(a.events)).toEqual([arrivedOf(m)])
    expect(noticesOf(b.events)).toEqual([])

    await app.close()
  })
})
