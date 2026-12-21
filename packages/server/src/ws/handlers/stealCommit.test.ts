import { describe, it, expect } from 'vitest'
import {
  serverEventSchema,
  type CreatureInstance,
  type ItemInstance,
  type ObjectInstance,
  type ServerEvent,
} from 'shared'
import { insertByInventoryOrder } from '../../items/inventoryOrder.js'
import { makeObjectInstance } from '../../items/objectFixtures.testutil.js'
import { OHIDDN } from '../../world/hexFlags.js'
import type { LiveCharacter } from '../../world/liveCharacterRegistry.js'
import { RNOKIL } from '../../world/moveGates.js'
import { flagsHex, makeItem, roomFlags } from '../../world/roomFixtures.testutil.js'
import { toInventoryItemView } from '../inventoryView.js'
import { normalizeHandlerEvents } from '../router.js'
import { makeErrorEvent } from '../serverEvent.js'
import {
  ACTOR_ID,
  ACTOR_REF,
  CORRELATION_ID,
  CREATURE_NAME,
  OBSERVER_ID,
  SEER_ID,
  SKILL_LEAD,
  VICTIM_ID,
  VICTIM_NAME,
  invisible,
  makeDrunk,
  setupPeekSteal,
  type PeekStealSetupOptions,
} from './peekSteal.testutil.js'
import {
  commitStealFailure,
  commitStealFromCreature,
  commitStealFromPlayer,
  type StealCommitBase,
  type StealVictim,
} from './stealCommit.js'

/**
 * 훔쳐 성공·실패 처리(기준 문서 처리·영속 순서, command6.c:854-880) — 판정은 Story 5 핸들러가 끝내고 넘긴다고 보고, 이 함수들의
 * 상태 변경·응답·통지만 고정한다. 마킹 순서는 실 `DirtyTracker`로 `stealMarkOrder.test.ts`가 본다.
 */

const SWORD = makeObjectInstance({ _id: 'obj-sword', name: '장검', owner: victimOwner() })
const APPLE = makeObjectInstance({ _id: 'obj-apple', name: '사과', owner: victimOwner() })
const INTERNAL = makeErrorEvent('internal', '물건을 훔치지 못했습니다', CORRELATION_ID)
const STOLEN_TYPES = ['world:unveiled', 'world:stole', 'inventory:added']

function victimOwner(): ObjectInstance['owner'] {
  return { type: 'character', id: VICTIM_ID }
}

const stole = (
  outcome: 'stolen' | 'failed',
  victimKind: StealVictim['kind'],
  itemName: string,
): ServerEvent => ({ type: 'world:stole', outcome, victimKind, itemName })
const observed = (victimName: string, victimKind: StealVictim['kind']): ServerEvent => ({
  type: 'world:stealObserved',
  actor: ACTOR_REF,
  victimName,
  victimKind,
})

/** 응답을 배열로 펴고 모든 이벤트가 와이어 스키마를 통과하는지 본다. */
function events(result: ServerEvent | readonly ServerEvent[]): ServerEvent[] {
  const list = [...normalizeHandlerEvents(result)]
  for (const event of list) expect(serverEventSchema.safeParse(event).success).toBe(true)
  return list
}

function setup(options: PeekStealSetupOptions = {}) {
  const h = setupPeekSteal({ victimInventory: [SWORD, APPLE], ...options })
  const live = (id: string): LiveCharacter => {
    const entry = h.liveOf(id)
    if (entry === undefined) throw new Error(`라이브 엔트리 없음: ${id}`)
    return entry
  }
  const base = (lead: readonly ServerEvent[]): StealCommitBase => ({
    room: h.room,
    thief: live(ACTOR_ID),
    lead,
    correlationId: CORRELATION_ID,
  })
  const fromCreature = (
    creature: CreatureInstance,
    item?: ItemInstance,
    lead: ServerEvent[] = [],
  ) =>
    events(
      commitStealFromCreature(h.deps, {
        ...base(lead),
        creature,
        item: item ?? (creature.inventory[0] as ItemInstance),
      }),
    )
  const fromPlayer = (object: ObjectInstance, lead: ServerEvent[] = []) =>
    events(commitStealFromPlayer(h.deps, { ...base(lead), victim: live(VICTIM_ID), object }))
  const failOn = (victim: StealVictim, itemName: string, lead: ServerEvent[] = []) =>
    events(commitStealFailure(h.deps, { ...base(lead), victim, itemName }))
  const player = (): StealVictim => ({ kind: 'player', live: live(VICTIM_ID) })
  return { ...h, live, fromCreature, fromPlayer, failOn, player }
}

const heavyInventory = (): ObjectInstance[] =>
  Array.from({ length: 60 }, (_, i) =>
    makeObjectInstance({ _id: `obj-heavy-${String(i).padStart(2, '0')}`, weight: 99 }),
  )

describe('commitStealFromCreature — 몬스터 소지품 성공(M)', () => {
  it('새 _id 소유 문서를 행위자 인벤 순서 위치에 넣고 몬스터 배열에서 그 인스턴스만 뺀다', () => {
    const soju = makeItem('it-1', '소주', flagsHex(OHIDDN))
    const bread = makeItem('it-2', '빵')
    const creature = makeDrunk({ inventory: [soju, bread] })
    const actorInventory = [makeObjectInstance({ _id: 'obj-a', name: '가방' })]
    const h = setup({ creatures: [creature], actorInventory })
    const thief = h.live(ACTOR_ID)
    const inventoryRef = creature.inventory

    const result = h.fromCreature(creature, soju)

    expect(h.newObjectId).toHaveBeenCalledTimes(1)
    const doc = h.markObjectDirty.mock.calls[0]?.[0] as ObjectInstance
    expect(doc).toMatchObject({ _id: 'new-obj-1', owner: { type: 'character', id: ACTOR_ID } })
    // 훔치기 전이는 항등이다 — 줍기 전이였다면 OHIDDN이 지워진다.
    expect(doc.flags).toBe(soju.flags)
    expect(creature.inventory).toBe(inventoryRef)
    expect(creature.inventory).toEqual([bread])
    const expected = insertByInventoryOrder(thief.inventory, doc)
    expect(h.live(ACTOR_ID).inventory).toEqual(expected.inventory)
    expect(result).toEqual([
      stole('stolen', 'creature', '소주'),
      { type: 'inventory:added', item: toInventoryItemView(doc), index: expected.index },
    ])
    expect(h.calls).toEqual([`register:${ACTOR_ID}`, 'objectDirty:new-obj-1'])
  })

  it('선두가 있으면 응답 맨 앞에 붙인다', () => {
    const creature = makeDrunk()
    const h = setup({ creatures: [creature] })

    const result = h.fromCreature(creature, undefined, [SKILL_LEAD])

    expect(result.map((event) => event.type)).toEqual(STOLEN_TYPES)
    expect(result[0]).toEqual(SKILL_LEAD)
  })

  it('변환 실패(내용물이 저장 스키마 밖)면 로그 1회와 error{internal}, 상태·마킹 그대로', () => {
    const inner = makeItem('it-1:0', '괴물', undefined, [], { type: 99 })
    const broken = makeItem('it-1', '상자', undefined, [inner])
    const creature = makeDrunk({ inventory: [broken] })
    const h = setup({ creatures: [creature] })
    const thief = h.live(ACTOR_ID)

    expect(h.fromCreature(creature, broken, [SKILL_LEAD])).toEqual([SKILL_LEAD, INTERNAL])
    expect(h.logger.error).toHaveBeenCalledTimes(1)
    expect(creature.inventory).toEqual([broken])
    expect(h.live(ACTOR_ID)).toBe(thief)
    expect(h.register).not.toHaveBeenCalled()
    expect(h.markObjectDirty).not.toHaveBeenCalled()
  })

  it('몬스터 소지품에 그 인스턴스가 없으면 error{internal}이고 상태가 그대로다', () => {
    const creature = makeDrunk()
    const h = setup({ creatures: [creature] })

    expect(h.fromCreature(creature, makeItem('it-9', '소주'))).toEqual([INTERNAL])
    expect(creature.inventory).toHaveLength(1)
    expect(h.register).not.toHaveBeenCalled()
    expect(h.markObjectDirty).not.toHaveBeenCalled()
  })

  it('무게·개수 한도를 넘은 행위자도 훔친다(한도 검사 없음, PS8)', () => {
    const rock = makeItem('it-1', '바위', undefined, [], { weight: 999 })
    const creature = makeDrunk({ inventory: [rock] })
    const h = setup({ creatures: [creature], actorInventory: heavyInventory() })

    expect(h.fromCreature(creature)[0]).toEqual(stole('stolen', 'creature', '바위'))
    expect(h.live(ACTOR_ID).inventory).toHaveLength(61)
  })
})

describe('commitStealFromPlayer — 사람 소지품 성공(P)', () => {
  it('owner를 행위자로 바꾼 문서로 대상 → 행위자 순으로 교체하고 마킹 1회', () => {
    const h = setup({ actorInventory: [makeObjectInstance({ _id: 'obj-z', name: '활' })] })
    const thief = h.live(ACTOR_ID)

    const result = h.fromPlayer(SWORD)

    const doc: ObjectInstance = { ...SWORD, owner: { type: 'character', id: ACTOR_ID } }
    expect(h.markObjectDirty).toHaveBeenCalledTimes(1)
    expect(h.markObjectDirty).toHaveBeenCalledWith(doc)
    expect(h.calls).toEqual([
      `register:${VICTIM_ID}`,
      `register:${ACTOR_ID}`,
      'objectDirty:obj-sword',
    ])
    expect(h.live(VICTIM_ID).inventory).toEqual([APPLE])
    const expected = insertByInventoryOrder(thief.inventory, doc)
    expect(h.live(ACTOR_ID).inventory).toEqual(expected.inventory)
    expect(result).toEqual([
      stole('stolen', 'player', '장검'),
      { type: 'inventory:added', item: toInventoryItemView(doc), index: expected.index },
    ])
    // 대상에게는 소지품 델타만 간다(문구 없음).
    expect(h.sendToCharacter.mock.calls).toEqual([
      [VICTIM_ID, { type: 'inventory:removed', ids: ['obj-sword'] }],
    ])
  })

  it('선두가 있으면 응답 맨 앞에 붙인다', () => {
    const h = setup()

    expect(h.fromPlayer(SWORD, [SKILL_LEAD]).map((event) => event.type)).toEqual(STOLEN_TYPES)
  })

  it('대상 송신이 던져도 응답은 나가고 로그만 남는다', () => {
    const h = setup({
      sendToCharacterImpl: () => {
        throw new Error('소켓 끊김')
      },
    })

    expect(h.fromPlayer(SWORD)[0]).toEqual(stole('stolen', 'player', '장검'))
    expect(h.logger.error).toHaveBeenCalledTimes(1)
  })

  it('교체 문서가 저장 스키마를 통과하지 못하면 error{internal}이고 두 엔트리 참조가 그대로다', () => {
    const bad = { ...SWORD, _id: 'obj-bad', type: 99 } as ObjectInstance
    const h = setup({ victimInventory: [bad] })
    const thief = h.live(ACTOR_ID)
    const victim = h.live(VICTIM_ID)

    expect(h.fromPlayer(bad, [SKILL_LEAD])).toEqual([SKILL_LEAD, INTERNAL])
    expect(h.live(ACTOR_ID)).toBe(thief)
    expect(h.live(VICTIM_ID)).toBe(victim)
    expect(h.markObjectDirty).not.toHaveBeenCalled()
    expect(h.sendToCharacter).not.toHaveBeenCalled()
  })

  it('대상 소지품에 그 물건이 없으면 error{internal}이고 엔트리·마킹이 그대로다', () => {
    const h = setup({ victimInventory: [] })
    expect(h.fromPlayer(SWORD)).toEqual([INTERNAL])
    expect(h.register).not.toHaveBeenCalled()
    expect(h.markObjectDirty).not.toHaveBeenCalled()
  })

  it('무게·개수 한도를 넘은 행위자도 훔친다(한도 검사 없음, PS8)', () => {
    const h = setup({ actorInventory: heavyInventory() })

    expect(h.fromPlayer(SWORD)[0]).toEqual(stole('stolen', 'player', '장검'))
    expect(h.live(ACTOR_ID).inventory).toHaveLength(61)
  })

  it('성향·경험치·LT_PLYKL을 바꾸지 않고 추가 굴림·은신/투명 해제가 없다(PS8)', () => {
    const h = setup()
    const before = { thief: h.live(ACTOR_ID).character, victim: h.live(VICTIM_ID).character }

    h.fromPlayer(SWORD)

    expect(h.live(ACTOR_ID).character).toBe(before.thief)
    expect(h.live(VICTIM_ID).character).toBe(before.victim)
    expect(h.rng).not.toHaveBeenCalled()
    expect(h.releaseStealth).not.toHaveBeenCalled()
    expect(h.releaseInvisibility).not.toHaveBeenCalled()
  })
})

describe('commitStealFailure — 실패(S18)', () => {
  it('몬스터: 적대 목록 끝에 행위자를 더하고 관찰자 전원에게 알린다', () => {
    const creature = makeDrunk({ enemies: ['char-9'] })
    const h = setup({ creatures: [creature] })
    const inventoryRef = creature.inventory

    const result = h.failOn({ kind: 'creature', creature }, '소주', [SKILL_LEAD])

    expect(result).toEqual([SKILL_LEAD, stole('failed', 'creature', '소주')])
    expect(creature.enemies).toEqual(['char-9', ACTOR_ID])
    expect(creature.inventory).toBe(inventoryRef)
    expect(creature.inventory).toHaveLength(1)
    // 몬스터 대상이면 방의 사람(VICTIM_ID 포함) 모두 관찰자다.
    for (const id of [OBSERVER_ID, SEER_ID, VICTIM_ID]) {
      expect(h.receivedBy(id)).toEqual([observed(CREATURE_NAME, 'creature')])
    }
    expect(h.receivedBy(ACTOR_ID)).toEqual([])
  })

  it('몬스터: 방이 RNOKIL이어도 적대를 등록한다(PS11)', () => {
    const creature = makeDrunk()
    const h = setup({ creatures: [creature], roomFlags: roomFlags(RNOKIL) })

    h.failOn({ kind: 'creature', creature }, '소주')

    expect(creature.enemies).toEqual([ACTOR_ID])
  })

  it('사람: 대상에게 stealNoticed, 관찰자에게 stealObserved(대상 제외), 적대 등록 없음', () => {
    const creature = makeDrunk()
    const h = setup({ creatures: [creature] })

    expect(h.failOn(h.player(), '장검')).toEqual([stole('failed', 'player', '장검')])
    expect(h.receivedBy(VICTIM_ID)).toEqual([
      { type: 'world:stealNoticed', actor: ACTOR_REF, itemName: '장검' },
    ])
    expect(h.receivedBy(OBSERVER_ID)).toEqual([observed(VICTIM_NAME, 'player')])
    expect(h.receivedBy(SEER_ID)).toEqual([observed(VICTIM_NAME, 'player')])
    expect(h.receivedBy(ACTOR_ID)).toEqual([])
    expect(creature.enemies).toEqual([])
  })

  it('사람: 투명한 대상이면 투명 감지가 없는 관찰자는 생략한다(subjectIds)', () => {
    const h = setup({ victim: invisible })

    h.failOn(h.player(), '장검')

    expect(h.receivedBy(OBSERVER_ID)).toEqual([])
    expect(h.receivedBy(SEER_ID)).toHaveLength(1)
  })

  it('사람: 대상 송신이 던져도 관찰자 통지와 응답은 나간다', () => {
    const h = setup({
      sendToCharacterImpl: (to) => {
        if (to === VICTIM_ID) throw new Error('소켓 끊김')
      },
    })

    expect(h.failOn(h.player(), '장검')).toEqual([stole('failed', 'player', '장검')])
    expect(h.receivedBy(OBSERVER_ID)).toHaveLength(1)
    expect(h.logger.error).toHaveBeenCalled()
  })

  it('실패는 라이브 엔트리·소지품·마킹을 바꾸지 않는다', () => {
    const h = setup()
    const thief = h.live(ACTOR_ID)
    const victim = h.live(VICTIM_ID)

    h.failOn({ kind: 'player', live: victim }, '장검')

    expect(h.live(ACTOR_ID)).toBe(thief)
    expect(h.live(VICTIM_ID)).toBe(victim)
    expect(h.register).not.toHaveBeenCalled()
    expect(h.markObjectDirty).not.toHaveBeenCalled()
    expect(h.rng).not.toHaveBeenCalled()
  })
})
