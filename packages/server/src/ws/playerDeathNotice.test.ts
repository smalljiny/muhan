import { describe, expect, it, vi } from 'vitest'
import type { ServerEvent } from 'shared'
import type { PlayerCombatState } from '../combat/playerState.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { makeRoom, makeRoomViewSources } from '../world/roomFixtures.testutil.js'
import type { LiveCharacter } from '../world/liveCharacterRegistry.js'
import { notifyPlayerDeath, type PlayerDeathNoticeDeps } from './playerDeathNotice.js'
import { createRoomBroadcast } from './roomBroadcast.js'

/** 플레이어 사망 통지 헬퍼 — 사망 seam은 spy, 방 송신기는 실물로 송신 순서·격리·라이브 엔트리 없음을 단언한다. */

const DEATH_ROOM = 70
const REVIVE_ROOM = 1008
const NOW = 123
const ID = 'p1'
const STATE = {} as PlayerCombatState

function setup(options: { live?: boolean } = {}) {
  const deathRoom = makeRoom({ roomId: DEATH_ROOM, occupants: new Set([ID, 'o1']) })
  const reviveRoom = makeRoom({ roomId: REVIVE_ROOM, name: '부활의 방' })
  const rooms = new Map([
    [DEATH_ROOM, deathRoom],
    [REVIVE_ROOM, reviveRoom],
  ])
  const live: LiveCharacter = {
    character: makeCharacter({ _id: ID, currentRoom: REVIVE_ROOM }),
    inventory: [],
  }
  const calls: string[] = []
  const sent: Array<{ to: string; event: ServerEvent }> = []
  const sendToCharacter = vi.fn((to: string, event: ServerEvent) => {
    sent.push({ to, event })
  })
  const logger = { warn: vi.fn(), error: vi.fn() }
  const firePlayerDeath = vi.fn(() => {
    calls.push('seam')
  })
  const deps: PlayerDeathNoticeDeps = {
    liveRegistry: { get: () => (options.live === false ? undefined : live) },
    firePlayerDeath,
    resolveRoomById: (roomId) => rooms.get(roomId),
    sendToCharacter,
    sendToRoom: createRoomBroadcast({ sendToCharacter, logger }),
    revival: {
      ...makeRoomViewSources(),
      resolveCharacterName: (id) => id,
      resolveActorFlags: () => '',
      presence: { broadcastLeave: vi.fn(), broadcastJoin: vi.fn() },
    },
  }
  const logError = vi.fn()
  const run = () =>
    notifyPlayerDeath(
      deps,
      { characterId: ID, state: STATE, room: deathRoom, now: NOW },
      logError,
      'test',
    )
  return { deps, deathRoom, sent, sendToCharacter, firePlayerDeath, logError, run }
}

/** 송신 기록을 `수신자:이벤트타입(:reason)` 문자열로 줄인다. */
function summarize(sent: Array<{ to: string; event: ServerEvent }>): string[] {
  return sent.map(({ to, event }) =>
    event.type === 'inventory:snapshot'
      ? `${to}:${event.type}:${event.reason}`
      : `${to}:${event.type}`,
  )
}

describe('notifyPlayerDeath', () => {
  it('사망 seam 뒤 부활 알림 → death 스냅샷 → 사망한 방 world:room → stats 순으로 보낸다', () => {
    const h = setup()
    h.run()
    expect(h.firePlayerDeath).toHaveBeenCalledWith(STATE, h.deathRoom, NOW)
    expect(summarize(h.sent)).toEqual([
      `${ID}:world:room`,
      `${ID}:inventory:snapshot:death`,
      'o1:world:room',
      `${ID}:character:stats`,
    ])
    expect(h.logError).not.toHaveBeenCalled()
  })

  it('한 단계가 던져도 나머지는 나가고 `${label} 통지 실패(step)`을 남긴다', () => {
    const h = setup()
    let first = true
    h.sendToCharacter.mockImplementation((to, event) => {
      if (first && event.type === 'world:room') {
        first = false
        throw new Error('boom')
      }
      h.sent.push({ to, event })
    })
    h.run()
    expect(summarize(h.sent)).toEqual([
      `${ID}:inventory:snapshot:death`,
      'o1:world:room',
      `${ID}:character:stats`,
    ])
    expect(h.logError).toHaveBeenCalledWith(
      expect.objectContaining({ characterId: ID, step: 'revival' }),
      'test 통지 실패(revival)',
    )
  })

  it('사망 처리 뒤 라이브 엔트리가 없으면 송신 없이 로그만 남긴다', () => {
    const h = setup({ live: false })
    h.run()
    expect(h.firePlayerDeath).toHaveBeenCalledTimes(1)
    expect(h.sent).toHaveLength(0)
    expect(h.logError).toHaveBeenCalledWith(
      { characterId: ID },
      'test: 사망 처리 뒤 라이브 엔트리 없음',
    )
  })
})
