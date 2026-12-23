import { describe, it, expect, vi } from 'vitest'
import {
  SPELL_NO,
  serverEventSchema,
  type Character,
  type CreatureInstance,
  type ExitEdge,
  type ItemInstance,
  type ServerEvent,
} from 'shared'
import type { CombatRng } from '../../combat/dice.js'
import { DM, FIGHTER, RANGER } from '../../combat/constants.js'
import { composeCharacterFlags } from '../../character/flags.js'
import { makeCharacter } from '../../world/characterFixtures.testutil.js'
import { XINVIS, XNOSEE, XSECRT } from '../../world/door.js'
import { MHIDDN, OHIDDN } from '../../world/hexFlags.js'
import { createLiveCharacterRegistry } from '../../world/liveCharacterRegistry.js'
import {
  exitFlags,
  flagsHex,
  makeCreature,
  makeExit,
  makeItem,
  makeRoom,
} from '../../world/roomFixtures.testutil.js'
import { createHideCooldowns } from '../hideCooldowns.js'
import { makeErrorEvent } from '../serverEvent.js'
import { createRoomBroadcast, type SendToRoom } from '../roomBroadcast.js'
import { createStealthRelease, type ReleaseStealth } from '../stealthRelease.js'
import type { SearchTrackHandlerDeps } from '../searchTrackDeps.js'
import { createSearchHandler } from './search.js'

/**
 * world:search — 오라클 search(command5.c:549-641) 순서: 확률(:563-573) → 대기(:575-581) → 은신 해제(:583) →
 * 대기 기록(:585-589) → 후보 굴림(:591-631) → 관찰자(:633-637) → 본인 결과. 식·후보 규칙 자체는
 * `world/searchTrack*.test.ts`가 고정하고, 여기서는 단계 순서·부수효과·통지를 고정한다.
 *
 * 하네스는 실 라이브 레지스트리·은신 해제 헬퍼·방 송신기·대기 저장소다. mock은 시계·굴림·전송 seam뿐이다.
 * 기본 행위자는 FIGHTER 레벨 7·신앙심 14(bonus 1) — chance = 15 + 5×1 + trunc((7+3)/4)×2 = 24.
 */

const NOW = 1000
const ACTOR = 'char-1'
const OBSERVER = 'char-2'
const SEER = 'char-3'
const HIDER = 'char-4'
const ACTOR_NAME = '무한도사'
const ACTOR_CONTEXT = { accountId: 'a', characterId: ACTOR }
const UNTIL = NOW + 100
const FIGHTER_CHANCE = 24

const hidden = { hidden: { until: UNTIL } }
const invisible = { buffs: { [String(SPELL_NO.SINVIS)]: { until: UNTIL } } }
const detects = { buffs: { [String(SPELL_NO.SDINVI)]: { until: UNTIL } } }

interface SearchOptions {
  readonly character?: Partial<Character>
  readonly others?: readonly Character[]
  readonly exits?: readonly ExitEdge[]
  readonly items?: readonly ItemInstance[]
  readonly creatures?: readonly CreatureInstance[]
  /** 굴림 값 — 모든 굴림이 이 값이다. 미지정이면 1. */
  readonly roll?: number
  readonly registered?: boolean
  readonly roomless?: boolean
  readonly resolveCharacterName?: (id: string) => string | undefined
  readonly sendToRoom?: (real: SendToRoom) => SendToRoom
}

function setupSearch(options: SearchOptions = {}) {
  const liveRegistry = createLiveCharacterRegistry()
  const character = makeCharacter({
    _id: ACTOR,
    name: ACTOR_NAME,
    class: FIGHTER,
    level: 7,
    ...options.character,
  })
  if (options.registered !== false) liveRegistry.register({ character, inventory: [] })
  const others = options.others ?? [makeCharacter({ _id: OBSERVER, name: '구경꾼' })]
  for (const other of others) liveRegistry.register({ character: other, inventory: [] })
  const room = makeRoom({
    occupants: new Set([ACTOR, ...others.map((o) => o._id)]),
    exits: [...(options.exits ?? [])],
    items: [...(options.items ?? [])],
    creatures: [...(options.creatures ?? [])],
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
  const now = vi.fn(() => NOW)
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
  const handler = createSearchHandler(deps)
  const run = (): ServerEvent[] => {
    const result = handler({ type: 'world:search', id: 's1' }, ACTOR_CONTEXT)
    if (result === undefined) throw new Error('world:search 핸들러가 undefined를 돌려줬다')
    const events = Array.isArray(result) ? [...(result as ServerEvent[])] : [result as ServerEvent]
    for (const event of events) expect(serverEventSchema.safeParse(event).success).toBe(true)
    return events
  }
  const receivedBy = (id: string): ServerEvent[] =>
    sendToCharacter.mock.calls.filter(([to]) => to === id).map(([, event]) => event)
  const actorNow = () => liveRegistry.get(ACTOR)?.character
  const sent = sendToCharacter
  return { deps, room, run, rng, now, releaseStealth, sent, logger, receivedBy, actorNow }
}

const rejected = (message: string): ServerEvent => makeErrorEvent('rule_rejected', message, 's1')

const searched = (finds: { kind: string; name: string }[]): ServerEvent[] => [
  { type: 'world:searched', finds } as ServerEvent,
]

const observedEvent = (found: boolean, actorMale = false): ServerEvent => ({
  type: 'world:searchObserved',
  actor: { characterId: ACTOR, name: ACTOR_NAME },
  found,
  actorMale,
})

/** 숨은 출구 하나 — 후보 1개짜리 방. */
const secretDoor = (): ExitEdge => makeExit('비밀문', exitFlags(XSECRT))
const DOOR_FIND = { kind: 'exit', name: '비밀문' }
const blind = { statusEffects: { blind: { until: UNTIL } } }

describe('search — 대기(command5.c:575-581)', () => {
  it('대기 중이면 은신을 유지하고 굴리지 않으며 대기를 다시 쓰지 않는다', () => {
    const h = setupSearch({ character: hidden, exits: [secretDoor()] })
    h.deps.searchCooldowns.consume(ACTOR, NOW - 4, 7)

    const events = h.run()

    expect(events).toEqual([rejected('3초동안 기다리세요.')])
    expect(h.releaseStealth).not.toHaveBeenCalled()
    expect(h.actorNow()?.hidden).toEqual({ until: UNTIL })
    expect(h.rng).toHaveBeenCalledTimes(0)
    expect(h.deps.searchCooldowns.remaining(ACTOR, NOW)).toBe(3)
    expect(h.sent).not.toHaveBeenCalled()
  })

  it.each([
    ['남은 1초는 "1초만" 문구다', 6, [rejected('1초만 기다리세요.')]],
    ['now === nextAt이면 검색한다', 7, searched([])],
  ])('%s(기록 %i초 뒤)', (_label, elapsed, expected) => {
    const h = setupSearch()
    h.deps.searchCooldowns.consume(ACTOR, NOW - elapsed, 7)

    expect(h.run()).toEqual(expected)
  })
})

describe('search — 은신 해제·대기 기록(command5.c:583-589)', () => {
  it('대기 통과면 은신을 풀고 대기를 기록한 뒤 굴린다', () => {
    const h = setupSearch({ character: hidden, exits: [secretDoor()] })
    const remainingAtRoll: number[] = []
    h.rng.mockImplementation(() => {
      remainingAtRoll.push(h.deps.searchCooldowns.remaining(ACTOR, NOW))
      return 1
    })

    h.run()

    expect(h.releaseStealth).toHaveBeenCalledTimes(1)
    expect(h.releaseStealth).toHaveBeenCalledWith(ACTOR)
    expect(h.actorNow()?.hidden).toBeNull()
    expect(remainingAtRoll).toEqual([7])
    const released = h.releaseStealth.mock.invocationCallOrder[0]!
    const rolled = h.rng.mock.invocationCallOrder[0]!
    expect(released < rolled).toBe(true)
    expect(h.now).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['포졸', 3, RANGER],
    ['FIGHTER', 7, FIGHTER],
    ['DM', 7, DM],
  ])('%s의 검색 대기는 %i초다', (_label, interval, cls) => {
    const h = setupSearch({ character: { class: cls } })

    h.run()

    expect(h.deps.searchCooldowns.remaining(ACTOR, NOW)).toBe(interval)
  })
})

describe('search — 확률(command5.c:563-573)', () => {
  it.each([
    ['신앙심 bonus 1 → 24', {}, FIGHTER_CHANCE, [DOOR_FIND]],
    ['신앙심 bonus 1 → 24', {}, FIGHTER_CHANCE + 1, []],
    ['포졸 100', { class: RANGER }, 100, [DOOR_FIND]],
    ['실명 상한 20', blind, 20, [DOOR_FIND]],
    ['실명 상한 20', blind, 21, []],
  ])('%s — 굴림 %i', (_label, character, roll, finds) => {
    const h = setupSearch({ character, exits: [secretDoor()], roll })

    expect(h.run()).toEqual(searched(finds))
    expect(h.rng).toHaveBeenCalledWith(1, 100)
  })
})

describe('search — 후보 굴림(command5.c:591-631)', () => {
  /** 후보 6개(XSECRT 출구 3, OHIDDN 바닥 물건 1, 숨은 사람 1, 살아 있는 MHIDDN 몬스터 1)와 비후보가 섞인 방. */
  function crowdedRoom(searcher: Partial<Character> = {}) {
    return setupSearch({
      character: searcher,
      exits: [
        makeExit('북', exitFlags()),
        makeExit('비밀문', exitFlags(XSECRT)),
        makeExit('막힌문', exitFlags(XSECRT, XNOSEE)),
        makeExit('투명문', exitFlags(XSECRT, XINVIS)),
      ],
      items: [
        makeItem('i1', '숨겨진 돈주머니', flagsHex(OHIDDN)),
        makeItem('i2', '상자', flagsHex(), [makeItem('i3', '숨은 반지', flagsHex(OHIDDN))]),
      ],
      others: [
        makeCharacter({ _id: OBSERVER, name: '구경꾼' }),
        makeCharacter({ _id: HIDER, name: '숨은이', ...hidden }),
        makeCharacter({ _id: 'char-5', name: '운영자', ...hidden, dmInvisible: true }),
      ],
      creatures: [
        makeCreature('c1', '그림자', { flags: flagsHex(MHIDDN) }),
        makeCreature('c2', '시체', { flags: flagsHex(MHIDDN), hpcur: 0 }),
        makeCreature('c3', '토끼'),
      ],
    })
  }

  it('굴림 횟수가 후보 수와 같다 — XNOSEE·XINVIS 비밀 출구도 굴림을 쓴다', () => {
    const h = crowdedRoom()

    const events = h.run()

    expect(h.rng).toHaveBeenCalledTimes(6)
    expect(events).toEqual(
      searched([
        { kind: 'exit', name: '비밀문' },
        { kind: 'item', name: '숨겨진 돈주머니' },
        { kind: 'player', name: '숨은이' },
        { kind: 'creature', name: '그림자' },
      ]),
    )
  })

  it('PDINVI가 있으면 XINVIS 비밀 출구도 찾는다(굴림 수는 같다)', () => {
    const h = crowdedRoom(detects)

    const [event] = h.run()

    expect(h.rng).toHaveBeenCalledTimes(6)
    const names = event?.type === 'world:searched' ? event.finds.map((f) => f.name) : []
    expect(names).toEqual(['비밀문', '투명문', '숨겨진 돈주머니', '숨은이', '그림자'])
  })

  it('찾아도 방·대상 플래그와 은신을 바꾸지 않고 찾아진 사람에게 따로 알리지 않는다', () => {
    const h = crowdedRoom()
    const { exits, items, creatures } = h.room
    const before = structuredClone({ exits, items, creatures })

    h.run()

    expect({ exits, items, creatures }).toEqual(before)
    expect(h.deps.liveRegistry.get(HIDER)?.character.hidden).toEqual({ until: UNTIL })
    expect(h.receivedBy(HIDER)).toEqual([observedEvent(true)])
  })

  it.each([
    ['없으면 굴림은 쓰고 결과에서 빠진다', {}, []],
    ['있으면 찾는다', detects, [{ kind: 'player', name: '숨은이' }]],
  ])('투명한 숨은 사람 — 검색자 PDINVI가 %s', (_label, searcher, finds) => {
    const h = setupSearch({
      character: searcher,
      others: [makeCharacter({ _id: HIDER, name: '숨은이', ...hidden, ...invisible })],
    })

    expect(h.run()).toEqual(searched(finds))
    expect(h.rng).toHaveBeenCalledTimes(1)
  })

  it('PDMINV 숨은 사람은 후보가 아니다(굴리지 않는다)', () => {
    const h = setupSearch({
      others: [makeCharacter({ _id: HIDER, name: '운영자', ...hidden, dmInvisible: true })],
    })

    expect(h.run()).toEqual(searched([]))
    expect(h.rng).toHaveBeenCalledTimes(0)
  })

  it('후보가 없으면 빈 finds를 돌려준다', () => {
    const h = setupSearch()

    expect(h.run()).toEqual(searched([]))
    expect(h.rng).not.toHaveBeenCalled()
  })
})

describe('search — 관찰자 통지(command5.c:633-637)', () => {
  it('본인을 뺀 방 전원에게 found를 담아 알린다', () => {
    const found = setupSearch({ exits: [secretDoor()] })
    const missed = setupSearch({ exits: [secretDoor()], roll: 100 })

    found.run()
    missed.run()

    expect(found.receivedBy(OBSERVER)).toEqual([observedEvent(true)])
    expect(found.receivedBy(ACTOR)).toEqual([])
    expect(missed.receivedBy(OBSERVER)).toEqual([observedEvent(false)])
  })

  it.each([
    ['gender 1', { gender: 1 }, true],
    ['gender 2', { gender: 2 }, false],
    ['성별 미설정', {}, false],
  ])('actorMale — %s', (_label, gender, male) => {
    const h = setupSearch({ character: gender })

    h.run()

    expect(h.receivedBy(OBSERVER)).toEqual([observedEvent(false, male)])
  })

  it('투명 행위자면 PDINVI 없는 관찰자에게 보내지 않는다', () => {
    const h = setupSearch({
      character: invisible,
      others: [
        makeCharacter({ _id: OBSERVER, name: '구경꾼' }),
        makeCharacter({ _id: SEER, name: '감지자', ...detects }),
      ],
    })

    h.run()

    expect(h.receivedBy(OBSERVER)).toEqual([])
    expect(h.receivedBy(SEER)).toEqual([observedEvent(false)])
  })

  it('행위자 이름이 해석되지 않으면 관찰자 통지를 보내지 않는다', () => {
    const h = setupSearch({ resolveCharacterName: () => undefined })

    expect(h.run()).toEqual(searched([]))
    expect(h.sent).not.toHaveBeenCalled()
  })

  it('관찰자 송신 예외는 격리하고 본인 결과를 돌려준다', () => {
    const h = setupSearch({
      exits: [secretDoor()],
      sendToRoom: () => () => {
        throw new Error('송신 실패')
      },
    })

    expect(h.run()).toEqual(searched([{ kind: 'exit', name: '비밀문' }]))
    expect(h.logger.error).toHaveBeenCalledTimes(1)
  })
})

describe('search — 해석 실패', () => {
  it.each([
    ['라이브 미등록', { registered: false }],
    ['방 미해석', { roomless: true }],
  ])('%s이면 internal 오류이고 부수효과가 없다', (_label, options) => {
    const h = setupSearch({ ...options, character: hidden, exits: [secretDoor()] })

    const events = h.run()

    expect(events).toMatchObject([{ type: 'error', code: 'internal', correlationId: 's1' }])
    expect(h.releaseStealth).not.toHaveBeenCalled()
    expect(h.rng).not.toHaveBeenCalled()
    expect(h.deps.searchCooldowns.remaining(ACTOR, NOW)).toBe(0)
    expect(h.sent).not.toHaveBeenCalled()
  })
})
