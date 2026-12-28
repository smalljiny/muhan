import { vi } from 'vitest'
import type { Character, ObjectInstance, ServerEvent } from 'shared'
import { makeCharacter } from '../../world/characterFixtures.testutil.js'
import type { LiveCharacterRegistry } from '../../world/liveCharacterRegistry.js'
import {
  createRoomPlayerResolver,
  type RoomCreatureResolver,
  type RoomPlayerResolver,
} from '../../world/roomTargetResolvers.js'
import type { GiveHandlerDeps } from '../giveDeps.js'
import {
  ACTOR_ID,
  OBSERVER_ID,
  SEER_ID,
  setupItemHandler,
  type ItemHandlerSetupOptions,
} from './itemHandler.testutil.js'

/**
 * 줘 핸들러 테스트 공용 픽스처 — `setupItemHandler`(행위자·관찰자·감지 관찰자 방, 마킹 기록, 은신 해제 mock) 위에
 * 받는 사람 한 명과 시전 deps 쪽 seam(방 사람 리졸버·몬스터 리졸버·개별 송신기)을 더한다.
 *
 * - `liveRegistry.register`는 핸들러의 교체만 센다 — 은신 해제 mock은 실 레지스트리를 직접 쓴다.
 * - `calls`는 핸들러 register·마킹을 한 배열에 시간순으로 남긴다(마킹 순서 단언).
 * - 방 사람 리졸버는 실 구현(`createRoomPlayerResolver`)이고, 몬스터 리졸버는 부르면 몬스터를 돌려주는 spy다 —
 *   물건 주기는 몬스터를 찾지 않는다(D5).
 */

export const RECIPIENT_ID = 'char-4'
export const GIVER_NAME = '무한도사'
export const RECIPIENT_NAME = '철수'
export const CREATURE_NAME = '오크'

const NAMES: Readonly<Record<string, string>> = {
  [ACTOR_ID]: GIVER_NAME,
  [OBSERVER_ID]: '구경꾼',
  [SEER_ID]: '감지자',
  [RECIPIENT_ID]: RECIPIENT_NAME,
}

export interface GiveSetupOptions extends ItemHandlerSetupOptions {
  readonly recipient?: Partial<Character>
  readonly recipientInventory?: readonly ObjectInstance[]
  /** 방 사람 리졸버 덮어쓰기 — 라이브 엔트리 없는 id를 돌려주는 조립 오류 경로. */
  readonly resolveRoomPlayer?: RoomPlayerResolver
}

export function setupGive(options: GiveSetupOptions = {}) {
  const base = setupItemHandler(options)
  const { registry, room } = base
  registry.register({
    character: makeCharacter({ _id: RECIPIENT_ID, name: RECIPIENT_NAME, ...options.recipient }),
    inventory: [...(options.recipientInventory ?? [])],
  })
  room.occupants.add(RECIPIENT_ID)

  const calls: string[] = []
  const register = vi.fn<LiveCharacterRegistry['register']>((entry) => {
    calls.push(`register:${entry.character._id}`)
    registry.register(entry)
  })
  const markObjectDirty = vi.fn((doc: ObjectInstance) => {
    calls.push(`objectDirty:${doc._id}`)
    base.deps.markObjectDirty(doc)
  })
  const resolveCharacterName = (id: string): string | undefined => NAMES[id]
  const { resolveActorFlags } = base.deps
  const resolveRoomPlayer = vi.fn<RoomPlayerResolver>(
    options.resolveRoomPlayer ?? createRoomPlayerResolver(resolveCharacterName, resolveActorFlags),
  )
  const resolveRoomCreature = vi.fn<RoomCreatureResolver>(
    () => ({ name: CREATURE_NAME }) as ReturnType<RoomCreatureResolver>,
  )
  const sendToCharacter = vi.fn<(characterId: string, event: ServerEvent) => void>()

  const deps: GiveHandlerDeps = {
    liveRegistry: { get: (id) => registry.get(id), register },
    resolveRoom: base.deps.resolveRoom,
    now: base.deps.now,
    logger: base.deps.logger,
    resolveCharacterName,
    resolveActorFlags,
    resolveSightTraits: base.deps.resolveSightTraits,
    resolveKnownRoom: base.deps.resolveKnownRoom,
    currentHour: base.deps.currentHour,
    sendToRoom: base.deps.sendToRoom,
    releaseStealth: base.deps.releaseStealth,
    markObjectDirty,
    markCharacterDirty: base.deps.markCharacterDirty,
    markCharacterDirtyRelocating: base.deps.markCharacterDirtyRelocating,
    resolveRoomPlayer,
    resolveRoomCreature,
    sendToCharacter,
  }
  return {
    ...base,
    deps,
    calls,
    register,
    markObjectDirty,
    resolveRoomPlayer,
    resolveRoomCreature,
    sendToCharacter,
  }
}

/** 받는 사람 하나가 `sendToCharacter`로 받은 이벤트 목록. */
export function sentTo(
  sendToCharacter: ReturnType<typeof setupGive>['sendToCharacter'],
  characterId: string,
): ServerEvent[] {
  return sendToCharacter.mock.calls.filter(([id]) => id === characterId).map(([, event]) => event)
}
