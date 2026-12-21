import { describe, it, expect } from 'vitest'
import fc, { type Arbitrary } from 'fast-check'
import { clientCommandSchema, type ClientCommand, type ObjectInstance } from 'shared'
import { ONSHAT } from '../../items/flags.js'
import { FORGE_RECIPES, forgeCost, isForgeClassBarred, judgeForgeRoom } from '../../items/forge.js'
import { ownedDocArb } from '../../items/itemArbitraries.testutil.js'
import { F_ISSET } from '../../world/hexFlags.js'
import { roomFlags } from '../../world/roomFixtures.testutil.js'
import {
  actorEntry,
  ANVIL_ROOM_ID,
  FORGE_ROOM_FLAGS,
  NEW_OBJECT_ID,
  runForge,
  setupForge,
} from './forge.testutil.js'
import { ACTOR_ID } from './itemHandler.testutil.js'

/**
 * 대장간 핸들러 보존 property(스펙 §3.8) — 임의 금화·직업(0~12)·방(611·1042·일반)·variant·종류·재료·담금질·
 * 유효 이름.
 *
 * - 성공: 금화 차이 = `forgeCost`, 소지품이 새 `_id` 하나만 늘고 다른 항목은 참조까지 그대로다. 새 문서의
 *   주사위·사용회수·flags·이름이 `FORGE_RECIPES`(템플릿 ndice 4·pdice 3·ONSHAT 위에 덮어쓰기)와 같다.
 * - 거부: 라이브 엔트리가 참조까지 그대로고 register·마킹이 0회다.
 * - 성공 여부는 방 게이트·금강석 직업·금화 세 조건으로 정확히 정해진다.
 */

const inventoryArb: Arbitrary<ObjectInstance[]> = fc
  .uniqueArray(
    ownedDocArb.filter((doc) => doc._id !== NEW_OBJECT_ID),
    { selector: (doc) => doc._id, maxLength: 5 },
  )
  .map((docs) =>
    docs.map((doc): ObjectInstance => ({ ...doc, owner: { type: 'character', id: ACTOR_ID } })),
  )

const roomArb = fc.constantFrom(
  { roomId: 611, flags: FORGE_ROOM_FLAGS },
  { roomId: ANVIL_ROOM_ID, flags: FORGE_ROOM_FLAGS },
  { roomId: 1, flags: roomFlags() },
)

/** 유효 이름 후보 — 한글·ASCII·겹친 공백·경계 폭(3·20). 스키마를 통과한 것만 쓴다. */
const nameArb = fc.oneof(
  fc.constantFrom('용검', '가나다라마바사아자차', 'abc', '   ', 'a  b', 'x'.repeat(20)),
  fc.string({ minLength: 3, maxLength: 20 }),
)

const scenarioArb = fc.record({
  inventory: inventoryArb,
  gold: fc.integer({ min: 0, max: 12_000_000 }),
  // 실제 직업 범위 0~12(DM) — 13 이상은 `characterStatsEvent`의 class_stats가 받지 않는다.
  actorClass: fc.integer({ min: 0, max: 12 }),
  room: roomArb,
  variant: fc.constantFrom('forge' as const, 'newforge' as const),
  kind: fc.integer({ min: 1, max: 5 }),
  material: fc.integer({ min: 1, max: 3 }),
  temper: fc.integer({ min: 1, max: 5 }),
  name: nameArb,
})

/** 스키마를 통과한 명령만 남긴다. */
function parsed(raw: Record<string, unknown>): ClientCommand | undefined {
  const result = clientCommandSchema.safeParse(raw)
  return result.success ? result.data : undefined
}

/** hex flags에서 세팅된 비트(0~63). */
function setBits(hex: string): number[] {
  return Array.from({ length: 64 }, (_, b) => b).filter((b) => F_ISSET(hex, b))
}

describe('createForgeHandler — 금화 보존·제작 필드 property', () => {
  it('성공이면 금화 차이가 합계이고 새 문서 하나만 늘며, 거부면 엔트리가 참조까지 그대로다', () => {
    fc.assert(
      fc.property(scenarioArb, (s) => {
        const command = parsed({
          type: 'forge:make',
          variant: s.variant,
          kind: s.kind,
          material: s.material,
          temper: s.temper,
          name: s.name,
          id: 'f1',
        })
        fc.pre(command?.type === 'forge:make')
        // 타입 좁히기 — fc.pre가 이미 걸렀다.
        if (command?.type !== 'forge:make') return
        const h = setupForge({
          inventory: s.inventory,
          character: { class: s.actorClass, gold: s.gold },
          room: s.room,
        })
        const before = actorEntry(h)
        const cost = forgeCost(s.variant, s.material, s.temper)
        const succeeds =
          judgeForgeRoom(s.room, s.variant).ok &&
          !(s.material === 3 && isForgeClassBarred(s.actorClass, s.variant)) &&
          s.gold >= cost

        const events = runForge(h.deps, command)
        const after = actorEntry(h)

        if (!succeeds) {
          expect(events).toMatchObject([{ type: 'error', code: 'rule_rejected' }])
          expect(after).toBe(before)
          expect(h.register).not.toHaveBeenCalled()
          expect(h.marks).toEqual([])
          return
        }

        expect(events.map((e) => e.type)).toEqual([
          'inventory:added',
          'character:stats',
          'forge:made',
        ])
        expect(before.character.gold - after.character.gold).toBe(cost)
        expect(after.inventory).toHaveLength(before.inventory.length + 1)
        const kept = after.inventory.filter((doc) => doc._id !== NEW_OBJECT_ID)
        expect(kept).toHaveLength(before.inventory.length)
        kept.forEach((doc, i) => expect(doc).toBe(before.inventory[i]))

        const doc = after.inventory.find((d) => d._id === NEW_OBJECT_ID)
        const material = FORGE_RECIPES[s.variant].materials[s.material - 1]
        const temper = FORGE_RECIPES[s.variant].tempers[s.temper - 1]
        if (doc === undefined || material === undefined || temper === undefined) {
          throw new Error('새 문서 또는 표 칸 없음')
        }
        expect(doc).toMatchObject({
          name: s.name,
          type: s.kind - 1,
          ndice: material.ndice ?? 4,
          sdice: material.sdice,
          pdice: material.pdice ?? 3,
          shotsmax: temper.shots,
          shotscur: temper.shots,
        })
        expect(setBits(doc.flags)).toEqual(
          [...new Set([ONSHAT, ...material.flags])].sort((a, b) => a - b),
        )
      }),
    )
  })
})
