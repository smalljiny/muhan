import { describe, it, expect } from 'vitest'
import fc, { type Arbitrary } from 'fast-check'
import {
  clientCommandSchema,
  serverEventSchema,
  type ClientCommand,
  type ObjectInstance,
} from 'shared'
import { ownedDocArb } from '../../items/itemArbitraries.testutil.js'
import { OCNAME, ONAMED, STONE_BLANK_VALUE } from '../../items/renameRemember.js'
import { F_CLR, F_ISSET, F_SET, OINVIS } from '../../world/hexFlags.js'
import { ACTOR_ID, OBSERVER_ID, SEER_ID, receivedBy } from './itemHandler.testutil.js'
import { setupRenameRemember } from './renameRemember.testutil.js'

/**
 * 명명·기억 핸들러 변경 범위 property(스펙 §3.10) — 임의 소지품(OCNAME·value 임의)·지목·이름·방 번호.
 *
 * - 성공: 대상 문서 하나만 바뀌고(명명: `name`과 비트 43·47만, 기억: `value`·`description`·`keys[1]`만) 다른
 *   문서는 참조까지 같으며 `markObjectDirty`가 그 문서로 1회다.
 * - 거부·무응답: register·마킹·방 전송 0회이고 라이브 엔트리가 참조까지 그대로다.
 * - 본인 응답과 관찰자 이벤트는 모두 `serverEventSchema`를 통과한다.
 */

/**
 * 행위자 소유 소지품 — OCNAME을 임의로 켜고 값을 빈 돌(1001)로 자주 맞춘다. 착용은 넷 중 하나, 투명(OINVIS)은
 * 끄고 첫 별칭이 있게 해 지목이 자주 맞도록 한다.
 */
const inventoryArb: Arbitrary<ObjectInstance[]> = fc.uniqueArray(
  fc
    .tuple(ownedDocArb, fc.boolean(), fc.boolean(), fc.nat(3), fc.constantFrom('검', '돌', '초인'))
    .map(([doc, nameable, blank, wear, key]): ObjectInstance => {
      const flags = F_CLR(doc.flags, OINVIS)
      return {
        ...doc,
        owner: { type: 'character', id: ACTOR_ID },
        equipped: wear === 0,
        flags: nameable ? F_SET(flags, OCNAME) : flags,
        value: blank ? STONE_BLANK_VALUE : doc.value,
        keys: [key, ...doc.keys.slice(1)],
      }
    }),
  { selector: (doc) => doc._id, minLength: 1, maxLength: 5 },
)

/** 지목 — 견본 별칭을 자주, 그 밖에 소지품 별칭·이름과 그 접두, 임의 문자열. */
function targetArb(inventory: readonly ObjectInstance[]): Arbitrary<string> {
  const words = inventory
    .flatMap((doc) => [doc.name, ...doc.keys])
    .filter((word) => word.length > 0)
  const any = fc.string({ minLength: 1, maxLength: 6 })
  return words.length === 0
    ? any
    : fc.oneof(
        { arbitrary: fc.constantFrom('검', '돌', '초인'), weight: 4 },
        { arbitrary: fc.constantFrom(...words), weight: 2 },
        { arbitrary: fc.constantFrom(...words).map((w) => w.slice(0, 1)), weight: 1 },
        { arbitrary: any, weight: 1 },
      )
}

const scenarioArb = inventoryArb.chain((inventory) =>
  fc.record({
    inventory: fc.constant(inventory),
    kind: fc.constantFrom('item:rename' as const, 'item:remember' as const),
    target: targetArb(inventory),
    ordinal: fc.option(fc.integer({ min: 1, max: 2 }), { nil: undefined, freq: 2 }),
    name: fc.oneof(fc.constant(''), fc.string({ maxLength: 10 })),
    roomId: fc.oneof(fc.constantFrom(1001, 3630), fc.integer({ min: 1, max: 20000 })),
    roomName: fc.string({ minLength: 1, maxLength: 20 }),
  }),
)

/** 스키마를 통과한 명령만 남긴다 — 선택 필드가 `undefined`면 키를 뺀다. */
function parsed(raw: Record<string, unknown>): ClientCommand | undefined {
  const clean = Object.fromEntries(Object.entries(raw).filter(([, v]) => v !== undefined))
  const result = clientCommandSchema.safeParse(clean)
  return result.success ? result.data : undefined
}

/** 명명 — 이름과 비트 43·47 밖은 그대로다. */
function expectRenamed(before: ObjectInstance, after: ObjectInstance, name: string): void {
  const { name: _n0, flags: f0, ...rest0 } = before
  const { name: n1, flags: f1, ...rest1 } = after
  void _n0
  expect(rest1).toEqual(rest0)
  expect(n1).toBe(name)
  expect(F_ISSET(f1, OCNAME)).toBe(false)
  expect(F_ISSET(f1, ONAMED)).toBe(true)
  // 비트 43·47을 뺀 나머지는 그대로다.
  expect(F_CLR(F_CLR(f1, OCNAME), ONAMED)).toBe(F_CLR(F_CLR(f0, OCNAME), ONAMED))
}

/** 기억 — `value`·`description`·`keys[1]` 밖은 그대로다. */
function expectRemembered(
  before: ObjectInstance,
  after: ObjectInstance,
  room: { readonly roomId: number; readonly roomName: string },
): void {
  const { value: _v0, description: _d0, keys: k0, ...rest0 } = before
  const { value: v1, keys: k1, description: d1, ...rest1 } = after
  void [_v0, _d0]
  expect(rest1).toEqual(rest0)
  expect(v1).toBe(room.roomId)
  expect(d1).toBe(`${room.roomName}의 광경이 어른거립니다.`)
  expect(k1[0]).toBe(k0[0] ?? '')
  expect(k1[1]).toBe(room.roomName)
  expect(k1.slice(2)).toEqual(k0.slice(2))
}

describe('createRenameRememberHandler — 변경 범위 property', () => {
  it('성공이면 대상 문서 하나만 정해진 필드가 바뀌고 마킹 1회, 거부·무응답이면 부작용이 없다', () => {
    fc.assert(
      fc.property(scenarioArb, (s) => {
        const command = parsed({
          type: s.kind,
          target: s.target,
          ordinal: s.ordinal,
          ...(s.kind === 'item:rename' && { name: s.name }),
        })
        if (command === undefined) return
        const h = setupRenameRemember({
          inventory: s.inventory,
          room: { roomId: s.roomId, name: s.roomName },
        })
        const before = h.registry.get(ACTOR_ID)
        if (before === undefined) throw new Error('행위자 미등록')

        const events = h.fire(command) ?? []
        const after = h.registry.get(ACTOR_ID)
        if (after === undefined) throw new Error('행위자 미등록')

        for (const event of events) expect(serverEventSchema.safeParse(event).success).toBe(true)
        for (const id of [OBSERVER_ID, SEER_ID]) {
          for (const event of receivedBy(h.sendToRoom, id)) {
            expect(serverEventSchema.safeParse(event).success).toBe(true)
          }
        }

        if (events[0]?.type !== 'inventory:updated') {
          expect(after).toBe(before)
          expect(h.register).not.toHaveBeenCalled()
          expect(h.markObjectDirty).not.toHaveBeenCalled()
          expect(h.sendToRoom).not.toHaveBeenCalled()
          return
        }

        expect(after.inventory).toHaveLength(before.inventory.length)
        const changed = after.inventory.flatMap((doc, i) =>
          doc === before.inventory[i] ? [] : [i],
        )
        expect(changed).toHaveLength(1)
        const index = changed[0] ?? -1
        const was = before.inventory[index]
        const now = after.inventory[index]
        if (was === undefined || now === undefined) throw new Error('바뀐 문서 없음')
        expect(now._id).toBe(was._id)
        expect(h.markObjectDirty.mock.calls).toEqual([[now]])
        if (command.type === 'item:rename') expectRenamed(was, now, command.name)
        else expectRemembered(was, now, s)
      }),
      { numRuns: 300 },
    )
  })
})
