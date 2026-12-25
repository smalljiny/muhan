import { describe, it, expect, vi } from 'vitest'
import { SPELL_NO, type ObjectInstance, type ServerEvent } from 'shared'

// 굴림 결정성 — `invisibilityReleaseLiveWorld.integration.test.ts`와 같은 문서화된 예외(defaultCombatRng export만 교체).
vi.mock('../combat/dice.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../combat/dice.js')>()
  const { combatRngScript } = await import('./scriptedCombatRng.testutil.js')
  return { ...actual, defaultCombatRng: combatRngScript.rng }
})

import { combatRngScript } from './scriptedCombatRng.testutil.js'
import {
  ARENA,
  COUNTER_HIT,
  REVIVE,
  START_TICK,
  expectAllSentWireValid,
  player,
  useTrackedHarness,
  type HarnessOptions,
  type LiveWorldHarness,
} from './creatureTickLiveWorld.testutil.js'
import { createAttackHandler } from './handlers/attack.js'
import { normalizeHandlerEvents } from './router.js'
import { makeObjectInstance } from '../items/objectFixtures.testutil.js'
import { floorInstanceIdOf } from '../items/toFloorItem.js'
import { ARMOR, SHARP, WIELD_SLOT } from '../items/taxonomy.js'
import { RNOKIL } from '../world/moveGates.js'
import { roomFlags } from '../world/roomFixtures.testutil.js'
import { skipWorldNotices } from './worldNotice.testutil.js'

/**
 * 근접 공격 PvP 라이브 통합 테스트(pvp-gate-opening 스펙 §3.1·§3.5, D10·D13) — boot 순서 하네스의 프로덕션 조립
 * (`wiring.attackDeps` — `assembleCombatCommands`가 `pvp` 사망 통지 의존을 싣는다)으로 만든 공격 핸들러로
 * A(공격자)가 같은 방의 B(피해자)를 친다. C는 관찰자다. A·B는 `chaos: true`(PCHAOS)다.
 *
 * 굴림 예산: 맨손 FIGHTER 명중 1회 = 명중 rng(1,30)·피해 1d5·크리 rng(1,100) 3굴림(`COUNTER_HIT`, PUPDMG 없음 →
 * 다중공격 굴림 없음). 게이트 거부는 굴림이 없다.
 */

const A = 'char-a'
const B = 'char-b'
const C = 'char-c'
const D = 'char-d'
const A_NAME = '임꺽정'
const B_NAME = '홍길동'
const B_EXP = 5000
const LONG = START_TICK + 600

const sword: ObjectInstance = makeObjectInstance({
  _id: 'obj-sword',
  name: '장검',
  owner: { type: 'character', id: B },
  type: SHARP,
  equipped: true,
  slot: WIELD_SLOT,
  ndice: 1,
  sdice: 6,
  shotsmax: 10,
  shotscur: 10,
})
const plate: ObjectInstance = makeObjectInstance({
  _id: 'obj-plate',
  name: '갑옷',
  owner: { type: 'character', id: B },
  type: ARMOR,
  equipped: true,
  slot: 0,
  armor: 1,
})

const harness = useTrackedHarness()

/** 기본 시드 — A·B는 PCHAOS, C는 관찰자. */
const defaultSeeds = () => [
  player(A, A_NAME, ARENA, { chaos: true }),
  player(B, B_NAME, ARENA, { chaos: true, experience: B_EXP }),
  player(C, '구경꾼', ARENA),
]

/** 시드 전원을 입장시키고 송신·저장 기록을 비운다. */
async function enterArena(options: Partial<HarnessOptions> = {}): Promise<LiveWorldHarness> {
  const seeds = options.seeds ?? defaultSeeds()
  const h = harness({ ...options, seeds })
  for (const seed of seeds) await h.enter(seed._id)
  h.clearSent()
  h.markDirty.mockClear()
  return h
}

/** 굴림을 싣고 A가 B를 공격한 뒤 소비 수·잔여 0을 단언한다. */
function attackB(h: LiveWorldHarness, rolls: readonly number[]): readonly ServerEvent[] {
  combatRngScript.load([...rolls])
  const events = normalizeHandlerEvents(
    createAttackHandler(h.wiring.attackDeps)(
      { type: 'combat:attack', target: B_NAME },
      { accountId: `acct-${A}`, characterId: A },
    ),
  )
  expect(combatRngScript.consumed()).toHaveLength(rolls.length)
  expect(combatRngScript.remaining()).toBe(0)
  return events
}

const typesFor = (h: LiveWorldHarness, id: string): string[] =>
  h.eventsFor(id).map((event) => event.type)

describe('근접 공격 PvP — 프로덕션 조립 경로', () => {
  it('통과하면 A는 pvpAttacked·stats를 받고 B는 pvpReceived·stats, C는 pvpObserved를 받는다', async () => {
    const h = await enterArena()
    const hpBefore = h.state(B).hpCurrent

    const events = attackB(h, COUNTER_HIT)

    expect(events.map((e) => e.type)).toEqual(['combat:pvpAttacked', 'character:stats'])
    expect(events[0]).toMatchObject({
      target: { characterId: B, name: B_NAME },
      hit: true,
      died: false,
    })
    expect(typesFor(h, B)).toEqual(['combat:pvpReceived', 'character:stats'])
    expect(h.eventsFor(B)[0]).toMatchObject({ attacker: { characterId: A, name: A_NAME } })
    expect(typesFor(h, C)).toEqual(['combat:pvpObserved'])
    // 피해자 hp — 전투상태·라이브 문서·저장이 같은 값이다.
    const hpAfter = h.state(B).hpCurrent
    expect(hpAfter).toBeLessThan(hpBefore)
    expect(h.live(B).hpCurrent).toBe(hpAfter)
    expect(h.lastSaved(B)?.hpCurrent).toBe(hpAfter)
    expect(h.state(A).nextAttackAt).toBe(START_TICK + 1 + 3)
    expectAllSentWireValid(h)
  })

  it('안전지대(RNOKIL) 방에서는 원본 문구로 거부하고 B·C에게 아무것도 보내지 않는다', async () => {
    const h = await enterArena({ arenaFlags: roomFlags(RNOKIL) })
    const hpBefore = h.state(B).hpCurrent

    const events = attackB(h, [])

    expect(events).toEqual([
      { type: 'error', code: 'rule_rejected', message: '이 곳에서는 싸울 수 없습니다.' },
    ])
    expect(h.eventsFor(B)).toEqual([])
    expect(h.eventsFor(C)).toEqual([])
    expect(h.state(B).hpCurrent).toBe(hpBefore)
    expect(h.state(A).nextAttackAt).toBe(START_TICK + 1)
  })

  it('처치하면 소켓별 순서대로 통지하고 B는 경험치를 잃지 않고 부활 방으로 가며 장비가 바닥에 남는다', async () => {
    const h = await enterArena({
      inventories: { [B]: [sword, plate] },
      seeds: [
        player(A, A_NAME, ARENA, { chaos: true }),
        player(B, B_NAME, ARENA, { chaos: true, experience: B_EXP, hpCurrent: 1 }),
        player(C, '구경꾼', ARENA),
      ],
    })

    const events = attackB(h, COUNTER_HIT)
    skipWorldNotices(h.send)

    expect(events).toEqual([])
    expect(h.logger.error).not.toHaveBeenCalled()
    expect(typesFor(h, A)).toEqual([
      'combat:pvpAttacked',
      'character:stats',
      'world:presence',
      'world:room',
    ])
    expect(h.eventsFor(A)[0]).toMatchObject({ died: true })
    expect(typesFor(h, B)).toEqual([
      'combat:pvpReceived',
      'world:room',
      'inventory:snapshot',
      'character:stats',
    ])
    expect(h.eventsFor(B)[0]).toMatchObject({ died: true })
    expect(h.eventsFor(B)[1]).toMatchObject({ roomId: REVIVE })
    expect(h.eventsFor(B)[2]).toMatchObject({ reason: 'death' })
    expect(typesFor(h, C)).toEqual(['combat:pvpObserved', 'world:presence', 'world:room'])
    expect(h.eventsFor(C)[0]).toMatchObject({ died: true })

    expect(h.live(B).currentRoom).toBe(REVIVE)
    expect(h.live(B).experience).toBe(B_EXP)
    expect(h.arena.occupants.has(B)).toBe(false)
    expect(h.revive.occupants.has(B)).toBe(true)
    expect(h.arena.items.map((item) => item.instanceId)).toEqual(
      expect.arrayContaining([floorInstanceIdOf(sword._id), floorInstanceIdOf(plate._id)]),
    )
    expectAllSentWireValid(h)
  })

  it('B를 못 보는 C(PDINVI 없음)는 pvpObserved를 받지 않고, 감지자 D는 받는다', async () => {
    const detect = { [String(SPELL_NO.SDINVI)]: { until: LONG } }
    const h = await enterArena({
      seeds: [
        player(A, A_NAME, ARENA, { chaos: true, buffs: detect }),
        player(B, B_NAME, ARENA, {
          chaos: true,
          buffs: { [String(SPELL_NO.SINVIS)]: { until: LONG } },
        }),
        player(C, '구경꾼', ARENA),
        player(D, '감지자', ARENA, { buffs: detect }),
      ],
    })

    const events = attackB(h, COUNTER_HIT)

    expect(events[0]).toMatchObject({ type: 'combat:pvpAttacked' })
    expect(typesFor(h, C)).not.toContain('combat:pvpObserved')
    expect(typesFor(h, D)).toEqual(['combat:pvpObserved'])
    expectAllSentWireValid(h)
  })
})
