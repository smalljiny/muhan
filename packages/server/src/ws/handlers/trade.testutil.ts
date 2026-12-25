import { vi } from 'vitest'
import type { ClientCommand, CreatureInstance, ObjectInstance, ServerEvent } from 'shared'
import {
  makeObjectInstance,
  makeObjectTemplate,
  makeTemplateIndex,
} from '../../items/objectFixtures.testutil.js'
import type { ObjectTemplateIndex } from '../../items/objectTemplate.js'
import { MTRADE } from '../../world/hexFlags.js'
import type { LiveCharacterRegistry } from '../../world/liveCharacterRegistry.js'
import { flagsHex, makeCreature } from '../../world/roomFixtures.testutil.js'
import { normalizeHandlerEvents } from '../router.js'
import type { TradeHandlerDeps } from '../tradeDeps.js'
import { ACTOR, setupItemHandler, type ItemHandlerSetupOptions } from './itemHandler.testutil.js'
import { createTradeHandler } from './trade.js'

/**
 * 교환 핸들러 테스트 공용 픽스처 — `setupItemHandler`(행위자·관찰자·감지 관찰자 방, 마킹 기록) 위에 교역 몬스터와
 * 템플릿 인덱스를 더한다.
 *
 * - `calls`는 핸들러 register와 모든 마킹을 한 배열에 시간순으로 남긴다(마킹 순서·캐릭터 마킹 없음 단언).
 * - 첫 새 문서 id는 `NEW_OBJECT_ID`다(`setupItemHandler`의 일련번호 생성기).
 */

export const TRADER_NAME = '허준'
export const ACTOR_NAME = '무한도사'
export const GINSENG_ID = '650000000000000000000aaa'
export const FANG_ID = '650000000000000000000aab'
export const NEW_OBJECT_ID = '650000000000000000000001'

/** 원하는 아이템 두 종, 보상, 임무 보상, 저장 스키마를 어기는 보상, 없는 번호. */
export const GINSENG = 201
export const FANG = 202
export const REWARD = 301
export const QUEST_REWARD = 302
export const BROKEN_REWARD = 303
export const MISSING = 999

export const TEMPLATES = makeTemplateIndex([
  makeObjectTemplate({ objnum: GINSENG, name: '산삼', keys: ['산삼', '약초'] }),
  makeObjectTemplate({ objnum: FANG, name: '이빨', keys: ['이빨'] }),
  makeObjectTemplate({ objnum: REWARD, name: '비약', keys: ['비약'], shotscur: 7, shotsmax: 9 }),
  makeObjectTemplate({ objnum: QUEST_REWARD, name: '낙석비전', questnum: 5 }),
  // 저장 스키마의 type 상한(14)을 넘는다 — 소유 문서 변환이 실패한다.
  makeObjectTemplate({ objnum: BROKEN_REWARD, name: '깨진 보상', type: 99 }),
])

/** 원하는 칸 산삼 하나와 그 짝 보상 칸. */
export function carryFor(rewardObjnum: number): number[] {
  return [GINSENG, 0, 0, 0, 0, rewardObjnum, 0, 0, 0, 0]
}

export function trader(overrides: Partial<CreatureInstance> = {}): CreatureInstance {
  return makeCreature('mon-1', TRADER_NAME, {
    flags: flagsHex(MTRADE),
    carry: carryFor(REWARD),
    ...overrides,
  })
}

export function ginseng(overrides: Partial<ObjectInstance> = {}): ObjectInstance {
  return makeObjectInstance({
    _id: GINSENG_ID,
    name: '산삼',
    keys: ['산삼', '약초'],
    shotscur: 100,
    shotsmax: 100,
    ...overrides,
  })
}

export function fang(overrides: Partial<ObjectInstance> = {}): ObjectInstance {
  return ginseng({ _id: FANG_ID, name: '이빨', keys: ['이빨'], ...overrides })
}

export const TRADE: Extract<ClientCommand, { type: 'item:trade' }> = {
  type: 'item:trade',
  target: '산삼',
  trader: TRADER_NAME,
  id: 't1',
}

export interface TradeSetupOptions extends ItemHandlerSetupOptions {
  readonly creatures?: readonly CreatureInstance[]
  readonly templates?: ObjectTemplateIndex
}

export function setupTrade(options: TradeSetupOptions = {}) {
  const base = setupItemHandler({
    inventory: [ginseng()],
    ...options,
    room: { creatures: [...(options.creatures ?? [trader()])], ...options.room },
  })
  const { registry } = base
  const calls: string[] = []
  const register = vi.fn<LiveCharacterRegistry['register']>((entry) => {
    calls.push(`register:${entry.character._id}`)
    registry.register(entry)
  })
  const markObjectDirty = vi.fn((doc: ObjectInstance) => {
    calls.push(`objectDirty:${doc._id}`)
    base.deps.markObjectDirty(doc)
  })
  const markObjectDeleted = vi.fn((id: string) => {
    calls.push(`objectDeleted:${id}`)
    base.deps.markObjectDeleted(id)
  })
  const markCharacterDirtyRelocating = vi.fn<TradeHandlerDeps['markCharacterDirtyRelocating']>(
    (id, character) => {
      calls.push(`characterRelocating:${id}`)
      base.deps.markCharacterDirtyRelocating(id, character)
    },
  )
  const now = vi.fn(base.deps.now)
  const logError = vi.fn<TradeHandlerDeps['logger']['error']>()
  const deps: TradeHandlerDeps = {
    liveRegistry: { ...registry, register },
    resolveRoom: base.deps.resolveRoom,
    now,
    sendToRoom: base.deps.sendToRoom,
    resolveCharacterName: base.deps.resolveCharacterName,
    resolveActorFlags: base.deps.resolveActorFlags,
    logger: { error: logError },
    combatRegistry: base.deps.combatRegistry,
    markObjectDirty,
    markObjectDeleted,
    markCharacterDirtyRelocating,
    newObjectId: base.deps.newObjectId,
    objectTemplates: options.templates ?? TEMPLATES,
  }
  const fire = (
    command: ClientCommand = TRADE,
    overrides: Partial<TradeHandlerDeps> = {},
  ): readonly ServerEvent[] =>
    normalizeHandlerEvents(createTradeHandler({ ...deps, ...overrides })(command, ACTOR))
  return { ...base, deps, calls, register, markObjectDirty, markObjectDeleted, now, logError, fire }
}

export function rejected(message: string): ServerEvent[] {
  return [{ type: 'error', code: 'rule_rejected', message, correlationId: 't1' }]
}
