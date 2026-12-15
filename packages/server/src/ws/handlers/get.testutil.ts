import type { Mock, MockInstance } from 'vitest'
import { vi } from 'vitest'
import {
  type Character,
  type ClientCommand,
  type ItemInstance,
  type ObjectInstance,
  type RoomNode,
  type ServerEvent,
} from 'shared'
import {
  createLiveCharacterRegistry,
  type LiveCharacter,
} from '../../world/liveCharacterRegistry.js'
import { HIDDEN_FLAGS, makeItem } from '../../world/roomFixtures.testutil.js'
import type { ActorContext } from '../actorContext.js'
import type { SendToRoom } from '../roomBroadcast.js'
import { normalizeHandlerEvents } from '../router.js'
import { createGetHandler, type GetHandlerDeps } from './get.js'
import { createStealthRelease, type ReleaseStealth } from '../stealthRelease.js'
import type { BroadcastVisibility } from '../presenceBroadcaster.js'

// ── 픽스처 ──────────────────────────────────────────────────────────────────

const MONEY_TYPE = 10
export const NOW = 100
export const ACTOR_ID = 'char-1'
export const actor: ActorContext = { accountId: 'acc-1', characterId: ACTOR_ID }

export function makeChar(overrides: Partial<Character> = {}): Character {
  return {
    _id: ACTOR_ID,
    name: '무한도사',
    class: 1,
    race: 2,
    stats: [10, 10, 10, 10, 10],
    gold: 100,
    currentRoom: 1,
    level: 1,
    hpCurrent: 55,
    mpCurrent: 40,
    experience: 0,
    spells: new Array<number>(16).fill(0),
    realm: [0, 0, 0, 0],
    schemaVersion: 6,
    accountId: 'acc-1',
    status: 'active',
    alignment: 1,
    dailyUses: { fullHeal: { cur: 10, lastReset: 0 } },
    ...overrides,
  }
}

/** 템플릿 0 미러 금화(별칭 동전·돈·금, type 10). */
export function makeCoin(instanceId: string, overrides: Partial<ItemInstance> = {}): ItemInstance {
  return {
    ...makeItem(instanceId, '37냥'),
    keys: ['동전', '돈', '금'],
    type: MONEY_TYPE,
    value: 37,
    ...overrides,
  }
}

/** 방 송신기에 넘긴 이벤트(또는 관찰자별 빌더)를 `recipientId` 기준으로 푼다. 기본 수신자는 관찰자 char-2다. */
export function eventFor(
  event: Parameters<SendToRoom>[1] | undefined,
  recipientId = 'char-2',
): ServerEvent | undefined {
  return typeof event === 'function' ? event(recipientId) : event
}

/** 행위자 본인 기준·숨은 점유자 없음 — 본인 반환 world:room 기대값의 가시성. */
export const ACTOR_VIEW = { observerId: ACTOR_ID, resolveActorFlags: () => '' } as const

type Registry = ReturnType<typeof createLiveCharacterRegistry>
interface GetHarness {
  deps: GetHandlerDeps
  releaseStealth: Mock<ReleaseStealth>
  broadcastVisibility: Mock<BroadcastVisibility>
  registry: Registry
  markCharacterDirty: Mock<(id: string, character: Character) => void>
  markObjectDirty: Mock<(doc: ObjectInstance) => void>
  newObjectId: Mock<() => string>
  sendToRoom: Mock<SendToRoom>
  resolveCharacterName: Mock<(id: string) => string | undefined>
  logger: { error: Mock }
  getSpy: MockInstance<Registry['get']>
  registerSpy: MockInstance<Registry['register']>
}
export function makeDeps(options: {
  character?: Character
  inventory?: readonly ObjectInstance[]
  room?: RoomNode
  name?: string | undefined
  hidden?: readonly string[]
}): GetHarness {
  const registry = createLiveCharacterRegistry()
  if (options.character !== undefined) {
    const live: LiveCharacter = { character: options.character, inventory: options.inventory ?? [] }
    registry.register(live)
  }
  const markCharacterDirty = vi.fn((_id: string, _character: Character) => {})
  const sendToRoom = vi.fn<SendToRoom>()
  const hidden = new Set(options.hidden ?? [])
  const resolveCharacterName = vi.fn((_id: string) =>
    'name' in options ? options.name : '무한도사',
  )
  const logger = { error: vi.fn() }
  const getSpy = vi.spyOn(registry, 'get')
  const registerSpy = vi.spyOn(registry, 'register')
  const markObjectDirty = vi.fn((_doc: ObjectInstance) => {})
  // 결정적 ObjectId 시퀀스 — 첫 값은 NEW_OBJECT_ID다.
  let seq = 0
  const newObjectId = vi.fn(() => {
    seq += 1
    return `65000000000000000000000${seq}`
  })
  // 실 해제 헬퍼를 같은 레지스트리·마킹으로 조립해 spy로 감싼다 — 해제가 라이브 문서에 반영되는지까지 본다(#247).
  const broadcastVisibility = vi.fn<BroadcastVisibility>()
  const releaseStealth = vi.fn<ReleaseStealth>(
    createStealthRelease({
      liveRegistry: registry,
      markCharacterDirty,
      resolveRoom: (_id: string) => options.room,
      presence: { broadcastVisibility },
    }),
  )
  const deps: GetHandlerDeps = {
    liveRegistry: registry,
    resolveRoom: (_id: string) => options.room,
    now: () => NOW,
    markCharacterDirty,
    markObjectDirty,
    newObjectId,
    resolveCharacterName,
    resolveActorFlags: (id: string) => (hidden.has(id) ? HIDDEN_FLAGS : ''),
    sendToRoom,
    releaseStealth,
    logger,
  }
  return {
    deps,
    releaseStealth,
    broadcastVisibility,
    registry,
    markCharacterDirty,
    markObjectDirty,
    newObjectId,
    sendToRoom,
    resolveCharacterName,
    logger,
    getSpy,
    registerSpy,
  }
}

/** `newObjectId` 시퀀스의 첫 값. */
export const NEW_OBJECT_ID = '650000000000000000000001'

/** 방 바닥 일반 아이템(장검, type 1) — 모든 게이트를 통과하는 기본값. */
export function makeSword(
  instanceId = 'i-sword',
  overrides: Partial<ItemInstance> = {},
): ItemInstance {
  return { ...makeItem(instanceId, '장검'), type: 1, weight: 10, value: 200, ...overrides }
}

export function run(deps: GetHandlerDeps, command: ClientCommand): readonly ServerEvent[] {
  return normalizeHandlerEvents(createGetHandler(deps)(command, actor))
}

// ── 성공 경로 ────────────────────────────────────────────────────────────────
