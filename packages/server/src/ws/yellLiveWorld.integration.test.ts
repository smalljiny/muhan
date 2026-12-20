import { describe, expect, it } from 'vitest'
import { loadWorldGraph } from '../world/worldGraph.js'
import { ROOM_CHAT_MESSAGES } from '../chat/chatMessages.js'
import { waitFor } from './wsTestClient.testutil.js'
import {
  enterAs,
  liveAccount,
  makeMultiAccountApp,
  shutdownApp,
  useLiveWorldTestEnv,
  type LiveAccount,
} from './multiAccountLiveWorld.testutil.js'

/*
 * 외침 인접 방 1홉 전파 라이브 월드 통합 테스트(D6, 원본 c6:56-63) — 실제 방 그래프(`loadWorldGraph()`)를
 * `buildApp({ liveWorldDeps })`(plugin 조립: `assembleRoomChannelPort` + `resolveRoomById`)에 싣고 계정 셋의
 * 소켓으로 관통한다(`pluginLiveWorld.test.ts` 하네스). 화자·같은 방 청자는 방 A, 인접 청자는 A의 출구 대상 방 B다.
 * 다계정 진입·종료 헬퍼는 `multiAccountLiveWorld.testutil.ts`가 맡는다.
 */

// ── 데이터 전제 ─────────────────────────────────────────────────────────────────────────────
/** 방 A — data/world 1번 방(무한대전). 출구 '밑'이 방 B로 간다. */
const ROOM_A = 1
/** 방 B — 방 A의 출구 대상 방. */
const ROOM_B = 1001

const SPEAKER = 'char-yell-speaker'
const NEIGHBOR = 'char-yell-neighbor'
const ADJACENT = 'char-yell-adjacent'
/** 침묵 상태 만료 틱 — 고정 now(0)보다 크면 활성이다. */
const SILENCE_UNTIL = 1_000_000

function account(characterId: string, name: string, room: number, silenced = false): LiveAccount {
  return liveAccount(characterId, name, {
    currentRoom: room,
    ...(silenced ? { statusEffects: { silence: { until: SILENCE_UNTIL } } } : {}),
  })
}

const yell = (id: string) =>
  JSON.stringify({ type: 'chat:message', channel: 'yell', text: '도와줘', id })

describe('외침 인접 방 1홉 전파 — 실제 방 그래프 (D6)', () => {
  useLiveWorldTestEnv()

  it('데이터 전제: 방 A의 출구가 다른 방 B를 가리키고 B가 그래프에 있다', () => {
    const graph = loadWorldGraph()
    const roomA = graph.get(ROOM_A)
    expect(roomA?.exits.map((exit) => exit.targetRoomId)).toContain(ROOM_B)
    expect(graph.has(ROOM_B)).toBe(true)
    expect(ROOM_B).not.toBe(ROOM_A)
  })

  it('A의 외침은 B 소켓에 chat:yellEchoed로, A의 다른 소켓에 chat:said{yell}로 간다', async () => {
    const speaker = account(SPEAKER, '외치미', ROOM_A)
    const neighbor = account(NEIGHBOR, '곁이', ROOM_A)
    const adjacent = account(ADJACENT, '옆방이', ROOM_B)
    const { app } = makeMultiAccountApp([speaker, neighbor, adjacent])
    await app.ready()
    const s = await enterAs(app, speaker)
    const n = await enterAs(app, neighbor)
    const b = await enterAs(app, adjacent)

    s.ws.send(yell('y1'))

    await waitFor(() => b.events.some((e) => e.type === 'chat:yellEchoed'))
    await waitFor(() => n.events.some((e) => e.type === 'chat:said'))
    expect(b.events.filter((e) => e.type === 'chat:yellEchoed')).toEqual([
      { type: 'chat:yellEchoed', text: '도와줘' },
    ])
    expect(b.events.some((e) => e.type === 'chat:said')).toBe(false)
    expect(n.events.filter((e) => e.type === 'chat:said')).toEqual([
      expect.objectContaining({ type: 'chat:said', channel: 'yell', text: '도와줘' }),
    ])
    expect(n.events.some((e) => e.type === 'chat:yellEchoed')).toBe(false)

    await shutdownApp(app, [s.ws, n.ws, b.ws])
  })

  it('침묵 상태의 외침은 rule_rejected 원문이고 B는 아무것도 받지 않는다', async () => {
    const speaker = account(SPEAKER, '외치미', ROOM_A, true)
    const adjacent = account(ADJACENT, '옆방이', ROOM_B)
    const { app } = makeMultiAccountApp([speaker, adjacent])
    await app.ready()
    const s = await enterAs(app, speaker)
    const b = await enterAs(app, adjacent)
    const before = b.events.length

    s.ws.send(yell('y2'))

    await waitFor(() => s.events.some((e) => e.type === 'error'))
    expect(s.events.filter((e) => e.type === 'error')).toEqual([
      {
        type: 'error',
        code: 'rule_rejected',
        message: ROOM_CHAT_MESSAGES.yellSilenced,
        correlationId: 'y2',
      },
    ])
    expect(ROOM_CHAT_MESSAGES.yellSilenced).toBe('당신의 목소리가 너무 약해서 외칠수 없습니다.')
    // 전달은 핸들러 응답보다 먼저 동기로 일어나므로, 응답 뒤 짧게 기다려도 B에 새 프레임이 없어야 한다.
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(b.events.slice(before)).toEqual([])

    await shutdownApp(app, [s.ws, b.ws])
  })
})
