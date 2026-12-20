import { describe, expect, it } from 'vitest'
import type { ServerEvent } from 'shared'
import { makeCreature } from '../world/roomFixtures.testutil.js'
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
 * 감정표현 시점 라이브 월드 통합 테스트(스펙 §3.3, D6·D20) — 실제 방 그래프를 `buildApp({ liveWorldDeps })`(plugin
 * 조립: 시전 deps → `chat:action` 등록)에 싣고 계정 넷의 소켓으로 관통한다. 행위자·대상·관찰자는 방 A, 다른 방
 * 접속자는 방 B다. 몬스터 대상은 시드 월드에 몬스터 템플릿이 없으므로 방 A 노드에 몬스터 하나를 직접 둔다.
 */

/** 방 A — data/world 1번 방. */
const ROOM_A = 1
/** 방 B — 방 A의 출구 대상 방. */
const ROOM_B = 1001

const ACTOR = 'char-act-actor'
const TARGET = 'char-act-target'
const OBSERVER = 'char-act-observer'
const FAR = 'char-act-far'

function account(characterId: string, name: string, room: number): LiveAccount {
  return liveAccount(characterId, name, { currentRoom: room })
}

const action = (fields: Record<string, unknown>) =>
  JSON.stringify({ type: 'chat:action', ...fields })

type ChatActed = Extract<ServerEvent, { type: 'chat:acted' }>

function actedOf(events: readonly ServerEvent[]): ChatActed[] {
  return events.filter((e): e is ChatActed => e.type === 'chat:acted')
}

async function enterFour() {
  const actor = account(ACTOR, '영희', ROOM_A)
  const target = account(TARGET, '철수', ROOM_A)
  const observer = account(OBSERVER, '구경꾼', ROOM_A)
  const far = account(FAR, '먼사람', ROOM_B)
  const { app, graph } = makeMultiAccountApp([actor, target, observer, far])
  await app.ready()
  const a = await enterAs(app, actor)
  const t = await enterAs(app, target)
  const o = await enterAs(app, observer)
  const f = await enterAs(app, far)
  return { app, graph, a, t, o, f, sockets: [a.ws, t.ws, o.ws, f.ws] }
}

describe('감정표현 chat:action — 실제 방 그래프 (D6·D20)', () => {
  useLiveWorldTestEnv()

  it('플레이어 대상 갈래는 행위자·대상·관찰자 세 시점으로 가고 다른 방 접속자는 받지 않는다', async () => {
    const { app, a, t, o, f, sockets } = await enterFour()

    a.ws.send(action({ action: '웃어', target: '철수', text: '철수 크게', id: 'a1' }))

    await waitFor(() => [a, t, o].every((s) => actedOf(s.events).length === 1))
    const [mine] = actedOf(a.events)
    const [theirs] = actedOf(t.events)
    const [seen] = actedOf(o.events)
    expect(mine).toMatchObject({ perspective: 'actor', actorName: '영희', modifier: '크게' })
    expect(theirs).toMatchObject({ perspective: 'target' })
    expect(seen).toMatchObject({ perspective: 'observer' })
    for (const event of [mine, theirs, seen]) {
      expect(event).toMatchObject({ action: '웃어', target: { kind: 'player', name: '철수' } })
    }
    // 송신은 핸들러 안에서 동기로 끝나므로 짧게 기다려도 다른 방에 새 프레임이 없어야 한다.
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(actedOf(f.events)).toEqual([])
    expect(a.events.some((e) => e.type === 'error')).toBe(false)

    await shutdownApp(app, sockets)
  })

  it('무대상 갈래는 행위자·관찰자 두 시점이고 target이 없다', async () => {
    const { app, a, t, o, sockets } = await enterFour()

    a.ws.send(action({ action: '웃어', id: 'a2' }))

    await waitFor(() => [a, t, o].every((s) => actedOf(s.events).length === 1))
    const perspectives = [a, t, o].map((s) => actedOf(s.events)[0]?.perspective)
    expect(perspectives).toEqual(['actor', 'observer', 'observer'])
    for (const s of [a, t, o]) expect(actedOf(s.events)[0]).not.toHaveProperty('target')

    await shutdownApp(app, sockets)
  })

  it('몬스터 대상은 행위자·관찰자 모두 target.kind creature이고 플레이어 철수도 관찰자다', async () => {
    const { app, graph, a, t, o, sockets } = await enterFour()
    graph.get(ROOM_A)?.creatures.push(makeCreature('m-act-1', '고블린'))

    a.ws.send(action({ action: '찔러', target: '고블린', id: 'a3' }))

    await waitFor(() => [a, t, o].every((s) => actedOf(s.events).length === 1))
    expect(actedOf(a.events)[0]).toMatchObject({
      perspective: 'actor',
      target: { kind: 'creature', name: '고블린' },
    })
    for (const s of [t, o]) {
      expect(actedOf(s.events)[0]).toMatchObject({
        perspective: 'observer',
        target: { kind: 'creature', name: '고블린' },
      })
    }

    await shutdownApp(app, sockets)
  })
})
