import { expect, vi, type Mock } from 'vitest'
import {
  SPELL_NO,
  serverEventSchema,
  type Character,
  type ClientCommand,
  type CreatureInstance,
  type ObjectInstance,
  type ServerEvent,
} from 'shared'
import { composeCharacterFlags } from '../../character/flags.js'
import type { CombatRng } from '../../combat/dice.js'
import { makeCharacter } from '../../world/characterFixtures.testutil.js'
import {
  createLiveCharacterRegistry,
  type LiveCharacterRegistry,
} from '../../world/liveCharacterRegistry.js'
import { MMALES } from '../../world/hexFlags.js'
import { flagsHex, makeCreature, makeItem, makeRoom } from '../../world/roomFixtures.testutil.js'
import {
  createRoomPlayerResolver,
  resolveRoomCreature,
  type RoomCreatureResolver,
  type RoomPlayerResolver,
} from '../../world/roomTargetResolvers.js'
import { createHideCooldowns } from '../hideCooldowns.js'
import { createInvisibilityRelease, type ReleaseInvisibility } from '../invisibilityRelease.js'
import type { PeekStealHandlerDeps } from '../peekStealDeps.js'
import { createRoomBroadcast, type SendToRoom } from '../roomBroadcast.js'
import type { CommandHandler } from '../commandHandler.js'
import { makeErrorEvent } from '../serverEvent.js'
import { createStealthRelease, type ReleaseStealth } from '../stealthRelease.js'

/**
 * 엿봐·훔쳐 핸들러 테스트 공용 하네스(Story 4·5가 확장한다).
 *
 * - 실 라이브 레지스트리·실 방 리졸버(`resolveRoomCreature`·`createRoomPlayerResolver`)·실 방 송신기·실 대기
 *   저장소를 쓴다. mock은 시계·굴림·개별 송신기·마킹이다.
 * - 방에는 행위자·사람 대상·관찰자·투명 감지 관찰자가 있고, 몬스터는 옵션으로 넣는다.
 * - 굴림은 스크립트(`rolls`)를 앞에서부터 소비하고, 다 쓰면 `fallbackRoll`을 돌려준다. 호출 수는 `rng` spy로 센다.
 * - flags 리졸버는 라이브 엔트리를 고정 시각 `NOW`로 합성한다(`composeCharacterFlags`).
 */

export const NOW = 1000
export const UNTIL = NOW + 100
export const ACTOR_ID = 'char-1'
export const VICTIM_ID = 'char-2'
export const OBSERVER_ID = 'char-3'
export const SEER_ID = 'char-4'
export const ACTOR_NAME = '무한도둑'
export const VICTIM_NAME = '철수'
export const OBSERVER_NAME = '구경꾼'
export const SEER_NAME = '감지자'
export const CREATURE_ID = 'crt-1'
export const CREATURE_NAME = '주정뱅이'
export const ACTOR_CONTEXT = { accountId: 'acct-1', characterId: ACTOR_ID }
export const CORRELATION_ID = 'c1'
/** 규칙 거부 응답 이벤트(`rule_rejected` + 상관 id) — 핸들러 테스트 공용. */
export const rejected = (message: string): ServerEvent =>
  makeErrorEvent('rule_rejected', message, CORRELATION_ID)
/** 이벤트 `actor` 필드의 행위자 참조. */
export const ACTOR_REF = { characterId: ACTOR_ID, name: ACTOR_NAME }
/** 투명 해제 응답 선두(`world:unveiled{cause:'skill'}`) — 훔쳐 처리 함수가 응답 앞에 그대로 붙인다. */
export const SKILL_LEAD: ServerEvent = { type: 'world:unveiled', actor: ACTOR_REF, cause: 'skill' }

/** 남성 몬스터 `주정뱅이`(소지품 `소주` 하나) — 덮어쓰기로 소지품·flags를 바꾼다. */
export function makeDrunk(overrides: Partial<CreatureInstance> = {}): CreatureInstance {
  return makeCreature(CREATURE_ID, CREATURE_NAME, {
    flags: flagsHex(MMALES),
    inventory: [makeItem('it-1', '소주')],
    ...overrides,
  })
}

/** 캐릭터 상태 조각 — 은신(PHIDDN)·투명(PINVIS)·투명 감지(PDINVI)·실명(PBLIND)·냉기 저항(PRCOLD)·수생(PBRWAT). */
export const hidden: Partial<Character> = { hidden: { until: UNTIL } }
export const buff = (spellNo: number): Partial<Character> => ({
  buffs: { [String(spellNo)]: { until: UNTIL } },
})
export const invisible = buff(SPELL_NO.SINVIS)
export const detectsInvisible = buff(SPELL_NO.SDINVI)
export const resistsCold = buff(SPELL_NO.SRCOLD)
export const breathesWater = buff(SPELL_NO.SBRWAT)
export const blind: Partial<Character> = { statusEffects: { blind: { until: UNTIL } } }

export interface PeekStealSetupOptions {
  readonly actor?: Partial<Character>
  readonly actorInventory?: readonly ObjectInstance[]
  /** 사람 대상 덮어쓰기. `null`이면 방에 사람 대상을 두지 않는다. */
  readonly victim?: Partial<Character> | null
  readonly victimInventory?: readonly ObjectInstance[]
  /** 관찰자 덮어쓰기(감지 관찰자는 늘 투명 감지 버프를 가진다). */
  readonly observer?: Partial<Character>
  readonly creatures?: readonly CreatureInstance[]
  readonly roomFlags?: number[]
  /** 굴림 스크립트 — 앞에서부터 소비한다. */
  readonly rolls?: readonly number[]
  /** 스크립트를 다 쓴 뒤의 굴림 값. 기본 1(늘 성공·들키지 않음 쪽은 아니다 — 들킴은 문턱 초과다). */
  readonly fallbackRoll?: number
  /** 방 사람 리졸버 덮어쓰기 — 라이브 엔트리 없는 id를 돌려주는 조립 오류 경로. */
  readonly resolveRoomPlayer?: RoomPlayerResolver
  /** 실 방 송신기를 감싸는 훅(송신 예외 주입). */
  readonly sendToRoom?: (real: SendToRoom) => SendToRoom
  /** 개별 송신기 구현(송신 예외 주입). 기본은 아무것도 하지 않는다. */
  readonly sendToCharacterImpl?: (characterId: string, event: ServerEvent) => void
}

/** 스크립트 굴림 — 남은 스크립트가 없으면 `fallback`. */
export function scriptedRng(rolls: readonly number[], fallback = 1): Mock<CombatRng> {
  const queue = [...rolls]
  return vi.fn<CombatRng>(() => queue.shift() ?? fallback)
}

export function setupPeekSteal(options: PeekStealSetupOptions = {}) {
  const registry = createLiveCharacterRegistry()
  const actor = makeCharacter({
    _id: ACTOR_ID,
    name: ACTOR_NAME,
    class: 8,
    level: 1,
    ...options.actor,
  })
  registry.register({ character: actor, inventory: [...(options.actorInventory ?? [])] })
  const others: Character[] = [
    makeCharacter({ _id: OBSERVER_ID, name: OBSERVER_NAME, ...options.observer }),
    makeCharacter({ _id: SEER_ID, name: SEER_NAME, ...detectsInvisible }),
  ]
  if (options.victim !== null) {
    others.push(makeCharacter({ _id: VICTIM_ID, name: VICTIM_NAME, ...options.victim }))
  }
  for (const other of others) {
    const inventory = other._id === VICTIM_ID ? [...(options.victimInventory ?? [])] : []
    registry.register({ character: other, inventory })
  }
  const room = makeRoom({
    occupants: new Set([ACTOR_ID, ...others.map((o) => o._id)]),
    creatures: [...(options.creatures ?? [])],
    ...(options.roomFlags === undefined ? {} : { flags: options.roomFlags }),
  })

  const calls: string[] = []
  const register: Mock<LiveCharacterRegistry['register']> = vi.fn<
    LiveCharacterRegistry['register']
  >((entry) => {
    calls.push(`register:${entry.character._id}`)
    registry.register(entry)
  })
  const liveRegistry: PeekStealHandlerDeps['liveRegistry'] = {
    get: (id) => registry.get(id),
    list: () => registry.list(),
    register,
  }
  const resolveCharacterName = (id: string): string | undefined => registry.get(id)?.character.name
  const resolveActorFlags = (id: string): string => {
    const live = registry.get(id)
    return live === undefined ? '' : composeCharacterFlags(live.character, NOW)
  }
  const sendToCharacter: Mock<(id: string, event: ServerEvent) => void> = vi.fn<
    (id: string, event: ServerEvent) => void
  >(options.sendToCharacterImpl ?? (() => undefined))
  const logger: { error: Mock } = { error: vi.fn() }
  const realSendToRoom = createRoomBroadcast({ sendToCharacter, logger })
  const resolveRoom = () => room
  const releaseStealth: Mock<ReleaseStealth> = vi.fn<ReleaseStealth>(
    createStealthRelease({
      liveRegistry: registry,
      markCharacterDirty: vi.fn(),
      resolveRoom,
      presence: { broadcastVisibility: vi.fn() },
    }),
  )
  const sendToRoom = options.sendToRoom?.(realSendToRoom) ?? realSendToRoom
  // 실제 투명 해제 — 전투상태 미등록(재조립 없음)이고 해제 마킹·가시성 방송은 mock이다.
  const releaseInvisibility: Mock<ReleaseInvisibility> = vi.fn<ReleaseInvisibility>(
    createInvisibilityRelease({
      liveRegistry: registry,
      combatRegistry: { get: () => undefined, register: vi.fn() },
      markCharacterDirty: vi.fn(),
      now: () => NOW,
      resolveRoom,
      sendToRoom,
      presence: { broadcastVisibility: vi.fn() },
    }),
  )
  const markObjectDirty: Mock<(doc: ObjectInstance) => void> = vi.fn((doc: ObjectInstance) => {
    calls.push(`objectDirty:${doc._id}`)
  })
  let idSeq = 0
  const newObjectId: Mock<() => string> = vi.fn(() => `new-obj-${++idSeq}`)
  const rng = scriptedRng(options.rolls ?? [], options.fallbackRoll ?? 1)
  const now: Mock<() => number> = vi.fn(() => NOW)

  const deps: PeekStealHandlerDeps = {
    liveRegistry,
    resolveRoom,
    resolveRoomCreature: vi.fn<RoomCreatureResolver>(resolveRoomCreature),
    resolveRoomPlayer: vi.fn<RoomPlayerResolver>(
      options.resolveRoomPlayer ??
        createRoomPlayerResolver(resolveCharacterName, resolveActorFlags),
    ),
    now,
    rng,
    releaseStealth,
    releaseInvisibility,
    sendToRoom,
    sendToCharacter,
    resolveCharacterName,
    resolveActorFlags,
    logger,
    markObjectDirty,
    newObjectId,
    resolveSightTraits: () => ({ race: 0, charClass: 0, hasLight: true }),
    currentHour: () => 12,
    peekCooldowns: createHideCooldowns(),
    stealCooldowns: createHideCooldowns(),
  }

  /** `characterId`가 받은 개별 송신 이벤트(방 송신 포함) — 송신 순서 그대로. */
  const receivedBy = (id: string): ServerEvent[] =>
    sendToCharacter.mock.calls.filter(([to]) => to === id).map(([, event]) => event)
  const liveOf = (id: string) => registry.get(id)

  return {
    deps,
    registry,
    room,
    rng,
    now,
    calls,
    register,
    sendToCharacter,
    logger,
    releaseStealth,
    releaseInvisibility,
    markObjectDirty,
    newObjectId,
    receivedBy,
    liveOf,
  }
}

export type PeekStealHarness = ReturnType<typeof setupPeekSteal>

/**
 * 핸들러를 한 번 부르고 결과를 배열로 돌려준다. 모든 이벤트가 `serverEventSchema`를 통과하는지 단언한다.
 * `undefined`(다른 명령)는 테스트 오류로 던진다.
 */
export function runHandler(handler: CommandHandler, command: ClientCommand): ServerEvent[] {
  const result = handler(command, ACTOR_CONTEXT)
  if (result === undefined) throw new Error(`${command.type} 핸들러가 undefined를 돌려줬다`)
  const events = Array.isArray(result) ? [...(result as ServerEvent[])] : [result as ServerEvent]
  for (const event of events) expect(serverEventSchema.safeParse(event).success).toBe(true)
  return events
}
