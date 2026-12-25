import { describe, expect, it, vi } from 'vitest'
import { chatNoticeEventSchema, type ServerEvent } from 'shared'
import type { PlayerCombatState } from '../combat/playerState.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { PINVIS } from '../world/hexFlags.js'
import { createLiveCharacterRegistry } from '../world/liveCharacterRegistry.js'
import { RSUVIV } from '../world/moveGates.js'
import {
  flagsHex,
  makeRoom,
  makeRoomViewSources,
  roomFlags,
} from '../world/roomFixtures.testutil.js'
import {
  notifyPlayerDeath,
  type PlayerDeathNoticeDeps,
  type PlayerDeathTarget,
} from './playerDeathNotice.js'
import { createRoomBroadcast } from './roomBroadcast.js'

/**
 * `notifyPlayerDeath` 몬스터 처치자 갈래(스펙 D12) — `creatureKillerName`이 있고 `killerId`가 없으면 전 서버 사망
 * 공지에 몬스터 이름을 가림 없이 싣는다. 송신 순서와 사망 seam 호출은 처치자 없는 경로와 같다.
 */

const DEATH_ROOM = 70
const REVIVE_ROOM = 1008
const NOW = 123
const ID = 'p1'
const MONSTER = '흑의인'
const STATE = {} as PlayerCombatState
const NAMES: Record<string, string> = { p1: '타이', k1: '철수', o1: '영희' }

type Killer = Pick<PlayerDeathTarget, 'killerId' | 'creatureKillerName'>

function setup(killer: Killer, deathFlags: number[] = roomFlags()) {
  const deathRoom = makeRoom({
    roomId: DEATH_ROOM,
    flags: deathFlags,
    occupants: new Set([ID, 'o1']),
  })
  const reviveRoom = makeRoom({ roomId: REVIVE_ROOM, name: '부활의 방' })
  const rooms = new Map([
    [DEATH_ROOM, deathRoom],
    [REVIVE_ROOM, reviveRoom],
  ])
  const liveRegistry = createLiveCharacterRegistry()
  for (const id of Object.keys(NAMES)) {
    const currentRoom = id === ID ? REVIVE_ROOM : DEATH_ROOM
    liveRegistry.register({
      character: makeCharacter({ _id: id, name: NAMES[id], currentRoom }),
      inventory: [],
    })
  }
  const log: string[] = []
  const sent: Array<{ to: string; event: ServerEvent }> = []
  const sendToCharacter = (to: string, event: ServerEvent): void => {
    log.push(`${to}:${event.type}`)
    sent.push({ to, event })
  }
  const firePlayerDeath = vi.fn(() => {
    log.push('seam')
  })
  const deps: PlayerDeathNoticeDeps = {
    liveRegistry,
    firePlayerDeath,
    resolveRoomById: (roomId) => rooms.get(roomId),
    sendToCharacter,
    sendToRoom: createRoomBroadcast({
      sendToCharacter,
      logger: { error: vi.fn() },
    }),
    revival: {
      ...makeRoomViewSources(),
      resolveCharacterName: (id) => NAMES[id],
      // k1은 투명 — 플레이어 처치자라면 다른 수신자에게 이름이 가려진다.
      resolveActorFlags: (id) => (id === 'k1' ? flagsHex(PINVIS) : ''),
      presence: { broadcastLeave: vi.fn(), broadcastJoin: vi.fn() },
    },
  }
  const logError = vi.fn()
  notifyPlayerDeath(
    deps,
    { characterId: ID, state: STATE, room: deathRoom, now: NOW, ...killer },
    logError,
    'talk-cast',
  )
  const notices = sent.filter((s) => s.event.type === 'chat:notice')
  return { deathRoom, firePlayerDeath, log, logError, notices }
}

const died = (killer: unknown) => ({
  type: 'chat:notice',
  notice: { kind: 'died', name: NAMES[ID], killer },
})

describe('notifyPlayerDeath — 몬스터 처치자(creatureKillerName)', () => {
  it('creatureKillerName만 있으면 라이브 접속자 전원이 같은 몬스터 이름을 받는다', () => {
    const h = setup({ creatureKillerName: MONSTER })
    expect(h.notices.map((s) => s.to).sort()).toEqual(Object.keys(NAMES).sort())
    for (const { event } of h.notices) {
      expect(event).toEqual(died({ kind: 'creature', name: MONSTER }))
      expect(() => chatNoticeEventSchema.parse(event)).not.toThrow()
    }
  })

  it('killerId와 함께 있으면 플레이어 처치자가 이기고 수신자별 가림을 탄다', () => {
    const h = setup({ killerId: 'k1', creatureKillerName: MONSTER })
    const eventFor = (to: string) => h.notices.find((s) => s.to === to)?.event
    expect(eventFor('k1')).toEqual(died({ kind: 'player', name: NAMES.k1 }))
    expect(eventFor('o1')).toEqual(died({ kind: 'player', name: null }))
  })

  it('대련장(RSUVIV) 사망은 공지하지 않고 나머지 송신은 나간다', () => {
    const h = setup({ creatureKillerName: MONSTER }, roomFlags(RSUVIV))
    expect(h.notices).toHaveLength(0)
    expect(h.log).toContain(`${ID}:character:stats`)
  })

  it('송신 순서(공지 → 부활 → 인벤 → 방 → stats)가 처치자 없는 사망과 같다', () => {
    const h = setup({ creatureKillerName: MONSTER })
    expect(h.log).toEqual([
      'seam',
      'p1:chat:notice',
      'k1:chat:notice',
      'o1:chat:notice',
      'p1:world:room',
      'p1:inventory:snapshot',
      'o1:world:room',
      'p1:character:stats',
    ])
    expect(h.log).toEqual(setup({}).log)
    expect(h.logError).not.toHaveBeenCalled()
  })

  it('넘긴 firePlayerDeath 클로저를 한 번만 부른다', () => {
    const h = setup({ creatureKillerName: MONSTER })
    expect(h.firePlayerDeath).toHaveBeenCalledTimes(1)
    expect(h.firePlayerDeath).toHaveBeenCalledWith(STATE, h.deathRoom, NOW)
  })
})
