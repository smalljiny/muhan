import { expect } from 'vitest'
import {
  serverEventSchema,
  type Character,
  type CreatureInstance,
  type ObjectInstance,
  type ServerEvent,
} from 'shared'
import { makeObjectTemplate, makeTemplateIndex } from '../../items/objectFixtures.testutil.js'
import type { ObjectTemplate } from '../../items/objectTemplate.js'
import { makeCharacter } from '../../world/characterFixtures.testutil.js'
import { MPURIT } from '../../world/hexFlags.js'
import type { LiveCharacter } from '../../world/liveCharacterRegistry.js'
import { flagsHex, makeCreature } from '../../world/roomFixtures.testutil.js'
import type { MerchantHandlerDeps } from '../merchantDeps.js'
import { actor, eventsOf, liveOf, setupItemUse, type ItemUseHarness } from './itemUse.testutil.js'
import { createMerchantHandler, type MerchantCommand } from './merchantCommand.js'

/**
 * 몬스터 상점 명령 핸들러 테스트 공용 하네스(test-only, `shopCommand.testutil.ts` 선례).
 *
 * 아이템 사용 하네스(실 라이브 레지스트리·실 방 송신기·마킹 기록)에 방 몬스터, 합성 아이템 템플릿 인덱스, 새 문서
 * id 생성기를 더한다. 테스트 파일은 `../../character/flags.js` 부분 mock을 선언해야 한다(시전 하네스가
 * `composeCharacterFlags` 계수를 비운다).
 */

export { actor }

export const OBSERVER = 'char-2'
export const ACTOR_NAME = '무한도사'
export const NEW_OBJECT_ID = '650000000000000000000ccc'

/** 판매 템플릿 — 단검(값 5 → 가격 10), 회복약(값 100). */
export const DAGGER = makeObjectTemplate({
  objnum: 10,
  name: '단검',
  keys: ['단검', '칼'],
  type: 1,
  value: 5,
  weight: 3,
})
export const POTION = makeObjectTemplate({
  objnum: 20,
  name: '회복약',
  keys: ['회복약', '약'],
  type: 6,
  value: 100,
  weight: 1,
})

/** 기본 판매 몬스터 — MPURIT, carry는 단검·(해석 실패 999)·회복약. */
export function seller(overrides: Partial<CreatureInstance> = {}): CreatureInstance {
  return makeCreature('crt-1', '문주', {
    flags: flagsHex(MPURIT),
    carry: [10, 999, 20, 0, 0, 0, 0, 0, 0, 0],
    ...overrides,
  })
}

export interface MerchantSetupOptions {
  readonly creatures?: readonly CreatureInstance[]
  readonly templates?: readonly ObjectTemplate[]
  readonly inventory?: readonly ObjectInstance[]
  readonly character?: Partial<Character>
  /** 캐릭터별 합성 flags(관찰 통지의 투명 판정). */
  readonly flags?: Readonly<Record<string, string>>
}

export interface MerchantHarness extends ItemUseHarness {
  readonly merchantDeps: MerchantHandlerDeps
  readonly run: (command: Partial<MerchantCommand>) => ServerEvent[]
  readonly live: () => LiveCharacter
  /** 한 수신자가 받은 merchant:observed. */
  readonly observedBy: (characterId: string) => ServerEvent[]
}

export function setupMerchant(options: MerchantSetupOptions = {}): MerchantHarness {
  const h = setupItemUse({
    character: options.character,
    inventory: options.inventory ?? [],
    others: [makeCharacter({ _id: OBSERVER, name: '구경꾼' })],
    creatures: options.creatures ?? [seller()],
  })
  const flags = options.flags ?? {}
  const merchantDeps: MerchantHandlerDeps = {
    ...h.itemDeps,
    markCharacterDirtyRelocating: h.markCharacterDirtyRelocating,
    resolveActorFlags: (id) => flags[id] ?? '',
    newObjectId: () => NEW_OBJECT_ID,
    objectTemplates: makeTemplateIndex(options.templates ?? [DAGGER, POTION]),
  }
  const handler = createMerchantHandler(merchantDeps)
  return {
    ...h,
    merchantDeps,
    run: (command) => {
      const result = handler({ type: 'item:merchant', action: 'list', id: 'm1', ...command }, actor)
      if (result === undefined) throw new Error('item:merchant 핸들러가 undefined를 돌려줬다')
      const events = [...eventsOf(result)]
      for (const event of events) expect(serverEventSchema.safeParse(event).success).toBe(true)
      return events
    },
    live: () => liveOf(h),
    observedBy: (characterId) =>
      h.sendToCharacter.mock.calls
        .filter(([id, event]) => id === characterId && event.type === 'merchant:observed')
        .map(([, event]) => event),
  }
}

/** 규칙 거부 이벤트. */
export function ruleError(message: string): ServerEvent {
  return { type: 'error', code: 'rule_rejected', message, correlationId: 'm1' }
}
