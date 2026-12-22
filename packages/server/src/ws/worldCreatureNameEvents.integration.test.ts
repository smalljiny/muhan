import { describe, expect, it, vi } from 'vitest'
import { chatNoticeEventSchema, loadWorldFile, type ServerEvent } from 'shared'
import type { PlayerCombatState } from '../combat/playerState.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { createLiveCharacterRegistry } from '../world/liveCharacterRegistry.js'
import { makeCreature, makeRoom, makeRoomViewSources } from '../world/roomFixtures.testutil.js'
import {
  enterAs,
  liveAccount,
  makeMultiAccountApp,
  shutdownApp,
  useLiveWorldTestEnv,
} from './multiAccountLiveWorld.testutil.js'
import { notifyPlayerDeath } from './playerDeathNotice.js'
import { createRoomBroadcast } from './roomBroadcast.js'
import { waitFor } from './wsTestClient.testutil.js'

/*
 * 월드 데이터의 생물 이름이 실린 이벤트 회귀 테스트(world-text-backspace 스펙 G3) — 이름에 제어 문자가 남아 있으면
 * 받는 쪽 이벤트 스키마가 프레임을 거부해 아무도 보지 못한다. 원본 이름에 백스페이스가 든 생물 둘의 이름을 데이터에서 읽어 본다.
 */

const ROOM = 1
const CREATURE_IDS = [707, 746]

const templates = loadWorldFile<{ id: number; name: string }[]>('creatures.json')
const CASES = CREATURE_IDS.map((id) => {
  const template = templates.find((c) => c.id === id)
  if (!template) throw new Error(`creatures.json에 생물 ${id}이 없다`)
  return { id, name: template.name }
})

type ChatActed = Extract<ServerEvent, { type: 'chat:acted' }>

function actedOf(events: readonly ServerEvent[]): ChatActed[] {
  return events.filter((e): e is ChatActed => e.type === 'chat:acted')
}

describe('월드 생물 이름이 실린 chat:acted', () => {
  useLiveWorldTestEnv()

  it.each(CASES)('생물 $id 대상 동작을 행위자와 관찰자가 받는다', async ({ id, name }) => {
    const actor = liveAccount('char-name-actor', '영희', { currentRoom: ROOM })
    const observer = liveAccount('char-name-observer', '구경꾼', { currentRoom: ROOM })
    const { app, graph } = makeMultiAccountApp([actor, observer])
    await app.ready()
    const a = await enterAs(app, actor)
    const o = await enterAs(app, observer)
    try {
      graph.get(ROOM)?.creatures.push(makeCreature(`m-name-${id}`, name))

      // 앞 두 글자는 제어 문자가 끼는 자리보다 앞이라 이름이 정리되기 전에도 대상을 찾는다.
      const target = name.slice(0, 2)
      a.ws.send(JSON.stringify({ type: 'chat:action', action: '찔러', target, id: 'n1' }))

      await waitFor(() => [a, o].every((s) => actedOf(s.events).length === 1))
      const expected = { target: { kind: 'creature', name } }
      expect(actedOf(a.events)[0]).toMatchObject({ perspective: 'actor', ...expected })
      expect(actedOf(o.events)[0]).toMatchObject({ perspective: 'observer', ...expected })
    } finally {
      await shutdownApp(app, [a.ws, o.ws])
    }
  })
})

describe('월드 생물 이름이 실린 사망 공지 chat:notice', () => {
  it.each(CASES)('처치자가 생물 $id인 공지가 이벤트 스키마를 통과한다', ({ name }) => {
    const deathRoom = makeRoom({ roomId: 70, occupants: new Set(['p1']) })
    const reviveRoom = makeRoom({ roomId: 1008 })
    const liveRegistry = createLiveCharacterRegistry()
    liveRegistry.register({
      character: makeCharacter({ _id: 'p1', name: '타이', currentRoom: reviveRoom.roomId }),
      inventory: [],
    })
    const sent: ServerEvent[] = []
    const sendToCharacter = (_to: string, event: ServerEvent): void => {
      sent.push(event)
    }

    notifyPlayerDeath(
      {
        liveRegistry,
        firePlayerDeath: vi.fn(),
        resolveRoomById: (roomId) => (roomId === reviveRoom.roomId ? reviveRoom : deathRoom),
        sendToCharacter,
        sendToRoom: createRoomBroadcast({ sendToCharacter, logger: { error: vi.fn() } }),
        revival: {
          ...makeRoomViewSources(),
          resolveCharacterName: () => '타이',
          resolveActorFlags: () => '',
          presence: { broadcastLeave: vi.fn(), broadcastJoin: vi.fn() },
        },
      },
      {
        characterId: 'p1',
        state: {} as PlayerCombatState,
        room: deathRoom,
        now: 123,
        creatureKillerName: name,
      },
      vi.fn(),
      'talk-cast',
    )

    const notices = sent.filter((e) => e.type === 'chat:notice')
    expect(notices).toHaveLength(1)
    expect(notices[0]).toMatchObject({ notice: { killer: { kind: 'creature', name } } })
    expect(() => chatNoticeEventSchema.parse(notices[0])).not.toThrow()
  })
})
