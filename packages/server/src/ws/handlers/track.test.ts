import { describe, it, expect, vi } from 'vitest'
import { SPELL_NO, serverEventSchema, type Character, type ServerEvent } from 'shared'
import type { CombatRng } from '../../combat/dice.js'
import { DM, FIGHTER, INVINCIBLE, RANGER, THIEF } from '../../combat/constants.js'
import { composeCharacterFlags } from '../../character/flags.js'
import { makeCharacter } from '../../world/characterFixtures.testutil.js'
import { createLiveCharacterRegistry } from '../../world/liveCharacterRegistry.js'
import { makeRoom } from '../../world/roomFixtures.testutil.js'
import { SEARCH_TRACK_TEXT } from '../../world/searchTrack.js'
import { createHideCooldowns } from '../hideCooldowns.js'
import { makeErrorEvent } from '../serverEvent.js'
import { createRoomBroadcast, type SendToRoom } from '../roomBroadcast.js'
import { createStealthRelease, type ReleaseStealth } from '../stealthRelease.js'
import type { SearchTrackHandlerDeps } from '../searchTrackDeps.js'
import { createTrackHandler } from './track.js'

/**
 * world:track — 오라클 track(command4.c:881-930) 순서: 직업(:890-893) → 은신 해제(:895) → 대기(:897-903) →
 * 대기 기록(:905-906) → 실명(:908-911) → 굴림(:912-917) → 흔적(:919-922) → 성공 출력·관찰자(:924-926).
 * 식 자체는 `world/searchTrack.test.ts`가 고정하고, 여기서는 단계 순서·부수효과·통지를 고정한다.
 *
 * 하네스는 `search.test.ts`와 같다(실 라이브 레지스트리·은신 해제·방 송신기·대기 저장소, mock은 시계·굴림·송신).
 * 기본 행위자는 포졸 레벨 7·민첩 18(bonus 2) — chance = 25 + (2 + trunc((7+3)/4))×5 = 45, 대기 5 − 2 = 3초.
 */

const NOW = 1000
const ACTOR = 'char-1'
const OBSERVER = 'char-2'
const SEER = 'char-3'
const ACTOR_NAME = '포도대장'
const ACTOR_CONTEXT = { accountId: 'a', characterId: ACTOR }
const UNTIL = NOW + 100
const RANGER_CHANCE = 45
const TRAIL = '서'

const hidden = { hidden: { until: UNTIL } }
const invisible = { buffs: { [String(SPELL_NO.SINVIS)]: { until: UNTIL } } }
const detects = { buffs: { [String(SPELL_NO.SDINVI)]: { until: UNTIL } } }
const blind = { statusEffects: { blind: { until: UNTIL } } }
/** 민첩 점수 → bonus: 24 → 4, 29 → 5, 44 → 7. */
const dex = (score: number): Partial<Character> => ({ stats: [16, score, 12, 10, 14] })

interface TrackOptions {
  readonly character?: Partial<Character>
  readonly others?: readonly Character[]
  /** 방 흔적. `null`이면 필드를 두지 않는다(리터럴 픽스처 호환 — `room.track ?? ''`). */
  readonly track?: string | null
  readonly roll?: number
  readonly registered?: boolean
  readonly roomless?: boolean
  readonly resolveCharacterName?: (id: string) => string | undefined
  readonly sendToRoom?: (real: SendToRoom) => SendToRoom
}

function setupTrack(options: TrackOptions = {}) {
  const liveRegistry = createLiveCharacterRegistry()
  const character = makeCharacter({
    _id: ACTOR,
    name: ACTOR_NAME,
    class: RANGER,
    level: 7,
    ...options.character,
  })
  if (options.registered !== false) liveRegistry.register({ character, inventory: [] })
  const others = options.others ?? [makeCharacter({ _id: OBSERVER, name: '구경꾼' })]
  for (const other of others) liveRegistry.register({ character: other, inventory: [] })
  const trail = options.track === undefined ? TRAIL : options.track
  const room = makeRoom({
    occupants: new Set([ACTOR, ...others.map((o) => o._id)]),
    ...(trail === null ? {} : { track: trail }),
  })
  const sendToCharacter = vi.fn<(id: string, event: ServerEvent) => void>()
  const logger = { error: vi.fn() }
  const realSendToRoom = createRoomBroadcast({ sendToCharacter, logger })
  const resolveRoom = (): typeof room | undefined => (options.roomless === true ? undefined : room)
  const releaseStealth = vi.fn<ReleaseStealth>(
    createStealthRelease({
      liveRegistry,
      markCharacterDirty: vi.fn(),
      resolveRoom,
      presence: { broadcastVisibility: vi.fn() },
    }),
  )
  const rng = vi.fn<CombatRng>(() => options.roll ?? 1)
  const clock = { at: NOW }
  const now = vi.fn(() => clock.at)
  const deps: SearchTrackHandlerDeps = {
    liveRegistry,
    resolveRoom,
    now,
    rng,
    releaseStealth,
    sendToRoom: options.sendToRoom?.(realSendToRoom) ?? realSendToRoom,
    resolveCharacterName:
      options.resolveCharacterName ?? ((id) => liveRegistry.get(id)?.character.name),
    resolveActorFlags: (id) => {
      const live = liveRegistry.get(id)
      return live === undefined ? '' : composeCharacterFlags(live.character, NOW)
    },
    logger,
    searchCooldowns: createHideCooldowns(),
    trackCooldowns: createHideCooldowns(),
  }
  const handler = createTrackHandler(deps)
  const run = (): ServerEvent[] => {
    const result = handler({ type: 'world:track', id: 't1' }, ACTOR_CONTEXT)
    if (result === undefined) throw new Error('world:track 핸들러가 undefined를 돌려줬다')
    const events = Array.isArray(result) ? [...(result as ServerEvent[])] : [result as ServerEvent]
    for (const event of events) expect(serverEventSchema.safeParse(event).success).toBe(true)
    return events
  }
  const receivedBy = (id: string): ServerEvent[] =>
    sendToCharacter.mock.calls.filter(([to]) => to === id).map(([, event]) => event)
  const actorNow = () => liveRegistry.get(ACTOR)?.character
  const remaining = () => deps.trackCooldowns.remaining(ACTOR, clock.at)
  return {
    deps,
    handler,
    room,
    run,
    rng,
    now,
    clock,
    releaseStealth,
    sent: sendToCharacter,
    logger,
    receivedBy,
    actorNow,
    remaining,
  }
}

const rejected = (message: string): ServerEvent => makeErrorEvent('rule_rejected', message, 't1')
const tracked = (outcome: 'failed' | 'none' | 'found', direction: string | null = null) => [
  { type: 'world:tracked', outcome, direction } as ServerEvent,
]
const observed: ServerEvent = {
  type: 'world:trackObserved',
  actor: { characterId: ACTOR, name: ACTOR_NAME },
}

describe('track — 다른 명령', () => {
  it('world:track이 아니면 undefined를 돌려준다', () => {
    const h = setupTrack()

    expect(h.handler({ type: 'world:search', id: 's1' }, ACTOR_CONTEXT)).toBeUndefined()
    expect(h.rng).not.toHaveBeenCalled()
  })
})

describe('track — 직업(command4.c:890-893)', () => {
  it.each([
    ['FIGHTER', FIGHTER],
    ['도둑', THIEF],
  ])('%s는 거부되고 은신·대기·굴림이 그대로다', (_label, cls) => {
    const h = setupTrack({ character: { class: cls, ...hidden } })

    expect(h.run()).toEqual([rejected(SEARCH_TRACK_TEXT.notRanger)])
    expect(h.releaseStealth).not.toHaveBeenCalled()
    expect(h.actorNow()?.hidden).toEqual({ until: UNTIL })
    expect(h.remaining()).toBe(0)
    expect(h.rng).toHaveBeenCalledTimes(0)
    expect(h.sent).not.toHaveBeenCalled()
  })

  it.each([
    ['포졸', RANGER],
    ['INVINCIBLE', INVINCIBLE],
    ['DM', DM],
  ])('%s는 추적할 수 있다', (_label, cls) => {
    const h = setupTrack({ character: { class: cls } })

    expect(h.run()).toEqual(tracked('found', TRAIL))
  })
})

describe('track — 은신 해제·대기(command4.c:895-903)', () => {
  it('대기 거부여도 은신이 풀린다 — 굴림 0회, 대기를 다시 쓰지 않는다', () => {
    const h = setupTrack({ character: hidden })
    h.deps.trackCooldowns.consume(ACTOR, NOW - 1, 3)

    const events = h.run()

    expect(events).toEqual([rejected('2초동안 기다리세요.')])
    expect(h.releaseStealth).toHaveBeenCalledWith(ACTOR)
    expect(h.actorNow()?.hidden).toBeNull()
    expect(h.rng).toHaveBeenCalledTimes(0)
    expect(h.remaining()).toBe(2)
    expect(h.sent).not.toHaveBeenCalled()
  })

  it('남은 1초는 "1초만" 문구다', () => {
    const h = setupTrack()
    h.deps.trackCooldowns.consume(ACTOR, NOW - 2, 3)

    expect(h.run()).toEqual([rejected('1초만 기다리세요.')])
  })

  it('은신 해제 → 대기 기록 → 굴림 순이고 시계는 1회 읽는다', () => {
    const h = setupTrack({ character: hidden })
    const remainingAtRoll: number[] = []
    h.rng.mockImplementation(() => {
      remainingAtRoll.push(h.remaining())
      return 1
    })

    h.run()

    expect(h.releaseStealth).toHaveBeenCalledTimes(1)
    expect(h.actorNow()?.hidden).toBeNull()
    expect(remainingAtRoll).toEqual([3])
    expect(h.rng).toHaveBeenCalledWith(1, 100)
    expect(h.now).toHaveBeenCalledTimes(1)
  })
})

describe('track — 대기 기록(command4.c:905-906) 5 − bonus[민첩]', () => {
  it('민첩 bonus 4 → 1초, 다음 틱에 통과한다', () => {
    const h = setupTrack({ character: dex(24) })

    h.run()

    expect(h.remaining()).toBe(1)
    expect(h.run()).toEqual([rejected('1초만 기다리세요.')])
    h.clock.at = NOW + 1
    expect(h.run()).toEqual(tracked('found', TRAIL))
  })

  it.each([
    ['5 → 0', 29, NOW],
    ['7 → −2(다음 틱 통과)', 44, NOW - 2],
  ])('민첩 bonus %s', (_label, score, nextAt) => {
    const h = setupTrack({ character: dex(score) })

    h.run()

    expect(h.remaining()).toBe(0)
    // 기록 값 자체(now + interval)를 확인한다 — 음수 간격은 now보다 앞선 틱이다.
    expect(h.deps.trackCooldowns.remaining(ACTOR, nextAt - 1)).toBe(1)
    h.clock.at = NOW + 1
    expect(h.run()).toEqual(tracked('found', TRAIL))
  })
})

describe('track — 실명(command4.c:908-911)', () => {
  it('실명 거부에도 대기 기록이 남고 은신은 풀린 채다 — 굴림 0회', () => {
    const h = setupTrack({ character: { ...blind, ...hidden } })

    expect(h.run()).toEqual([rejected(SEARCH_TRACK_TEXT.blindTrack)])
    expect(h.remaining()).toBe(3)
    expect(h.actorNow()?.hidden).toBeNull()
    expect(h.rng).toHaveBeenCalledTimes(0)
    expect(h.sent).not.toHaveBeenCalled()
  })

  it('은신 해제가 엔트리를 돌려주지 않으면 처음 조회한 엔트리로 실명을 판정한다', () => {
    const h = setupTrack({ character: blind })
    h.releaseStealth.mockReturnValue(undefined)

    expect(h.run()).toEqual([rejected(SEARCH_TRACK_TEXT.blindTrack)])
    expect(h.releaseStealth).toHaveBeenCalledWith(ACTOR)
    expect(h.remaining()).toBe(3)
    expect(h.rng).toHaveBeenCalledTimes(0)
  })
})

describe('track — 굴림·흔적(command4.c:912-925)', () => {
  it.each([
    ['roll == chance면 성공', RANGER_CHANCE, tracked('found', TRAIL)],
    ['roll > chance면 실패', RANGER_CHANCE + 1, tracked('failed')],
  ])('%s', (_label, roll, expected) => {
    const h = setupTrack({ roll })

    expect(h.run()).toEqual(expected)
    expect(h.rng).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['빈 문자열', ''],
    ['필드 없음', null],
  ])('흔적이 %s이면 none이다', (_label, track) => {
    const h = setupTrack({ track })

    expect(h.run()).toEqual(tracked('none'))
    expect(h.rng).toHaveBeenCalledTimes(1)
  })

  it('굴림 실패면 흔적이 있어도 failed다', () => {
    const h = setupTrack({ roll: 100 })

    expect(h.run()).toEqual(tracked('failed'))
  })

  it('추적은 방 흔적을 바꾸지 않는다', () => {
    const h = setupTrack()

    h.run()

    expect(h.room.track).toBe(TRAIL)
  })
})

describe('track — 관찰자 통지(command4.c:926)', () => {
  it('성공 때만 본인을 뺀 방 전원에게 알린다', () => {
    const h = setupTrack()

    h.run()

    expect(h.receivedBy(OBSERVER)).toEqual([observed])
    expect(h.receivedBy(ACTOR)).toEqual([])
  })

  it.each([
    ['굴림 실패', { roll: 100 }],
    ['흔적 없음', { track: '' }],
  ])('%s에는 관찰자 통지가 없다', (_label, options) => {
    const h = setupTrack(options)

    h.run()

    expect(h.sent).not.toHaveBeenCalled()
  })

  it('투명 행위자면 PDINVI 없는 관찰자에게 보내지 않는다', () => {
    const h = setupTrack({
      character: invisible,
      others: [
        makeCharacter({ _id: OBSERVER, name: '구경꾼' }),
        makeCharacter({ _id: SEER, name: '감지자', ...detects }),
      ],
    })

    h.run()

    expect(h.receivedBy(OBSERVER)).toEqual([])
    expect(h.receivedBy(SEER)).toEqual([observed])
  })

  it('행위자 이름이 해석되지 않으면 관찰자 통지를 보내지 않는다', () => {
    const h = setupTrack({ resolveCharacterName: () => undefined })

    expect(h.run()).toEqual(tracked('found', TRAIL))
    expect(h.sent).not.toHaveBeenCalled()
  })

  it('관찰자 송신 예외는 격리하고 본인 결과를 돌려준다', () => {
    const h = setupTrack({
      sendToRoom: () => () => {
        throw new Error('송신 실패')
      },
    })

    expect(h.run()).toEqual(tracked('found', TRAIL))
    expect(h.logger.error).toHaveBeenCalledTimes(1)
  })
})

describe('track — 해석 실패', () => {
  it.each([
    ['라이브 미등록', { registered: false }],
    ['방 미해석', { roomless: true }],
  ])('%s이면 internal 오류이고 부수효과가 없다', (_label, options) => {
    const h = setupTrack({ ...options, character: hidden })

    expect(h.run()).toMatchObject([{ type: 'error', code: 'internal', correlationId: 't1' }])
    expect(h.releaseStealth).not.toHaveBeenCalled()
    expect(h.rng).not.toHaveBeenCalled()
    expect(h.remaining()).toBe(0)
    expect(h.sent).not.toHaveBeenCalled()
  })
})
