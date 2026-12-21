import { describe, expect, it, vi } from 'vitest'
import { chatNoticeEventSchema, type ServerEvent } from 'shared'
import type { PlayerCombatState } from '../combat/playerState.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { PDINVI, PINVIS } from '../world/hexFlags.js'
import {
  createLiveCharacterRegistry,
  type LiveCharacterRegistry,
} from '../world/liveCharacterRegistry.js'
import { RSUVIV } from '../world/moveGates.js'
import {
  flagsHex,
  makeRoom,
  makeRoomViewSources,
  roomFlags,
} from '../world/roomFixtures.testutil.js'
import { notifyPlayerDeath, type PlayerDeathNoticeDeps } from './playerDeathNotice.js'
import { createRoomBroadcast } from './roomBroadcast.js'

/**
 * `notifyPlayerDeath` 사망 공지(스펙 §3.5, D14·D19) — 사망 seam 뒤 부활 알림 앞에 `chat:notice{died}`를 라이브
 * 접속자 전원에게 보낸다. `killerId`가 없으면 자기 사망(killer null), 있으면 플레이어 처치자이고 처치자 이름은
 * 수신자별로 투명(PINVIS) 가림을 탄다. 대련장(RSUVIV) 사망은 공지하지 않는다.
 */

const DEATH_ROOM = 70
const REVIVE_ROOM = 1008
const NOW = 123
const ID = 'p1'
const STATE = {} as PlayerCombatState
const NAMES: Record<string, string> = { p1: '타이', k1: '철수', o1: '영희', d1: '감지자' }

function setup(
  options: {
    killerId?: string
    deathFlags?: number[]
    flags?: Record<string, string>
    resolveFlags?: (id: string) => string
  } = {},
) {
  const deathRoom = makeRoom({
    roomId: DEATH_ROOM,
    flags: options.deathFlags ?? roomFlags(),
    occupants: new Set([ID, 'o1']),
  })
  const reviveRoom = makeRoom({ roomId: REVIVE_ROOM, name: '부활의 방' })
  const rooms = new Map([
    [DEATH_ROOM, deathRoom],
    [REVIVE_ROOM, reviveRoom],
  ])
  const liveRegistry: LiveCharacterRegistry = createLiveCharacterRegistry()
  liveRegistry.register({
    character: makeCharacter({ _id: ID, name: NAMES[ID], currentRoom: REVIVE_ROOM }),
    inventory: [],
  })
  for (const id of ['o1', 'd1', 'k1']) {
    liveRegistry.register({
      character: makeCharacter({ _id: id, name: NAMES[id], currentRoom: DEATH_ROOM }),
      inventory: [],
    })
  }
  const sent: Array<{ to: string; event: ServerEvent }> = []
  const sendToCharacter = vi.fn((to: string, event: ServerEvent) => {
    sent.push({ to, event })
  })
  const logger = { warn: vi.fn(), error: vi.fn() }
  const flags = options.flags ?? {}
  const resolveFlags = options.resolveFlags ?? ((id: string) => flags[id] ?? '')
  const deps: PlayerDeathNoticeDeps = {
    liveRegistry,
    firePlayerDeath: vi.fn(),
    resolveRoomById: (roomId) => rooms.get(roomId),
    sendToCharacter,
    sendToRoom: createRoomBroadcast({ sendToCharacter, logger }),
    revival: {
      ...makeRoomViewSources(),
      resolveCharacterName: (id) => NAMES[id],
      resolveActorFlags: resolveFlags,
      presence: { broadcastLeave: vi.fn(), broadcastJoin: vi.fn() },
    },
  }
  const logError = vi.fn()
  const run = () =>
    notifyPlayerDeath(
      deps,
      {
        characterId: ID,
        state: STATE,
        room: deathRoom,
        now: NOW,
        ...(options.killerId === undefined ? {} : { killerId: options.killerId }),
      },
      logError,
      'test',
    )
  return { deps, sent, sendToCharacter, logError, run }
}

const killerOf = (event: ServerEvent) =>
  event.type === 'chat:notice' && event.notice.kind === 'died' ? event.notice.killer : 'none'

describe('notifyPlayerDeath — 사망 공지(death-notice)', () => {
  it('killerId가 없으면 killer null 공지를 라이브 접속자 전원에게 보낸다', () => {
    const h = setup()
    h.run()
    const notices = h.sent.filter((s) => s.event.type === 'chat:notice')
    expect(notices.map((s) => s.to).sort()).toEqual(['d1', 'k1', 'o1', ID].sort())
    for (const { event } of notices) {
      expect(event).toEqual({
        type: 'chat:notice',
        notice: { kind: 'died', name: NAMES[ID], killer: null },
      })
      expect(() => chatNoticeEventSchema.parse(event)).not.toThrow()
    }
  })

  it('killerId가 있으면 플레이어 처치자 이름을 싣는다', () => {
    const h = setup({ killerId: 'k1' })
    h.run()
    const toO1 = h.sent.find((s) => s.to === 'o1' && s.event.type === 'chat:notice')
    expect(killerOf(toO1!.event)).toEqual({ kind: 'player', name: NAMES.k1 })
  })

  it('투명(PINVIS) 처치자는 PDINVI 없는 수신자에게 name null, PDINVI 수신자와 본인에게는 이름이다', () => {
    const h = setup({
      killerId: 'k1',
      flags: { k1: flagsHex(PINVIS), d1: flagsHex(PDINVI) },
    })
    h.run()
    const killerFor = (to: string) =>
      killerOf(h.sent.find((s) => s.to === to && s.event.type === 'chat:notice')!.event)
    expect(killerFor('o1')).toEqual({ kind: 'player', name: null })
    expect(killerFor(ID)).toEqual({ kind: 'player', name: null })
    expect(killerFor('d1')).toEqual({ kind: 'player', name: NAMES.k1 })
    expect(killerFor('k1')).toEqual({ kind: 'player', name: NAMES.k1 })
  })

  it('가림 판정이 던지면 그 수신자에게는 처치자 이름을 가린다', () => {
    const h = setup({
      killerId: 'k1',
      resolveFlags: (id) => {
        if (id === 'o1') throw new Error('flags boom')
        return ''
      },
    })
    h.run()
    const toO1 = h.sent.find((s) => s.to === 'o1' && s.event.type === 'chat:notice')
    expect(killerOf(toO1!.event)).toEqual({ kind: 'player', name: null })
    expect(h.logError).toHaveBeenCalledWith(
      expect.objectContaining({ killerId: 'k1', characterId: 'o1' }),
      '사망 공지 처치자 가림 판정 실패 — 가린다',
    )
  })

  it('대련장(RSUVIV) 사망은 공지하지 않는다', () => {
    const h = setup({ killerId: 'k1', deathFlags: roomFlags(RSUVIV) })
    h.run()
    expect(h.sent.some((s) => s.event.type === 'chat:notice')).toBe(false)
    expect(h.sent.some((s) => s.to === ID && s.event.type === 'world:room')).toBe(true)
  })

  it('순서는 사망 공지 → 부활 알림이다', () => {
    const h = setup()
    h.run()
    const types = h.sent.filter((s) => s.to === ID).map((s) => s.event.type)
    expect(types).toEqual(['chat:notice', 'world:room', 'inventory:snapshot', 'character:stats'])
  })

  it('공지 송신이 던져도 부활 알림 이후 단계는 나간다', () => {
    const h = setup()
    h.sendToCharacter.mockImplementation((to, event) => {
      if (event.type === 'chat:notice') throw new Error('notice boom')
      h.sent.push({ to, event })
    })
    h.run()
    expect(h.sent.filter((s) => s.to === ID).map((s) => s.event.type)).toEqual([
      'world:room',
      'inventory:snapshot',
      'character:stats',
    ])
  })
})
