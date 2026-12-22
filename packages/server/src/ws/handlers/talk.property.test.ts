import { describe, it, expect } from 'vitest'
import fc, { type Arbitrary } from 'fast-check'
import type { ObjectInstance, TalkAction } from 'shared'
import { ownedDocArb } from '../../items/itemArbitraries.testutil.js'
import { makeObjectTemplate, makeTemplateIndex } from '../../items/objectFixtures.testutil.js'
import type { ObjectTemplateIndex } from '../../items/objectTemplate.js'
import { MTALKS, MTLKAG } from '../../world/hexFlags.js'
import { flagsHex } from '../../world/roomFixtures.testutil.js'
import { ACTOR_ID } from './itemHandler.testutil.js'
import { ask, entry, mob, MOB_FILE, NEW_OBJECT_ID, setupTalk } from './talk.testutil.js'

/**
 * 대화 핸들러 property(스펙 §3.11).
 *
 * - 주기 보존: 거부면 소지품 참조가 그대로고 register·저장 표시가 0회다. 성공이면 이전 소지품에 1건만 더해지고
 *   register → 아이템 저장 표시 1회뿐이라 캐릭터 저장 표시가 없다.
 * - 적대: 몇 번을 대화해도 적 목록에 행위자는 최대 한 번이다.
 */

const inventoryArb: Arbitrary<ObjectInstance[]> = fc.uniqueArray(
  fc
    .tuple(ownedDocArb, fc.integer({ min: 0, max: 120 }))
    .filter(([doc]) => doc._id !== NEW_OBJECT_ID)
    .map(([doc, weight]): ObjectInstance => ({
      ...doc,
      name: doc.name === '' ? '이름' : doc.name,
      weight,
      contains: [],
      owner: { type: 'character', id: ACTOR_ID },
    })),
  { selector: (doc) => doc._id, maxLength: 5 },
)

const templatesArb: Arbitrary<ObjectTemplateIndex> = fc
  .uniqueArray(
    fc.record({
      objnum: fc.integer({ min: 1, max: 5 }),
      name: fc.constantFrom('열쇠', '비급', '가락지'),
      weight: fc.integer({ min: 0, max: 200 }),
      questnum: fc.constantFrom(0, 0, 0, 5),
      // 99는 저장 스키마의 type 상한을 넘는다 — 소유 문서 변환이 실패한다.
      type: fc.constantFrom(5, 5, 5, 99),
    }),
    { selector: (t) => t.objnum, minLength: 3, maxLength: 5 },
  )
  .map((list) => makeTemplateIndex(list.map((t) => makeObjectTemplate(t))))

const giveArb = fc.record({
  inventory: inventoryArb,
  templates: templatesArb,
  objectId: fc.integer({ min: 1, max: 6 }),
})

type GiveScenario = typeof giveArb extends Arbitrary<infer T> ? T : never

/** 반드시 받는 입력 — 소지품을 가볍게 하고 정상 템플릿을 둔다. */
const successArb: Arbitrary<GiveScenario> = giveArb.map((s) => ({
  ...s,
  inventory: s.inventory.map((o) => ({ ...o, weight: 0, shotscur: 0 })),
  templates: makeTemplateIndex([makeObjectTemplate({ objnum: s.objectId, name: '열쇠' })]),
}))

/** 주기를 한 번 돌려 보존 법칙을 단언하고, 받았는지를 돌려준다. */
function expectConserved({ inventory, templates, objectId }: GiveScenario): boolean {
  const corpus = new Map([[MOB_FILE, [entry('열쇠', { kind: 'give', objectId })]]])
  // 5번 임무는 이미 완료했다 — 임무 물건은 거부 갈래로 들어간다.
  const character = { completedQuests: [5] }
  const h = setupTalk({ character, inventory, templates, corpus })
  const before = h.registry.get(ACTOR_ID)
  const events = h.fire(ask('열쇠'))
  const after = h.registry.get(ACTOR_ID)
  if (before === undefined || after === undefined) throw new Error('행위자 엔트리가 없다')

  const added = events.find((e) => e.type === 'inventory:added')
  if (added === undefined) {
    expect(events).toHaveLength(1)
    expect(after).toBe(before)
    expect(h.calls).toEqual([])
    expect(h.marks).toEqual([])
    return false
  }

  expect(events).toHaveLength(2)
  // 다른 항목은 참조와 상대 순서가 그대로다.
  const kept = after.inventory.filter((o) => o._id !== NEW_OBJECT_ID)
  expect(kept).toHaveLength(before.inventory.length)
  kept.forEach((o, i) => expect(o).toBe(before.inventory[i]))
  expect(after.inventory).toHaveLength(before.inventory.length + 1)
  const ids = after.inventory.map((o) => o._id)
  expect(new Set(ids).size).toBe(ids.length)
  expect(added).toMatchObject({ item: { id: NEW_OBJECT_ID }, index: ids.indexOf(NEW_OBJECT_ID) })

  expect(after.character).toBe(before.character)
  expect(h.calls).toEqual([`register:${ACTOR_ID}`, `objectDirty:${NEW_OBJECT_ID}`])
  // marks는 캐릭터 저장 표시도 기록한다 — 아이템 1건 말고는 없어야 한다.
  expect(h.marks).toEqual([['objectDirty', NEW_OBJECT_ID]])
  return true
}

describe('createTalkHandler — 주기 보존 property', () => {
  it('임의 소지품·템플릿·무게에서 거부면 그대로, 성공이면 1건만 늘어난다', () => {
    fc.assert(
      fc.property(giveArb, (s) => {
        expectConserved(s)
      }),
    )
  })

  it('가벼운 소지품에 정상 템플릿이면 반드시 받는다', () => {
    fc.assert(
      fc.property(successArb, (s) => {
        expect(expectConserved(s)).toBe(true)
      }),
    )
  })
})

describe('createTalkHandler — 적대 property', () => {
  const actionArb = fc.constantFrom<TalkAction | null>(null, { kind: 'attack' })
  const keywordArb = fc.constantFrom(undefined, '말', '모름')

  it('임의 횟수 대화 뒤 적 목록에 행위자는 최대 한 번이다', () => {
    fc.assert(
      fc.property(
        fc.array(keywordArb, { maxLength: 8 }),
        actionArb,
        fc.subarray([MTALKS, MTLKAG]),
        fc.constantFrom([], ['다른이'], ['다른이', ACTOR_ID]),
        (keywords, action, bits, enemies) => {
          const creature = mob({ flags: flagsHex(...bits), enemies: [...enemies] })
          const corpus = new Map([[MOB_FILE, [entry('말', action)]]])
          const h = setupTalk({ creatures: [creature], corpus })

          keywords.forEach((keyword) => h.fire(ask(keyword)))

          expect(creature.enemies.filter((id) => id === ACTOR_ID).length).toBeLessThanOrEqual(1)
          expect(creature.enemies.filter((id) => id !== ACTOR_ID)).toEqual(
            enemies.filter((id) => id !== ACTOR_ID),
          )
        },
      ),
    )
  })
})
