import { afterEach, describe, expect, it, vi } from 'vitest'
import type { RoomNode, ServerEvent } from 'shared'
import { F_SET, orFlags, PDINVI, PHIDDN, PINVIS } from '../world/hexFlags.js'
import { makeExitTo, makeRoom } from '../world/roomFixtures.testutil.js'
import type {
  PresenceAudience,
  PresenceJoinContext,
  PresenceLeaveContext,
  PresenceVisibilityChange,
} from '../world/presence.js'
import { createPresenceBroadcaster } from './presenceBroadcaster.js'
import { createRoomBroadcast } from './roomBroadcast.js'

/**
 * presence 방송기의 수신자별 투명 판정(PD7, 스펙 §3.9, D13) — 주체 flags는 방송마다 1회, 수신자 flags는
 * 수신자마다 `resolveActorFlags`로 읽어 `isPresenceListed`가 false인 수신자를 건너뛴다.
 */

const SUBJECT = 'char-subject'
const PLAIN = 'char-plain'
const SEER = 'char-seer'
const NAMES: Record<string, string> = { [SUBJECT]: '가나', [PLAIN]: '다라', [SEER]: '마바' }

const EAST = makeExitTo('동', 2)
const MOVED_OUT: PresenceLeaveContext = { change: 'moved-out', mode: 'directional', exit: EAST }
const MOVED_IN: PresenceJoinContext = { change: 'moved-in', mode: 'directional', exit: EAST }
const ENTERED: PresenceJoinContext = { change: 'entered' }
const EXITED: PresenceLeaveContext = { change: 'exited' }

const INVISIBLE = F_SET('', PINVIS)
const HIDDEN = F_SET('', PHIDDN)
const DETECTS = F_SET('', PDINVI)

function room(): RoomNode {
  return makeRoom({ roomId: 5, occupants: new Set([SUBJECT, PLAIN, SEER]) })
}

const actor = { characterId: SUBJECT, currentRoomId: 5 }

function makeHarness(flags: Record<string, string>, resolveFlags?: (id: string) => string) {
  const sent: Array<{ to: string; event: ServerEvent }> = []
  const logger = { warn: vi.fn(), error: vi.fn() }
  const sendToCharacter = vi.fn((to: string, event: ServerEvent) => {
    sent.push({ to, event })
  })
  const resolveActorFlags = vi.fn(resolveFlags ?? ((id: string): string => flags[id] ?? ''))
  const broadcaster = createPresenceBroadcaster({
    resolveCharacterName: (id) => NAMES[id],
    resolveActorFlags,
    sendToRoom: createRoomBroadcast({ sendToCharacter, logger }),
    logger,
  })
  return { sent, logger, resolveActorFlags, broadcaster, recipients: () => sent.map((s) => s.to) }
}

describe('presence 방송기 — 수신자별 투명 판정', () => {
  afterEach(() => {
    vi.clearAllMocks()
  })

  it('투명 이동자의 moved-in은 PDINVI 없는 수신자에게 보내지 않고 PDINVI 수신자에게 1건 보낸다', () => {
    const h = makeHarness({ [SUBJECT]: INVISIBLE, [SEER]: DETECTS })
    h.broadcaster.broadcastJoin(room(), actor, MOVED_IN)
    expect(h.recipients()).toEqual([SEER])
    expect(h.logger.error).not.toHaveBeenCalled()
  })

  it('투명 이동자의 moved-out은 PDINVI 없는 수신자에게 보내지 않고 PDINVI 수신자에게 1건 보낸다', () => {
    const h = makeHarness({ [SUBJECT]: INVISIBLE, [SEER]: DETECTS })
    h.broadcaster.broadcastLeave(room(), actor, MOVED_OUT)
    expect(h.recipients()).toEqual([SEER])
  })

  it.each([
    ['entered', ENTERED],
    ['exited', EXITED],
  ] as const)('투명 주체의 %s도 PDINVI 수신자에게만 보낸다', (_label, ctx) => {
    const h = makeHarness({ [SUBJECT]: INVISIBLE, [SEER]: DETECTS })
    if (ctx.change === 'entered') h.broadcaster.broadcastJoin(room(), actor, ctx)
    else h.broadcaster.broadcastLeave(room(), actor, ctx)
    expect(h.recipients()).toEqual([SEER])
  })

  it('숨은 이동자의 moved-out은 PDINVI 유무와 무관하게 모두 받는다(D13)', () => {
    const h = makeHarness({ [SUBJECT]: HIDDEN, [SEER]: DETECTS })
    h.broadcaster.broadcastLeave(room(), actor, MOVED_OUT)
    expect(h.recipients()).toEqual([PLAIN, SEER])
  })

  it('숨은 이동자의 moved-in은 PDINVI 수신자도 받지 않는다', () => {
    const h = makeHarness({ [SUBJECT]: HIDDEN, [SEER]: DETECTS })
    h.broadcaster.broadcastJoin(room(), actor, MOVED_IN)
    expect(h.recipients()).toEqual([])
  })

  it('revealed(audience 생략 = all)에서 주체 PINVIS가 남으면 PDINVI 없는 수신자에게 보내지 않는다', () => {
    const h = makeHarness({ [SUBJECT]: INVISIBLE, [SEER]: DETECTS })
    h.broadcaster.broadcastVisibility(room(), actor, 'revealed')
    expect(h.recipients()).toEqual([SEER])
  })

  it('concealed(audience all)는 PDINVI 유무와 무관하게 모두 받는다', () => {
    const h = makeHarness({ [SUBJECT]: HIDDEN, [SEER]: DETECTS })
    h.broadcaster.broadcastVisibility(room(), actor, 'concealed', 'all')
    expect(h.recipients()).toEqual([PLAIN, SEER])
  })

  it('투명 주체의 concealed(audience all)는 PDINVI 없는 수신자에게 보내지 않는다(이름 노출 차단)', () => {
    const h = makeHarness({ [SUBJECT]: orFlags(HIDDEN, INVISIBLE), [SEER]: DETECTS })
    h.broadcaster.broadcastVisibility(room(), actor, 'concealed', 'all')
    expect(h.recipients()).toEqual([SEER])
  })

  it.each<readonly [PresenceVisibilityChange, PresenceAudience]>([
    ['concealed', 'invisibleTo'],
    ['revealed', 'invisibleTo'],
  ])('%s(audience %s)는 PDINVI 수신자에게 보내지 않는다', (change, audience) => {
    // 은둔법 적용(concealed)은 주체가 이미 PINVIS, 투명 해제(revealed)는 PINVIS가 빠진 뒤다.
    const subjectFlags = change === 'concealed' ? INVISIBLE : ''
    const h = makeHarness({ [SUBJECT]: subjectFlags, [SEER]: DETECTS })
    h.broadcaster.broadcastVisibility(room(), actor, change, audience)
    expect(h.recipients()).toEqual([PLAIN])
    expect(h.sent[0]?.event).toEqual({
      type: 'world:presence',
      roomId: 5,
      subject: { kind: 'player', characterId: SUBJECT, name: '가나' },
      change: { change, announce: false },
    })
  })

  it('주체 flags는 방송마다 1회, 수신자 flags는 수신자마다 1회 읽는다', () => {
    const h = makeHarness({ [SUBJECT]: INVISIBLE, [SEER]: DETECTS })
    h.broadcaster.broadcastJoin(room(), actor, MOVED_IN)
    const calls = h.resolveActorFlags.mock.calls.map(([id]) => id)
    expect(calls.filter((id) => id === SUBJECT)).toHaveLength(1)
    expect(calls.filter((id) => id === PLAIN)).toHaveLength(1)
    expect(calls.filter((id) => id === SEER)).toHaveLength(1)
  })

  it('수신자 flags 조회가 던지면 그 수신자만 건너뛰고 나머지에게 보내며 로깅한다', () => {
    const boom = new Error('flags down')
    const flags: Record<string, string> = { [SUBJECT]: '', [SEER]: DETECTS }
    const h = makeHarness(flags, (id) => {
      if (id === PLAIN) throw boom
      return flags[id] ?? ''
    })
    expect(() => h.broadcaster.broadcastJoin(room(), actor, MOVED_IN)).not.toThrow()
    expect(h.recipients()).toEqual([SEER])
    expect(h.logger.error).toHaveBeenCalledTimes(1)
    expect(h.logger.error).toHaveBeenCalledWith(
      expect.objectContaining({ err: boom, characterId: PLAIN }),
      expect.any(String),
    )
  })
})
