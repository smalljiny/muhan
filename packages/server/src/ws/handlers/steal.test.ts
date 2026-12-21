import { describe, it, expect } from 'vitest'
import { SPELL_NO, type ObjectInstance, type ServerEvent } from 'shared'
import { DM, FIGHTER, SUB_DM } from '../../combat/constants.js'
import { ONEWEV } from '../../items/flags.js'
import { makeObjectInstance } from '../../items/objectFixtures.testutil.js'
import { MHIDDN, MMALES, MUNKIL, MUNSTL, OHIDDN, OINVIS } from '../../world/hexFlags.js'
import { RNOKIL } from '../../world/moveGates.js'
import { PEEK_STEAL_TEXT } from '../../world/peekSteal.js'
import { flagsHex, makeItem, roomFlags } from '../../world/roomFixtures.testutil.js'
import { pleaseWaitMessage } from '../castGates.js'
import { makeErrorEvent } from '../serverEvent.js'
import {
  ACTOR_CONTEXT,
  ACTOR_ID,
  ACTOR_NAME,
  CORRELATION_ID,
  CREATURE_NAME,
  NOW,
  SKILL_LEAD,
  VICTIM_ID,
  VICTIM_NAME,
  blind,
  detectsInvisible,
  hidden,
  invisible,
  makeDrunk,
  rejected,
  runHandler,
  setupPeekSteal,
  type PeekStealSetupOptions,
} from './peekSteal.testutil.js'
import { createStealHandler } from './steal.js'

/**
 * world:steal — 원본 steal(command6.c:723-884) 판정 순서: 직업(:747) → 은신 해제(:752) → 대기(:754) →
 * 투명 해제(:762) → 대기 기록(:769) → 대상(:772) → 게이트(:787-814) → 실명(:815) → 물건(:819) → 굴림(:828-852).
 * 식은 `world/peekSteal.test.ts`, 처리는 `stealCommit.test.ts`가 고정하고 여기서는 순서·부수효과를 고정한다.
 *
 * 기본 행위자는 도둑 레벨 1·민첩 18(bonus 2) — 몬스터(레벨 3) chance = 4 + 6 = 10, 사람(레벨 7)은 10 − 15 = −5.
 */

const T = PEEK_STEAL_TEXT
const CHAOS = { chaos: true }
const SINVIS_KEY = String(SPELL_NO.SINVIS)

function sword(overrides: Partial<ObjectInstance> = {}): ObjectInstance {
  return makeObjectInstance({
    _id: 'obj-sword',
    name: '장검',
    owner: { type: 'character', id: VICTIM_ID },
    ...overrides,
  })
}

/** 사람 대상 성공 조건 — 둘 다 PCHAOS, 대상 레벨 1(chance 10), 대상 남성. */
const playerOk = (extra: PeekStealSetupOptions = {}): PeekStealSetupOptions => ({
  actor: CHAOS,
  victim: { ...CHAOS, level: 1, gender: 1 },
  victimInventory: [sword()],
  ...extra,
})

function setup(options: PeekStealSetupOptions = {}) {
  const h = setupPeekSteal(options)
  const handler = createStealHandler(h.deps)
  const steal = (target: string, victim: string) =>
    runHandler(handler, { type: 'world:steal', target, victim, id: CORRELATION_ID })
  const remaining = () => h.deps.stealCooldowns.remaining(ACTOR_ID, NOW)
  return { ...h, handler, steal, remaining }
}

const stole = (outcome: 'stolen' | 'failed', victimKind: 'creature' | 'player', itemName: string) =>
  ({ type: 'world:stole', outcome, victimKind, itemName }) as const
const types = (events: readonly ServerEvent[]) => events.map((event) => event.type)

describe('steal — 진입', () => {
  it('world:steal이 아니면 undefined를 돌려준다', () => {
    const h = setup()

    expect(h.handler({ type: 'world:search', id: 's1' }, ACTOR_CONTEXT)).toBeUndefined()
    expect(h.releaseStealth).not.toHaveBeenCalled()
  })

  it('직업 거부(S3)는 은신을 두고 대기·굴림이 없다', () => {
    const h = setup({ actor: { class: FIGHTER, ...hidden }, creatures: [makeDrunk()] })

    expect(h.steal('소주', CREATURE_NAME)).toEqual([rejected(T.stealClass)]) // command6.c:747-750
    expect(h.releaseStealth).not.toHaveBeenCalled()
    expect(h.liveOf(ACTOR_ID)?.character.hidden).toEqual(hidden.hidden)
    expect(h.remaining()).toBe(0)
    expect(h.rng).not.toHaveBeenCalled()
  })
})

describe('steal — 은신·대기·투명 해제 순서', () => {
  it('대기 거부(S5)는 은신을 풀고 투명은 둔다', () => {
    const h = setup({ actor: { ...hidden, ...invisible }, creatures: [makeDrunk()] })
    h.deps.stealCooldowns.consume(ACTOR_ID, NOW, 5)

    expect(h.steal('소주', CREATURE_NAME)).toEqual([rejected(pleaseWaitMessage(5))]) // command6.c:754-760
    expect(h.releaseStealth).toHaveBeenCalledTimes(1) // command6.c:752
    expect(h.releaseInvisibility).toHaveBeenCalledTimes(0)
    expect(h.liveOf(ACTOR_ID)?.character.hidden ?? null).toBeNull()
    expect(h.liveOf(ACTOR_ID)?.character.buffs?.[SINVIS_KEY]).toBeDefined()
    expect(h.rng).not.toHaveBeenCalled()
  })

  it('대기 기록(S7) 뒤 대상 없음(S8)은 대기를 남겨 재시도가 S5다', () => {
    const h = setup({ victim: null })

    expect(h.steal('소주', '아무개')).toEqual([rejected(T.stealNotFound)]) // command6.c:769-770
    expect(h.remaining()).toBe(5)
    expect(h.steal('소주', '아무개')).toEqual([rejected(pleaseWaitMessage(5))]) // command6.c:754-760
  })

  it.each([
    ['대상 없음', {}, '아무개', [rejected(T.stealNotFound)]], // command6.c:781
    [
      '몬스터 게이트',
      { creatures: [makeDrunk({ flags: flagsHex(MMALES, MUNKIL) })] },
      CREATURE_NAME,
      [rejected(T.stealUnkillable(true))],
    ], // command6.c:788-792
    ['사람 게이트', { victim: {} }, VICTIM_NAME, [rejected(T.stealActorLawful)]], // command6.c:805-808
    [
      '물건 없음',
      { creatures: [makeDrunk()], item: '맥주' },
      CREATURE_NAME,
      [rejected(T.stealNoSuchItem(true))],
    ], // command6.c:823
    [
      '실패',
      { creatures: [makeDrunk()], rolls: [100] },
      CREATURE_NAME,
      [stole('failed', 'creature', '소주')],
    ], // command6.c:868-870
  ] as const)(
    '투명 행위자는 대기 통과 뒤 풀리고 %s 응답에 선두가 붙는다',
    (_, extra, victim, rest) => {
      const { item = '소주', ...options } = extra as PeekStealSetupOptions & { item?: string }
      const h = setup({ ...options, actor: { ...invisible, ...options.actor } })

      const events = h.steal(item, victim)

      expect(h.releaseInvisibility).toHaveBeenCalledWith(ACTOR_ID, 'skill') // command6.c:762-767
      expect(events).toEqual([SKILL_LEAD, ...rest])
      expect(h.liveOf(ACTOR_ID)?.character.buffs?.[SINVIS_KEY]).toBeUndefined()
    },
  )

  it('투명 행위자의 성공 응답에도 선두가 붙는다', () => {
    const h = setup({ actor: invisible, creatures: [makeDrunk()], rolls: [1] })

    // command6.c:762-767·854-855
    expect(types(h.steal('소주', CREATURE_NAME))).toEqual([
      'world:unveiled',
      'world:stole',
      'inventory:added',
    ])
  })
})

describe('steal — 대상 해석', () => {
  it('몬스터를 사람보다 먼저 찾는다', () => {
    const h = setup(playerOk({ creatures: [makeDrunk({ name: VICTIM_NAME })], rolls: [1] }))

    const events = h.steal('소주', VICTIM_NAME) // command6.c:772-773

    expect(events[0]).toEqual(stole('stolen', 'creature', '소주'))
  })

  it('숨은 몬스터도 지목된다', () => {
    const h = setup({ creatures: [makeDrunk({ flags: flagsHex(MMALES, MHIDDN) })], rolls: [1] })

    expect(h.steal('소주', CREATURE_NAME)[0]).toEqual(stole('stolen', 'creature', '소주')) // command6.c:772-773
  })

  it('본인 지목은 S8이다', () => {
    const h = setup(playerOk())

    expect(h.steal('장검', ACTOR_NAME)).toEqual([rejected(T.stealNotFound)]) // command6.c:779-782
  })

  it('실명 행위자는 사람 대상이면 S8, 몬스터 대상이면 S14다', () => {
    const toPlayer = setup(playerOk({ actor: { ...CHAOS, ...blind } }))
    const toCreature = setup({ actor: blind, creatures: [makeDrunk()] })

    expect(toPlayer.steal('장검', VICTIM_NAME)).toEqual([rejected(T.stealNotFound)]) // command6.c:779-782
    expect(toCreature.steal('소주', CREATURE_NAME)).toEqual([rejected(T.stealBlind)]) // command6.c:815-818
    expect(toCreature.rng).not.toHaveBeenCalled()
  })

  it('사람 대상 라이브 엔트리가 없으면 error{internal}이고 대기는 남는다', () => {
    const h = setup({ ...playerOk(), resolveRoomPlayer: () => 'ghost' })

    expect(h.steal('장검', '유령')).toEqual([
      makeErrorEvent('internal', '대상 라이브 상태를 찾을 수 없습니다', CORRELATION_ID),
    ])
    expect(h.remaining()).toBe(5)
  })
})

describe('steal — 게이트', () => {
  it.each([
    [flagsHex(MMALES, MUNKIL), [ACTOR_ID], T.stealUnkillable(true)], // command6.c:788-792
    [flagsHex(MUNKIL), [], T.stealUnkillable(false)], // command6.c:788-792
    [flagsHex(MMALES), [ACTOR_ID], '그는 싸우는 중이 아닙니다.'], // command6.c:793-797
    [flagsHex(), [ACTOR_ID], '그녀는 싸우는 중이 아닙니다.'], // command6.c:793-797
  ])('몬스터 게이트 flags=%s enemies=%j → %s', (flags, enemies, message) => {
    const h = setup({ creatures: [makeDrunk({ flags, enemies: [...enemies] })] })

    expect(h.steal('소주', CREATURE_NAME)).toEqual([rejected(message)])
    expect(h.rng).not.toHaveBeenCalled()
  })

  it.each([
    [
      'RNOKIL이 선악보다 먼저',
      { roomFlags: roomFlags(RNOKIL), actor: {}, victim: {} },
      T.stealNoKillRoom,
    ], // command6.c:800-803
    ['행위자 선', { actor: {}, victim: {} }, T.stealActorLawful], // command6.c:805-808
    ['대상 선', { actor: CHAOS, victim: {} }, T.stealVictimLawful], // command6.c:810-813
    [
      'SUB_DM도 RNOKIL은 못 넘는다',
      { roomFlags: roomFlags(RNOKIL), actor: { class: SUB_DM }, victim: {} },
      T.stealNoKillRoom,
    ], // command6.c:800-803
  ] as const)('사람 게이트 — %s', (_, options, message) => {
    const h = setup({ victimInventory: [sword()], ...options })

    expect(h.steal('장검', VICTIM_NAME)).toEqual([rejected(message)])
    expect(h.rng).not.toHaveBeenCalled()
  })

  it('SUB_DM은 선악 게이트를 넘는다', () => {
    const h = setup({ actor: { class: SUB_DM }, victim: { level: 1 }, victimInventory: [sword()] })

    expect(h.steal('장검', VICTIM_NAME)[0]).toMatchObject({ type: 'world:stole' }) // command6.c:805-813
    expect(h.rng).toHaveBeenCalledTimes(1)
  })
})

describe('steal — 물건', () => {
  it('사람 대상의 착용품은 지목되지 않는다(S15)', () => {
    const h = setup(playerOk({ victimInventory: [sword({ equipped: true, slot: 1 })] }))

    expect(h.steal('장검', VICTIM_NAME)).toEqual([rejected(T.stealNoSuchItem(true))]) // command6.c:819-826
  })

  it('사람 대상의 OINVIS 물건은 투명 감지 없이 지목되지 않고 감지하면 훔친다', () => {
    const inventory = [sword({ flags: flagsHex(OINVIS) })]
    const plain = setup(playerOk({ victimInventory: inventory, victim: { ...CHAOS, level: 1 } }))
    const seer = setup(
      playerOk({
        victimInventory: inventory,
        actor: { ...CHAOS, ...detectsInvisible },
        rolls: [1],
      }),
    )

    expect(plain.steal('장검', VICTIM_NAME)).toEqual([rejected(T.stealNoSuchItem(false))]) // command6.c:819-826
    expect(seer.steal('장검', VICTIM_NAME)[0]).toEqual(stole('stolen', 'player', '장검')) // command6.c:854-855
  })

  it('몬스터의 OHIDDN 물건도 지목된다', () => {
    const h = setup({
      creatures: [makeDrunk({ inventory: [makeItem('it-1', '소주', flagsHex(OHIDDN))] })],
      rolls: [1],
    })

    expect(h.steal('소주', CREATURE_NAME)[0]).toEqual(stole('stolen', 'creature', '소주')) // command6.c:819-820
  })
})

describe('steal — 확률 굴림', () => {
  it.each([
    [10, 'stolen'], // command6.c:828-830 — 4×1 + bonus[18]×3 = 10
    [11, 'failed'], // command6.c:852
  ] as const)('몬스터 대상 굴림 %i → %s', (roll, outcome) => {
    const h = setup({ creatures: [makeDrunk()], rolls: [roll] })

    expect(h.steal('소주', CREATURE_NAME)[0]).toEqual(stole(outcome, 'creature', '소주'))
    expect(h.rng).toHaveBeenCalledExactlyOnceWith(1, 100)
  })

  it('대상 레벨이 높아 chance가 음수면 굴림 1에서도 실패한다', () => {
    const h = setup(playerOk({ victim: { ...CHAOS, level: 7 }, rolls: [1] }))

    expect(h.steal('장검', VICTIM_NAME)).toEqual([stole('failed', 'player', '장검')]) // command6.c:831-834
    expect(h.receivedBy(VICTIM_ID)).toContainEqual(
      expect.objectContaining({ type: 'world:stealNoticed' }),
    )
  })

  it('민첩 보너스는 유효 민첩의 bonus 변환이다', () => {
    const at25 = setup({
      actor: { stats: [10, 63, 12, 10, 14] },
      creatures: [makeDrunk()],
      rolls: [25],
    })
    const at26 = setup({
      actor: { stats: [10, 63, 12, 10, 14] },
      creatures: [makeDrunk()],
      rolls: [26],
    })

    expect(at25.steal('소주', CREATURE_NAME)[0]).toEqual(stole('stolen', 'creature', '소주')) // command6.c:830 — 4 + 7×3
    expect(at26.steal('소주', CREATURE_NAME)[0]).toEqual(stole('failed', 'creature', '소주')) // command6.c:830
  })

  it('DM 행위자는 굴림 100에도 성공한다', () => {
    const quest = makeItem('it-1', '소주', flagsHex(), [], { questnum: 3 })
    const h = setup({
      actor: { class: DM },
      creatures: [makeDrunk({ inventory: [quest] })],
      rolls: [100],
    })

    expect(h.steal('소주', CREATURE_NAME)[0]).toEqual(stole('stolen', 'creature', '소주')) // command6.c:839-840
  })

  it.each([
    ['최상위 ONEWEV는 DM도', { class: DM }, {}, makeItem('it-1', '소주', flagsHex(ONEWEV))], // command6.c:843
    ['대상 MUNSTL', {}, { flags: flagsHex(MMALES, MUNSTL) }, makeItem('it-1', '소주')], // command6.c:836-837
    ['대상 class DM', {}, { class: DM }, makeItem('it-1', '소주')], // command6.c:842
    ['임무 물건', {}, {}, makeItem('it-1', '소주', flagsHex(), [], { questnum: 1 })], // command6.c:833
    [
      '내용물 ONEWEV',
      {},
      {},
      makeItem('it-1', '소주', flagsHex(), [makeItem('it-2', '병', flagsHex(ONEWEV))]),
    ], // command6.c:845-850
  ] as const)('%s 0%% — 굴림 1에서도 실패한다', (_, actor, creature, item) => {
    const h = setup({
      actor,
      creatures: [makeDrunk({ ...creature, inventory: [item] })],
      rolls: [1],
    })

    expect(h.steal('소주', CREATURE_NAME)).toEqual([stole('failed', 'creature', '소주')])
  })
})

describe('steal — 처리 위임', () => {
  it('사람 대상 성공은 물건 owner를 바꾸고 대상에게 inventory:removed만 보낸다', () => {
    const h = setup(playerOk({ rolls: [1] }))

    expect(types(h.steal('장검', VICTIM_NAME))).toEqual(['world:stole', 'inventory:added']) // command6.c:854-858
    expect(h.liveOf(VICTIM_ID)?.inventory).toEqual([])
    expect(h.liveOf(ACTOR_ID)?.inventory.map((o) => o.owner)).toEqual([
      { type: 'character', id: ACTOR_ID },
    ])
    expect(h.receivedBy(VICTIM_ID)).toEqual([{ type: 'inventory:removed', ids: ['obj-sword'] }])
    expect(h.markObjectDirty).toHaveBeenCalledTimes(1)
  })

  it('몬스터 대상 실패는 적대를 등록한다', () => {
    const creature = makeDrunk()
    const h = setup({ creatures: [creature], rolls: [11] })

    h.steal('소주', CREATURE_NAME)

    expect(creature.enemies).toEqual([ACTOR_ID]) // command6.c:878-879
    expect(creature.inventory).toHaveLength(1)
  })
})
