import { vi, type Mock } from 'vitest'
import {
  SPELL_NO,
  type Character,
  type ClientCommand,
  type CreatureInstance,
  type ObjectInstance,
  type RoomNode,
  type ServerEvent,
} from 'shared'
import type { CombatRng } from '../../combat/dice.js'
import { minRollRng } from '../../combat/dice.testutil.js'
import type { CombatStateCarry } from '../../combat/assemblePlayerCombatState.js'
import { makeObjectInstance } from '../../items/objectFixtures.testutil.js'
import { POTION, SCROLL, WAND } from '../../items/taxonomy.js'
import { makeCharacter } from '../../world/characterFixtures.testutil.js'
import { makeRoom } from '../../world/roomFixtures.testutil.js'
import type { MarkObjectDeleted } from '../../save/markObjectDeleted.js'
import type { MarkObjectDirty } from '../../save/markObjectDirty.js'
import type { ItemUseDeps } from '../itemUseDeps.js'
import { createReadCooldowns, type ReadCooldowns } from '../readCooldowns.js'
import { actor } from './attack.testutil.js'
import { castSetupFor, WALL_NOW, type CastHarness } from './cast.testutil.js'
import { createDrinkHandler } from './itemUseDrink.js'
import { createReadHandler } from './itemUseRead.js'
import { createZapHandler } from './itemUseZap.js'

/**
 * 아이템 사용 명령(마셔·읽어·zap·사용) 테스트 공용 하네스(test-only).
 *
 * 시전 하네스(`castSetupFor` — 실 라이브·전투 레지스트리·원장·사망 seam·은신/투명 해제 헬퍼)에 아이템 명령 마킹
 * seam(`markObjectDirty`·`markObjectDeleted`)과 특수 물약 방 이동 seam(`relocate` — 목적지 방 해석 포함)을 더한다.
 * 마킹 호출 순서는 `marks` 한 배열에 남는다. 테스트 파일은 `../../character/flags.js` 부분 mock을 선언해야 한다
 * (시전 하네스가 `composeCharacterFlags` 계수를 비운다).
 */

export { actor }

/** 마킹 기록 — `[종류, id]`. */
export type ItemUseMark = readonly ['character' | 'objectDirty' | 'objectDeleted', string]

export interface ItemUseSetupOptions {
  readonly character?: Partial<Character>
  readonly inventory?: readonly ObjectInstance[]
  readonly others?: readonly Character[]
  readonly creatures?: readonly CreatureInstance[]
  readonly rng?: CombatRng
  readonly carry?: CombatStateCarry
  /** 특수 물약(pdice 5) 목적지 후보 방 — `resolveRoomById`가 번호로 찾는다. */
  readonly rooms?: readonly RoomNode[]
  readonly invisibilityRelease?: boolean
}

export interface ItemUseHarness extends CastHarness {
  readonly itemDeps: ItemUseDeps
  readonly drink: ReturnType<typeof createDrinkHandler>
  readonly read: ReturnType<typeof createReadHandler>
  readonly zap: ReturnType<typeof createZapHandler>
  /** 두루마리 읽기 대기 저장소(실 구현) — `itemDeps.readCooldowns`와 같은 참조다. */
  readonly readCooldowns: ReadCooldowns
  readonly marks: ItemUseMark[]
  readonly markObjectDirty: Mock<MarkObjectDirty>
  readonly markObjectDeleted: Mock<MarkObjectDeleted>
  readonly relocate: { readonly [K in keyof ItemUseRelocate]: Mock<ItemUseRelocate[K]> }
  readonly rngSpy: Mock<CombatRng>
}

type ItemUseRelocate = ItemUseDeps['relocate']

/** 기본 시전자 — 주문을 하나도 모르는 FIGHTER(아이템 경로는 습득·직업·마나 게이트가 없다). */
export function drinker(overrides: Partial<Character> = {}): Character {
  return makeCharacter({ _id: actor.characterId, name: '무한도사', mpCurrent: 5, ...overrides })
}

export function setupItemUse(options: ItemUseSetupOptions = {}): ItemUseHarness {
  const rngSpy = vi.fn<CombatRng>(options.rng ?? minRollRng)
  const h = castSetupFor(() => drinker(options.character), {
    inventory: options.inventory,
    others: options.others,
    creatures: options.creatures,
    carry: options.carry,
    rng: rngSpy,
    invisibilityRelease: options.invisibilityRelease,
    resolveCharacterName: (id) =>
      id === actor.characterId
        ? '무한도사'
        : (options.others ?? []).find((c) => c._id === id)?.name,
  })
  const marks: ItemUseMark[] = []
  h.markCharacterDirty.mockImplementation((id: string) => {
    marks.push(['character', id])
  })
  const markObjectDirty = vi.fn<MarkObjectDirty>((doc) => {
    marks.push(['objectDirty', doc._id])
  })
  const markObjectDeleted = vi.fn<MarkObjectDeleted>((id) => {
    marks.push(['objectDeleted', id])
  })
  const rooms = new Map<number, RoomNode>([[h.room.roomId, h.room]])
  for (const room of options.rooms ?? []) rooms.set(room.roomId, room)
  const relocate = {
    resolveRoom: vi.fn<ItemUseRelocate['resolveRoom']>((roomId) => rooms.get(roomId)),
    broadcastLeave: vi.fn<ItemUseRelocate['broadcastLeave']>(),
    broadcastJoin: vi.fn<ItemUseRelocate['broadcastJoin']>(),
    onRoomLeft: vi.fn<ItemUseRelocate['onRoomLeft']>(),
    onRoomEntered: vi.fn<ItemUseRelocate['onRoomEntered']>(),
  }
  const readCooldowns = createReadCooldowns()
  const itemDeps: ItemUseDeps = {
    ...h.deps,
    wallClockSec: () => WALL_NOW,
    markObjectDirty,
    markObjectDeleted,
    relocate,
    readCooldowns,
  }
  return {
    ...h,
    itemDeps,
    drink: createDrinkHandler(itemDeps),
    read: createReadHandler(itemDeps),
    zap: createZapHandler(itemDeps),
    readCooldowns,
    marks,
    markObjectDirty,
    markObjectDeleted,
    relocate,
    rngSpy,
  }
}

/** 물약 소지품 — 기본은 회복(SVIGOR) 물약, 충전 2. */
export function makePotion(overrides: Partial<ObjectInstance> = {}): ObjectInstance {
  return makeObjectInstance({
    _id: 'pot-1',
    name: '회복약',
    keys: ['회복약', '약'],
    type: POTION,
    shotsmax: 2,
    shotscur: 2,
    magicpower: SPELL_NO.SVIGOR + 1,
    ...overrides,
  })
}

/** 두루마리 소지품 — 기본은 공격(SHURTS) 두루마리, 습득 레벨(ndice) 1. */
export function makeScroll(overrides: Partial<ObjectInstance> = {}): ObjectInstance {
  return makeObjectInstance({
    _id: 'scr-1',
    name: '상처비서',
    keys: ['상처비서', '비서'],
    type: SCROLL,
    ndice: 1,
    shotsmax: 0,
    shotscur: 0,
    magicpower: SPELL_NO.SHURTS + 1,
    ...overrides,
  })
}

/** 막대 소지품 — 기본은 공격(SHURTS) 막대, 충전 2. 주사위(ndice·sdice·pdice)는 백치술 손실량에 쓰인다. */
export function makeWand(overrides: Partial<ObjectInstance> = {}): ObjectInstance {
  return makeObjectInstance({
    _id: 'wand-1',
    name: '삭풍막대',
    keys: ['삭풍막대', '막대'],
    type: WAND,
    shotsmax: 2,
    shotscur: 2,
    magicpower: SPELL_NO.SHURTS + 1,
    ...overrides,
  })
}

/** 다른 방 픽스처 — 특수 물약 목적지. */
export function makeOtherRoom(overrides: Partial<RoomNode> = {}): RoomNode {
  return makeRoom({ roomId: 1001, name: '광장', ...overrides })
}

/**
 * 핸들러 반환을 배열로 정규화한다 — 라우터 `normalizeHandlerEvents`와 같은 규칙.
 * itemUse* 파일은 라우터 모듈을 참조하지 않는다는 규칙(플랜 공통 규칙)을 테스트 보조에도 지키려고 로컬로 둔다.
 */
export function eventsOf(
  result: ServerEvent | readonly ServerEvent[] | undefined,
): readonly ServerEvent[] {
  if (result === undefined) return []
  return Array.isArray(result) ? (result as readonly ServerEvent[]) : [result as ServerEvent]
}

/** 마셔 명령 — 기본은 id 지목. */
export function drinkCommand(
  fields: { objectId?: string; target?: string; ordinal?: number } = { objectId: 'pot-1' },
): ClientCommand {
  return { type: 'item:drink', id: 'd1', ...fields }
}

/** 읽어 명령 — 기본은 두루마리 id 지목, 주문 대상 없음. */
export function readCommand(
  fields: Omit<Extract<ClientCommand, { type: 'item:read' }>, 'type' | 'id'> = {
    objectId: 'scr-1',
  },
): ClientCommand {
  return { type: 'item:read', id: 'r1', ...fields }
}

/** zap 명령 — 기본은 막대 id 지목, 주문 대상 없음. */
export function zapCommand(
  fields: Omit<Extract<ClientCommand, { type: 'item:zap' }>, 'type' | 'id'> = {
    objectId: 'wand-1',
  },
): ClientCommand {
  return { type: 'item:zap', id: 'z1', ...fields }
}

/** 이벤트 type 목록. */
export const typesOf = (events: readonly ServerEvent[]) => events.map((e) => e.type)

/** 시전자의 현재 라이브 엔트리 — 없으면 테스트를 깬다. */
export function liveOf(h: ItemUseHarness) {
  const live = h.liveRegistry.get(actor.characterId)
  if (live === undefined) throw new Error('라이브 엔트리 없음')
  return live
}

/** 마셔 명령을 실행하고 반환을 배열로 정규화한다. */
export function runDrink(h: ItemUseHarness, command = drinkCommand()): readonly ServerEvent[] {
  return eventsOf(h.drink(command, actor))
}

/** 읽어 명령을 실행하고 반환을 배열로 정규화한다. */
export function runRead(h: ItemUseHarness, command = readCommand()): readonly ServerEvent[] {
  return eventsOf(h.read(command, actor))
}

/** zap 명령을 실행하고 반환을 배열로 정규화한다. */
export function runZap(h: ItemUseHarness, command = zapCommand()): readonly ServerEvent[] {
  return eventsOf(h.zap(command, actor))
}

/** 첫 굴림(명령 단계 spell_fail)만 최소, 이후(주문 안쪽 굴림)는 최대 — 읽어·zap의 안쪽 실패를 만든다. */
export function innerFailRng(): CombatRng {
  let calls = 0
  return (min, max) => (calls++ === 0 ? min : max)
}
