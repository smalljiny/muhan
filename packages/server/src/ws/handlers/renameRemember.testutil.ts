import { vi } from 'vitest'
import type { ClientCommand, ObjectInstance, RoomNode, ServerEvent } from 'shared'
import { OCNAME, STONE_BLANK_VALUE } from '../../items/renameRemember.js'
import { makeObjectInstance } from '../../items/objectFixtures.testutil.js'
import type { LiveCharacterRegistry } from '../../world/liveCharacterRegistry.js'
import { flagsHex } from '../../world/roomFixtures.testutil.js'
import type { MarkObjectDirty } from '../../save/markObjectDirty.js'
import { normalizeHandlerEvents } from '../router.js'
import type { RenameRememberHandlerDeps } from '../renameRememberDeps.js'
import { createRenameRememberHandler } from './renameRemember.js'
import {
  ACTOR,
  ACTOR_ID,
  setupItemHandler,
  type ItemHandlerSetupOptions,
} from './itemHandler.testutil.js'

/**
 * 명명·기억 핸들러 테스트 공용 픽스처 — `setupItemHandler`(행위자·관찰자·감지 관찰자 방, 고정 `now`) 위에
 * 명명·기억 deps와 견본 물건·방을 더한다.
 *
 * - `calls`는 register·물건 마킹·방 전송을 한 배열에 시간순으로 남긴다(순서 단언). 핸들러가 돌아오면 `fire`가
 *   `return`을 덧붙여 관찰자 송신이 본인 반환보다 먼저인지 볼 수 있다.
 * - `register`는 핸들러의 교체만 센다(실 레지스트리에 그대로 넘긴다).
 */

/** 견본 물건 `_id` — 24자 16진(저장 스키마 `_id` 형태). */
export const SWORD_ID = '650000000000000000000a01'
export const SWORD2_ID = '650000000000000000000a02'
export const PLAIN_ID = '650000000000000000000a03'
export const STONE_ID = '650000000000000000000b01'
export const MEMORY_ID = '650000000000000000000b02'

/** 행위자 표시 이름(`setupItemHandler`의 이름 리졸버 값). */
export const ACTOR_NAME = '무한도사'

/** 광장(방 1001) — 기억 거부 방. */
export const PLAZA: Partial<RoomNode> = { roomId: 1001, name: '광장' }
/** 갈림길(방 3630) — 실데이터 기억된 돌이 새긴 방. */
export const CROSSROAD: Partial<RoomNode> = { roomId: 3630, name: '갈림길' }

/** OCNAME이 켜진 검 — 명명 가능. */
export function nameableSword(overrides: Partial<ObjectInstance> = {}): ObjectInstance {
  return makeObjectInstance({
    _id: SWORD_ID,
    name: '검',
    keys: ['검'],
    flags: flagsHex(OCNAME),
    ...overrides,
  })
}

/** OCNAME이 없는 검 — 명명 불가. */
export function plainSword(overrides: Partial<ObjectInstance> = {}): ObjectInstance {
  return makeObjectInstance({ _id: PLAIN_ID, name: '검', keys: ['검'], ...overrides })
}

/** 빈 초인의 돌(템플릿 640 모양, value 1001). */
export function blankStone(overrides: Partial<ObjectInstance> = {}): ObjectInstance {
  return makeObjectInstance({
    _id: STONE_ID,
    name: '초인의 돌',
    keys: ['초인', '돌'],
    description: '아무것도 비치지 않는다.',
    value: STONE_BLANK_VALUE,
    ...overrides,
  })
}

/** 갈림길을 기억한 돌(value 3630). */
export function rememberedStone(overrides: Partial<ObjectInstance> = {}): ObjectInstance {
  return blankStone({
    _id: MEMORY_ID,
    value: 3630,
    description: '갈림길의 광경이 어른거립니다.',
    keys: ['초인', '갈림길'],
    ...overrides,
  })
}

export type RenameCommand = Extract<ClientCommand, { type: 'item:rename' }>
export type RememberCommand = Extract<ClientCommand, { type: 'item:remember' }>

export const RENAME: RenameCommand = { type: 'item:rename', target: '검', name: '용검', id: 'r1' }
export const REMEMBER: RememberCommand = { type: 'item:remember', target: '초인', id: 'm1' }

export function setupRenameRemember(options: ItemHandlerSetupOptions = {}) {
  const base = setupItemHandler({ inventory: [nameableSword(), blankStone()], ...options })
  const { registry } = base
  const calls: string[] = []

  const register = vi.fn<LiveCharacterRegistry['register']>((entry) => {
    calls.push(`register:${entry.character._id}`)
    registry.register(entry)
  })
  const markObjectDirty = vi.fn<MarkObjectDirty>((doc) => {
    calls.push(`objectDirty:${doc._id}`)
  })
  const sendToRoom = base.sendToRoom
  sendToRoom.mockImplementation(() => {
    calls.push('sendToRoom')
  })

  const deps: RenameRememberHandlerDeps = {
    liveRegistry: { get: (id) => registry.get(id), register },
    resolveRoom: base.deps.resolveRoom,
    now: base.deps.now,
    logger: base.deps.logger,
    resolveCharacterName: base.deps.resolveCharacterName,
    resolveActorFlags: base.deps.resolveActorFlags,
    sendToRoom,
    markObjectDirty,
  }
  const handler = createRenameRememberHandler(deps)
  /** 핸들러를 부르고 정규화한 본인 응답을 돌려준다. 응답 없음(undefined)이면 undefined. */
  const fire = (command: ClientCommand): readonly ServerEvent[] | undefined => {
    const result = handler(command, ACTOR)
    calls.push('return')
    return result === undefined ? undefined : normalizeHandlerEvents(result)
  }
  const inventory = (): readonly ObjectInstance[] => registry.get(ACTOR_ID)?.inventory ?? []
  return { ...base, deps, calls, register, markObjectDirty, sendToRoom, handler, fire, inventory }
}

export type RenameRememberHarness = ReturnType<typeof setupRenameRemember>
