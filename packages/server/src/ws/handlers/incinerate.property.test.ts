import { describe, it, expect } from 'vitest'
import fc, { type Arbitrary } from 'fast-check'
import { clientCommandSchema, type ClientCommand, type ObjectInstance } from 'shared'
import { ownedDocArb } from '../../items/itemArbitraries.testutil.js'
import { normalizeHandlerEvents } from '../router.js'
import { createIncinerateHandler } from './incinerate.js'
import { setupIncinerate } from './incinerate.testutil.js'
import { ACTOR, ACTOR_ID } from './itemHandler.testutil.js'

/**
 * 태워 핸들러 소멸 property(스펙 §3.8) — 임의 소지품·class·명령·굴림.
 *
 * - 성공: 태운 `_id`가 라이브 소지품에서 빠지고 나머지는 참조까지 그대로다. 툼스톤이 그 `_id`로 정확히 1회,
 *   금화·경험치 차이는 `{4,1}` 또는 `{100004,11}`(포화 전 범위에서만 뽑는다).
 * - 거부: 라이브 엔트리가 참조까지 그대로다(행위자가 숨어 있지 않아 은신 해제도 엔트리를 바꾸지 않는다).
 */

const inventoryArb: Arbitrary<ObjectInstance[]> = fc
  .uniqueArray(ownedDocArb, { selector: (doc) => doc._id, maxLength: 6 })
  .map((docs) =>
    docs.map((doc): ObjectInstance => ({ ...doc, owner: { type: 'character', id: ACTOR_ID } })),
  )

const classArb = fc.integer({ min: 0, max: 12 })
const goldArb = fc.integer({ min: 0, max: 1_000_000_000 })
const rollArb = fc.integer({ min: 1, max: 100 })
const clockArb = fc.integer({ min: 0, max: 2_000_000_000 })
const ordinalArb = fc.option(fc.integer({ min: 1, max: 3 }), { nil: undefined })

/** 스키마를 통과한 명령만 남긴다 — 선택 필드가 `undefined`면 키를 뺀다. */
function parsed(raw: Record<string, unknown>): ClientCommand | undefined {
  const clean = Object.fromEntries(Object.entries(raw).filter(([, v]) => v !== undefined))
  const result = clientCommandSchema.safeParse(clean)
  return result.success ? result.data : undefined
}

/** 지목 — 소지품 이름(또는 접두) 하나, 아니면 임의 문자열. */
function targetArb(inventory: readonly ObjectInstance[]): Arbitrary<string> {
  const names = inventory.map((doc) => doc.name).filter((name) => name.length > 0)
  const any = fc.string({ minLength: 1, maxLength: 6 })
  return names.length === 0
    ? any
    : fc.oneof(
        fc.constantFrom(...names),
        fc.constantFrom(...names).map((n) => n.slice(0, 1)),
        any,
      )
}

const scenarioArb = inventoryArb.chain((inventory) =>
  fc.record({
    inventory: fc.constant(inventory),
    actorClass: classArb,
    gold: goldArb,
    experience: goldArb,
    roll: rollArb,
    clock: clockArb,
    target: targetArb(inventory),
    ordinal: ordinalArb,
  }),
)

describe('createIncinerateHandler — 소멸 property', () => {
  it('성공이면 그 _id만 빠지고 툼스톤 1회·보상 차이가 정해진 두 값 중 하나, 거부면 엔트리가 참조까지 그대로다', () => {
    fc.assert(
      fc.property(scenarioArb, (s) => {
        const command = parsed({ type: 'item:incinerate', target: s.target, ordinal: s.ordinal })
        if (command === undefined) return
        const h = setupIncinerate({
          inventory: s.inventory,
          character: { class: s.actorClass, gold: s.gold, experience: s.experience },
          rng: () => s.roll,
          wallClockSec: s.clock,
        })
        const before = h.registry.get(ACTOR_ID)
        if (before === undefined) throw new Error('행위자 미등록')

        const events = normalizeHandlerEvents(createIncinerateHandler(h.deps)(command, ACTOR))
        const after = h.registry.get(ACTOR_ID)
        if (after === undefined) throw new Error('행위자 미등록')

        const first = events[0]
        if (first?.type !== 'inventory:removed') {
          expect(events).toMatchObject([{ type: 'error', code: 'rule_rejected' }])
          expect(after).toBe(before)
          expect(h.markObjectDeleted).not.toHaveBeenCalled()
          expect(h.markCharacterDirty).not.toHaveBeenCalled()
          return
        }

        const [removedId] = first.ids
        expect(first.ids).toHaveLength(1)
        expect(after.inventory.some((doc) => doc._id === removedId)).toBe(false)
        const kept = before.inventory.filter((doc) => doc._id !== removedId)
        expect(after.inventory).toHaveLength(kept.length)
        after.inventory.forEach((doc, i) => expect(doc).toBe(kept[i]))
        expect(h.markObjectDeleted.mock.calls).toEqual([[removedId]])

        const diff = [
          after.character.gold - before.character.gold,
          after.character.experience - before.character.experience,
        ]
        expect([
          [4, 1],
          [100004, 11],
        ]).toContainEqual(diff)
        const jackpot = (s.clock + s.roll) % 250 === 9
        expect(diff).toEqual(jackpot ? [100004, 11] : [4, 1])
      }),
    )
  })
})
