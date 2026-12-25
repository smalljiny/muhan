import { vi, type Mock } from 'vitest'
import {
  setKnown,
  emptySpellStore,
  SPELL_NO,
  type Character,
  type RoomNode,
  type ServerEvent,
} from 'shared'
import { makeCharacter } from '../../world/characterFixtures.testutil.js'
import { makeRoom, makeRoomViewSources } from '../../world/roomFixtures.testutil.js'
import {
  createLiveCharacterRegistry,
  type LiveCharacterRegistry,
} from '../../world/liveCharacterRegistry.js'
import type { MarkCharacterDirty } from '../../world/markCharacterDirty.js'
import {
  createRoomPlayerResolver,
  type RoomPlayerResolver,
} from '../../world/roomTargetResolvers.js'
import { composeCharacterFlags } from '../../character/flags.js'
import { MAGE } from '../../combat/constants.js'
import { createRoomBroadcast, type SendToRoom } from '../roomBroadcast.js'
import { createStealthRelease, type ReleaseStealth } from '../stealthRelease.js'
import type { ActorContext } from '../actorContext.js'
import type { TeachHandlerDeps } from '../teachDeps.js'

/**
 * progress:teach 핸들러 테스트 하네스 — 실 레지스트리·실 방 플레이어 리졸버·실 방 송신기·실 은신 해제 헬퍼를
 * 같은 방 하나로 조립하고, 핸들러가 부르는 seam을 spy로 노출한다.
 *
 * - `liveRegistry`는 실 레지스트리를 감싼 래퍼라 `register` spy는 **핸들러의** 교체만 센다(은신 해제 헬퍼는 실
 *   레지스트리를 직접 쓴다).
 * - 은신 해제 헬퍼의 마킹은 `stealthMark`로 따로 받는다 — `markCharacterDirty` spy는 핸들러 마킹만 센다.
 * - `resolveActorFlags`는 `flagsById`가 있으면 그 값, 없으면 라이브 문서를 고정 시각 `NOW`로 합성한다 —
 *   `deps.now`를 부르지 않아 `now()` 1회 단언과 섞이지 않는다.
 * - `sendToRoom`은 실 방 송신기를 spy로 감싼다. 관찰자 수신은 `sendToCharacter` 호출로 관측한다.
 */

export const NOW = 100
export const CASTER_ID = 'caster'
export const TARGET_ID = 'target'
export const OBSERVER_ID = 'observer'
export const SEER_ID = 'seer'

export const CASTER_NAME = '스승'
export const TARGET_NAME = '제자'

/** MAGE가 전수할 수 있는 spllv2 주문 — `성현진`. */
export const TEACH_SPELL_NO = SPELL_NO.SBLESS
export const TEACH_SPELL_NAME = '성현진'

export const actor: ActorContext = { accountId: 'acc-caster', characterId: CASTER_ID }

/** 전수 가능한 기본 시전자 — MAGE, `성현진` 보유. */
export function teacher(overrides: Partial<Character> = {}): Character {
  return makeCharacter({
    _id: CASTER_ID,
    name: CASTER_NAME,
    accountId: 'acc-caster',
    class: MAGE,
    spells: setKnown(emptySpellStore(), TEACH_SPELL_NO),
    ...overrides,
  })
}

/** 같은 방 점유자 — 기본은 주문을 모르는 대상. */
export function occupant(id: string, name: string, overrides: Partial<Character> = {}): Character {
  return makeCharacter({ _id: id, name, accountId: `acc-${id}`, ...overrides })
}

/** 대상·감지 없는 관찰자 기본 구성. */
export function defaultOthers(): Character[] {
  return [occupant(TARGET_ID, TARGET_NAME), occupant(OBSERVER_ID, '구경꾼')]
}

export interface TeachHarnessOptions {
  /** 시전자 문서. `null`이면 라이브 레지스트리에 등록하지 않는다(방 점유자로만 둔다). */
  readonly caster?: Character | null
  readonly others?: readonly Character[]
  /** 방 송신 시점 flags 덮어쓰기(투명 판정). 없는 id는 라이브 문서 합성값이다. */
  readonly flagsById?: Readonly<Record<string, string>>
  /** 대상 리졸버 덮어쓰기 — 레지스트리에 없는 id를 돌려주는 경로 등. */
  readonly resolveRoomPlayer?: RoomPlayerResolver
  /** 현재 방 리졸버 덮어쓰기 — 방을 찾지 못하는 조립 오류 경로. */
  readonly resolveRoom?: TeachHandlerDeps['resolveRoom']
}

/** 하네스 — 핸들러 deps와 관측용 spy·실 레지스트리·방. */
export interface TeachHarness {
  readonly deps: TeachHandlerDeps
  readonly registry: LiveCharacterRegistry
  readonly room: RoomNode
  readonly register: Mock<LiveCharacterRegistry['register']>
  readonly markCharacterDirty: Mock<MarkCharacterDirty>
  readonly stealthMark: Mock<MarkCharacterDirty>
  readonly now: Mock<() => number>
  readonly sendToCharacter: Mock<(characterId: string, event: ServerEvent) => void>
  readonly sendToRoom: Mock<SendToRoom>
  readonly resolveRoomPlayer: Mock<RoomPlayerResolver>
  readonly releaseStealth: Mock<ReleaseStealth>
  readonly logger: { readonly error: Mock<(...args: unknown[]) => void> }
}

export function makeTeachHarness(options: TeachHarnessOptions = {}): TeachHarness {
  const caster = options.caster === undefined ? teacher() : options.caster
  const others = options.others ?? defaultOthers()
  const registry = createLiveCharacterRegistry()
  if (caster !== null) registry.register({ character: caster, inventory: [] })
  for (const other of others) registry.register({ character: other, inventory: [] })

  const room = makeRoom({
    roomId: 1,
    occupants: new Set([CASTER_ID, ...others.map((other) => other._id)]),
  })
  const resolveCharacterName = (id: string): string | undefined => registry.get(id)?.character.name
  const resolveActorFlags = (id: string): string => {
    const override = options.flagsById?.[id]
    if (override !== undefined) return override
    const live = registry.get(id)
    return live === undefined ? '' : composeCharacterFlags(live.character, NOW)
  }

  const register = vi.fn<LiveCharacterRegistry['register']>((entry) => registry.register(entry))
  const markCharacterDirty = vi.fn<MarkCharacterDirty>()
  const stealthMark = vi.fn<MarkCharacterDirty>()
  const now = vi.fn(() => NOW)
  const sendToCharacter = vi.fn<(characterId: string, event: ServerEvent) => void>()
  const logger = { error: vi.fn<(...args: unknown[]) => void>() }
  const sendToRoom = vi.fn<SendToRoom>(createRoomBroadcast({ sendToCharacter, logger }))
  const resolveRoomPlayer = vi.fn<RoomPlayerResolver>(
    options.resolveRoomPlayer ?? createRoomPlayerResolver(resolveCharacterName, resolveActorFlags),
  )
  const releaseStealth = vi.fn<ReleaseStealth>(
    createStealthRelease({
      liveRegistry: registry,
      markCharacterDirty: stealthMark,
      resolveRoom: () => room,
      presence: { broadcastVisibility: vi.fn() },
    }),
  )

  const deps: TeachHandlerDeps = {
    liveRegistry: { get: (id) => registry.get(id), list: () => registry.list(), register },
    resolveRoom: options.resolveRoom ?? (() => room),
    resolveRoomPlayer,
    ...makeRoomViewSources(),
    resolveCharacterName,
    resolveActorFlags,
    now,
    releaseStealth,
    markCharacterDirty,
    sendToCharacter,
    sendToRoom,
    logger,
  }
  return {
    deps,
    registry,
    room,
    register,
    markCharacterDirty,
    stealthMark,
    now,
    sendToCharacter,
    sendToRoom,
    resolveRoomPlayer,
    releaseStealth,
    logger,
  }
}

/** `sendToCharacter` 호출 중 주어진 이벤트 type만 `[수신자, 이벤트]`로 모은다. */
export function sentOfType(
  h: TeachHarness,
  type: ServerEvent['type'],
): Array<readonly [string, ServerEvent]> {
  return h.sendToCharacter.mock.calls
    .filter(([, event]) => event.type === type)
    .map(([id, event]) => [id, event] as const)
}
