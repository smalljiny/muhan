import { vi } from 'vitest'
import type { Character, ObjectInstance, RoomNode, ServerEvent } from 'shared'
import { createLiveCharacterRegistry } from '../../world/liveCharacterRegistry.js'
import { makeCharacter } from '../../world/characterFixtures.testutil.js'
import { makeRoom, NO_FLAGS, makeRoomViewSources } from '../../world/roomFixtures.testutil.js'
import { setHidden } from '../../character/personalityFlags.js'
import { createCombatRegistry } from '../../combat/combatRegistry.js'
import { assemblePlayerCombatState } from '../../combat/assemblePlayerCombatState.js'
import type { SendToRoom } from '../roomBroadcast.js'
import type { ReleaseStealth } from '../stealthRelease.js'
import type { ItemCommandDeps } from '../itemCommandDeps.js'

/**
 * 아이템 명령 핸들러(버리기·`냥` 버리기·넣기·꺼내기·`모두`) 단위 테스트 공용 픽스처.
 *
 * 실제 라이브 레지스트리에 행위자 한 명을 등록하고, 방 하나(행위자·관찰자·감지 관찰자 점유)를 `resolveRoom`이
 * 돌려준다. 저장 마킹 seam 넷은 호출 순서를 한 배열(`marks`)에 남겨 마킹 순서(D8)를 단언할 수 있게 한다.
 * 파일명이 `.testutil.ts`라 build·coverage glob에서 빠진다.
 */

export const NOW = 100
export const ACTOR_ID = 'char-1'
export const OBSERVER_ID = 'char-2'
export const SEER_ID = 'char-3'
export const ACTOR = { accountId: 'acc-1', characterId: ACTOR_ID }

/** 저장 마킹 호출 기록 — `[종류, id]`. */
export type MarkRecord = readonly [
  'character' | 'characterRelocating' | 'objectDirty' | 'objectDirtyRelocating' | 'objectDeleted',
  string,
]

export interface ItemHandlerSetupOptions {
  readonly character?: Partial<Character>
  readonly inventory?: readonly ObjectInstance[]
  readonly room?: Partial<RoomNode>
  /** 캐릭터 id → 합성 flags(행위자 투명 PINVIS, 관찰자 PDINVI 등). 없으면 플래그 없음. */
  readonly actorFlags?: Readonly<Record<string, string>>
  /** false면 행위자를 라이브 레지스트리에 등록하지 않는다(조립 오류 경로). */
  readonly registered?: boolean
}

export function setupItemHandler(options: ItemHandlerSetupOptions = {}) {
  const registry = createLiveCharacterRegistry()
  const character = makeCharacter({
    _id: ACTOR_ID,
    name: '무한도사',
    gold: 100,
    experience: 50,
    ...options.character,
  })
  if (options.registered !== false) {
    registry.register({ character, inventory: [...(options.inventory ?? [])] })
  }
  const room: RoomNode = makeRoom({
    occupants: new Set([ACTOR_ID, OBSERVER_ID, SEER_ID]),
    ...options.room,
  })
  const flags = options.actorFlags ?? {}
  const marks: MarkRecord[] = []
  const sendToRoom = vi.fn<SendToRoom>()
  let seq = 0
  // 은신 해제 mock — 실 헬퍼(`createStealthRelease`)처럼 hidden이 남아 있으면 null로 바꾼 새 엔트리를 등록하고
  // 그 엔트리를 돌려준다. 핸들러가 반환 엔트리 대신 이전 `live`를 되쓰면 hidden이 되살아나는 실수를 잡는다.
  // 해제 쪽 저장 마킹·revealed 방송은 헬퍼 몫이라 `marks`에 섞지 않는다(핸들러 마킹만 단언한다).
  const releaseStealth = vi.fn<ReleaseStealth>((id) => {
    const live = registry.get(id)
    if (live === undefined || live.character.hidden == null) return live
    const released = { ...live, character: setHidden(live.character, null) }
    registry.register(released)
    return released
  })
  const deps: ItemCommandDeps = {
    liveRegistry: registry,
    resolveRoom: () => room,
    now: () => NOW,
    markCharacterDirty: vi.fn((id: string) => {
      marks.push(['character', id])
    }),
    markCharacterDirtyRelocating: vi.fn((id: string) => {
      marks.push(['characterRelocating', id])
    }),
    markObjectDirty: vi.fn((doc: ObjectInstance) => {
      marks.push(['objectDirty', doc._id])
    }),
    markObjectDirtyRelocating: vi.fn((doc: ObjectInstance) => {
      marks.push(['objectDirtyRelocating', doc._id])
    }),
    markObjectDeleted: vi.fn((id: string) => {
      marks.push(['objectDeleted', id])
    }),
    newObjectId: () => {
      seq += 1
      return `65000000000000000000000${seq}`
    },
    ...makeRoomViewSources(),
    resolveCharacterName: (id) => (id === ACTOR_ID ? '무한도사' : '관찰자'),
    resolveActorFlags: (id) => flags[id] ?? NO_FLAGS,
    sendToRoom,
    releaseStealth,
    logger: { error: vi.fn() },
    combatRegistry: createCombatRegistry(),
  }
  /**
   * 재조립 호출 횟수 단언 준비 — 등록된 행위자 엔트리로 전투상태를 조립해 등록한 **뒤** `combatRegistry.register`
   * spy를 만들어 돌려준다(사전 등록 호출은 spy 기록에 들어가지 않는다). `refreshCombatState`는 등록 상태가
   * 있을 때만 `register`를 부르므로, 이 헬퍼 없이는 "재조립하지 않음"과 "등록 상태 없음"을 구별할 수 없다.
   */
  const seedCombatState = () => {
    const live = registry.get(ACTOR_ID)
    if (live === undefined) throw new Error('seedCombatState: 행위자가 등록돼 있지 않다')
    deps.combatRegistry.register(assemblePlayerCombatState(live, NO_FLAGS))
    return vi.spyOn(deps.combatRegistry, 'register')
  }
  return { deps, registry, room, marks, sendToRoom, seedCombatState }
}

/** 송신기 호출들을 `recipientId` 기준으로 풀어 그 사람이 실제로 받을 이벤트 목록을 돌려준다(본인 제외 반영). */
export function receivedBy(sendToRoom: ReturnType<typeof vi.fn<SendToRoom>>, recipientId: string) {
  return sendToRoom.mock.calls
    .filter(([, , exclude]) => exclude?.has(recipientId) !== true)
    .map(([, event]) => (typeof event === 'function' ? event(recipientId) : event))
    .filter((event): event is ServerEvent => event !== undefined)
}
