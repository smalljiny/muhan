import { expect } from 'vitest'
import {
  serverEventSchema,
  type Character,
  type ItemInstance,
  type ObjectInstance,
  type RoomNode,
  type ServerEvent,
} from 'shared'
import type { CombatRng } from '../../combat/dice.js'
import { makeObjectInstance } from '../../items/objectFixtures.testutil.js'
import { MISC } from '../../items/taxonomy.js'
import { makeCharacter } from '../../world/characterFixtures.testutil.js'
import type { LiveCharacter } from '../../world/liveCharacterRegistry.js'
import { makeItem, makeRoom, NO_FLAGS, roomFlags } from '../../world/roomFixtures.testutil.js'
import type { ShopHandlerDeps } from '../shopDeps.js'
import { actor, eventsOf, liveOf, setupItemUse, type ItemUseHarness } from './itemUse.testutil.js'
import { createShopHandler, type ShopCommand } from './shopCommand.js'

/**
 * 상점 명령 핸들러 테스트 공용 하네스(test-only).
 *
 * 아이템 사용 하네스(실 라이브 레지스트리·은신 해제 헬퍼 spy·실 방 송신기)에 상점 방 flags, 창고 방(`roomId + 1`,
 * `resolveRoomById`가 돌려주는 실 `RoomNode`), 새 문서 id 생성기를 더한다. 테스트 파일은
 * `../../character/flags.js` 부분 mock을 선언해야 한다(시전 하네스가 `composeCharacterFlags` 계수를 비운다).
 */

export { actor }

export const OBSERVER = 'char-2'
export const ACTOR_NAME = '무한도사'
export const HIDDEN_UNTIL = 10_000
export const NEW_OBJECT_ID = '650000000000000000000bbb'
export const SWORD_ID = '650000000000000000000ddd'
/** 이름이 같은 둘째 물건의 id. */
export const SECOND_ID = '650000000000000000000dde'

export interface ShopSetupOptions {
  /** 상점 방 flags 비트(RSHOPP·RPAWNS·RREPAI). */
  readonly roomBits?: readonly number[]
  /** 창고 방 바닥 물건. `null`이면 창고 방이 없다. 생략하면 빈 창고 방이 있다. */
  readonly stock?: readonly ItemInstance[] | null
  readonly inventory?: readonly ObjectInstance[]
  readonly character?: Partial<Character>
  readonly hidden?: boolean
  readonly rng?: CombatRng
  /** 캐릭터별 합성 flags(관찰 통지의 투명 판정). */
  readonly flags?: Readonly<Record<string, string>>
}

export interface ShopHarness extends ItemUseHarness {
  readonly shopDeps: ShopHandlerDeps
  /** 창고 방 — `resolveRoomById(room.roomId + 1)`이 돌려주는 실 노드. 없으면 `undefined`. */
  readonly stockRoom: RoomNode | undefined
  readonly run: (command: Partial<ShopCommand>) => ServerEvent[]
  readonly live: () => LiveCharacter
  /** 한 수신자가 받은 shop:observed. */
  readonly observedBy: (characterId: string) => ServerEvent[]
}

export function setupShop(options: ShopSetupOptions = {}): ShopHarness {
  const h = setupItemUse({
    character: {
      ...(options.hidden === true ? { hidden: { until: HIDDEN_UNTIL } } : {}),
      ...options.character,
    },
    inventory: options.inventory ?? [],
    others: [makeCharacter({ _id: OBSERVER, name: '구경꾼' })],
    rng: options.rng,
  })
  h.room.flags = roomFlags(...(options.roomBits ?? []))
  const stockRoom =
    options.stock === null
      ? undefined
      : makeRoom({ roomId: h.room.roomId + 1, name: '창고', items: [...(options.stock ?? [])] })
  const flags = options.flags ?? {}
  const shopDeps: ShopHandlerDeps = {
    ...h.itemDeps,
    markCharacterDirtyRelocating: h.markCharacterDirtyRelocating,
    resolveActorFlags: (id) => flags[id] ?? '',
    newObjectId: () => NEW_OBJECT_ID,
    resolveRoomById: (roomId) => (roomId === stockRoom?.roomId ? stockRoom : undefined),
  }
  const handler = createShopHandler(shopDeps)
  return {
    ...h,
    shopDeps,
    stockRoom,
    run: (command) => {
      const result = handler({ type: 'item:shop', action: 'list', id: 's1', ...command }, actor)
      if (result === undefined) throw new Error('item:shop 핸들러가 undefined를 돌려줬다')
      const events = [...eventsOf(result)]
      for (const event of events) expect(serverEventSchema.safeParse(event).success).toBe(true)
      return events
    },
    live: () => liveOf(h),
    observedBy: (characterId) =>
      h.sendToCharacter.mock.calls
        .filter(([id, event]) => id === characterId && event.type === 'shop:observed')
        .map(([, event]) => event),
  }
}

/** 창고 바닥 물건 — 기본은 값 100·무게 5인 방어구 '장검'. */
export function stockItem(
  instanceId: string,
  name: string,
  overrides: Partial<ItemInstance> = {},
  contains: ItemInstance[] = [],
): ItemInstance {
  return makeItem(instanceId, name, NO_FLAGS, contains, {
    type: 5,
    value: 100,
    weight: 5,
    keys: [name],
    ...overrides,
  })
}

/** 소지품 물건 — 기본은 값 400·미착용 잡화(MISC) '장검'. 팔아 low-quality(무기·방어구 내구도)를 피한다. */
export function ownedItem(overrides: Partial<ObjectInstance> = {}): ObjectInstance {
  return makeObjectInstance({
    _id: SWORD_ID,
    name: '장검',
    keys: ['장검', '검'],
    type: MISC,
    value: 400,
    ...overrides,
  })
}

/** 규칙 거부 이벤트. */
export function ruleError(message: string): ServerEvent {
  return { type: 'error', code: 'rule_rejected', message, correlationId: 's1' }
}
