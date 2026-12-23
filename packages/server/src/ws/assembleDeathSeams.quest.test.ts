import { describe, expect, it, vi } from 'vitest'
import type { Character, CreatureInstance } from 'shared'
import { composeCharacterFlags } from '../character/flags.js'
import { assemblePlayerCombatState } from '../combat/assemblePlayerCombatState.js'
import { BARE_HAND_INDEX, proficiencyPercentOf } from '../combat/buildStatContext.js'
import { createCombatRegistry } from '../combat/combatRegistry.js'
import { createCreatureLedgers } from '../combat/creatureLedgers.js'
import { accumulateDamage } from '../combat/enmity.js'
import { makeObjectInstance } from '../items/objectFixtures.testutil.js'
import { SHARP, WIELD_SLOT } from '../items/taxonomy.js'
import type { KillQuestResult } from '../quest/killQuest.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { createLiveCharacterRegistry, type LiveCharacter } from '../world/liveCharacterRegistry.js'
import { makeCreature, makeRoom } from '../world/roomFixtures.testutil.js'
import { buildSpawnTemplateIndex, createInstanceIdAllocator } from '../world/spawn.js'
import { assembleDeathSeams } from './assembleDeathSeams.js'

/**
 * 사망 seam의 처치 임무 확정 — 받을 사람, 처치 경험치와의 단일 등록, 실패 격리, 전투상태 동기화
 * (monster-kill-quests 스펙 §3.2·§3.3·§3.7).
 *
 * 레지스트리·원장·임무 규칙은 실제 구현이다. 실패는 외부 호출(등록·저장 표시·전투 레지스트리)에만 주입하고,
 * 완료 계산의 실패는 임무 표에 없는 번호로 실제로 일으킨다.
 */

const QUEST = 13
/** 13번 임무의 경험치(global.c:113)와 숙련 아홉 칸의 몫. */
const REWARD = 500_000
const REWARD_SHARE = 55_555
/** 몬스터 경험치 100, hpmax 10 — 피해 5면 분배 50 + 그룹 보너스 10, 혼자 10이면 100이다. */
const GROUP_EXP = 60
const SOLO_EXP = 100
const ROOM_ID = 50
const CREATURE_ID = '50:c0'
const NOW = 500

type Observer = (ids: readonly string[], quest?: KillQuestResult) => void

const blade = makeObjectInstance({
  _id: 'blade',
  name: '검',
  type: SHARP,
  equipped: true,
  slot: WIELD_SLOT,
  ndice: 1,
  sdice: 6,
})

interface Scene {
  /** 접속한 사람(경험치 0에서 시작한다). */
  readonly live: readonly string[]
  readonly enemies: readonly string[]
  readonly damage: Readonly<Record<string, number>>
  readonly creature?: Partial<CreatureInstance>
  readonly character?: Partial<Character>
}

function setup({ live, enemies, damage, creature, character }: Scene) {
  const liveRegistry = createLiveCharacterRegistry()
  const combatRegistry = createCombatRegistry()
  const ledgers = createCreatureLedgers()
  const logger = { error: vi.fn() }
  const markCharacterDirty = vi.fn<(id: string, character: Character) => void>()
  const observer = vi.fn<Observer>()

  for (const id of live) {
    const entry: LiveCharacter = {
      character: makeCharacter({ _id: id, name: id, experience: 0, ...character }),
      inventory: [blade],
    }
    liveRegistry.register(entry)
    combatRegistry.register(
      assemblePlayerCombatState(entry, composeCharacterFlags(entry.character, NOW)),
    )
  }

  const dead = makeCreature(CREATURE_ID, '지룡 라작', {
    hpmax: 10,
    hpcur: 0,
    experience: 100,
    alignment: 0,
    questnum: QUEST,
    enemies: [...enemies],
    ...creature,
  })
  const room = makeRoom({ roomId: ROOM_ID, creatures: [dead] })
  for (const [id, amount] of Object.entries(damage)) {
    accumulateDamage(ledgers.for(dead.instanceId), id, amount)
  }

  const seams = assembleDeathSeams({
    liveRegistry,
    ledgers,
    markCharacterDirty,
    onCreatureDeathAwards: observer,
    creatureDeathDeps: {
      templates: buildSpawnTemplateIndex([]),
      alloc: createInstanceIdAllocator(),
    },
    logger,
    playerDeathDeps: {
      resolveRoom: () => undefined,
      combatRegistry,
      onRoomEntered: vi.fn(),
      onRoomLeft: vi.fn(),
      markObjectDirty: vi.fn(),
      markObjectDeleted: vi.fn(),
    },
  })

  const realRegister = liveRegistry.register.bind(liveRegistry)
  // 시드 등록 뒤에 관측을 얹어 처치가 부른 횟수만 센다.
  const register = vi.spyOn(liveRegistry, 'register')
  return {
    liveRegistry,
    combatRegistry,
    combatRegister: vi.spyOn(combatRegistry, 'register'),
    logger,
    markCharacterDirty,
    observer,
    register,
    realRegister,
    room,
    kill: () => {
      seams.fireCreatureDeath(dead, room, NOW)
    },
    doc: (id: string) => liveRegistry.get(id)?.character,
  }
}

type Ctx = ReturnType<typeof setup>

const solo = (overrides: Partial<Scene> = {}) =>
  setup({ live: ['p1'], enemies: ['p1'], damage: { p1: 10 }, ...overrides })

const pair = (overrides: Partial<Scene> = {}) =>
  setup({ live: ['p1', 'p2'], enemies: ['p1', 'p2'], damage: { p1: 5, p2: 5 }, ...overrides })

const completedBy = (characterId: string): KillQuestResult => ({
  characterId,
  outcome: { kind: 'completed', experience: REWARD },
})

/** 관찰자는 사망 1건에 1회 불린다. 그 임무 결과를 돌려준다. */
function observedOnce(ctx: Ctx): Parameters<Observer> {
  expect(ctx.observer).toHaveBeenCalledTimes(1)
  const [call] = ctx.observer.mock.calls
  if (call === undefined) throw new Error('관찰자 호출 없음')
  return call
}

function expectSingleLog(ctx: Ctx, step: string, characterId: string, err: unknown): void {
  expect(ctx.logger.error).toHaveBeenCalledTimes(1)
  expect(ctx.logger.error).toHaveBeenCalledWith(
    { err, step, characterId, creatureInstanceId: CREATURE_ID, roomId: ROOM_ID },
    expect.any(String),
  )
}

describe('처치 임무 — 받을 사람', () => {
  it('한 사람이 처치하면 그 사람이 처치 경험치와 임무 보상을 함께 받는다', () => {
    const ctx = solo()

    ctx.kill()

    expect(ctx.doc('p1')).toMatchObject({
      experience: SOLO_EXP + REWARD,
      completedQuests: [QUEST],
      realm: [REWARD_SHARE, REWARD_SHARE, REWARD_SHARE, REWARD_SHARE],
    })
    expect(observedOnce(ctx)).toEqual([['p1'], completedBy('p1')])
    expect(ctx.room.creatures).toEqual([])
    expect(ctx.logger.error).not.toHaveBeenCalled()
  })

  it.each<{ name: string; scene: Scene }>([
    {
      name: '여러 사람이면 적 목록의 마지막 사람만 받는다',
      scene: { live: ['p1', 'p2'], enemies: ['p1', 'p2'], damage: { p2: 5, p1: 5 } },
    },
    {
      name: '마지막 사람이 나갔으면 그 앞사람이 받는다',
      scene: {
        live: ['p1', 'p2'],
        enemies: ['p1', 'p2', 'gone'],
        damage: { p1: 5, p2: 5, gone: 5 },
      },
    },
    {
      name: '마지막 사람이 피해를 주지 않았으면 그 앞사람이 받는다',
      scene: {
        live: ['p1', 'p2', 'idle'],
        enemies: ['p1', 'p2', 'idle'],
        damage: { p1: 5, p2: 5 },
      },
    },
  ])('$name', ({ scene }) => {
    const ctx = setup(scene)

    ctx.kill()

    expect(ctx.doc('p2')).toMatchObject({
      experience: GROUP_EXP + REWARD,
      completedQuests: [QUEST],
    })
    expect(ctx.doc('p1')?.experience).toBe(GROUP_EXP)
    expect(ctx.doc('p1')?.completedQuests ?? []).toEqual([])
    expect(ctx.doc('idle')?.experience ?? 0).toBe(0)
    expect(observedOnce(ctx)).toEqual([['p1', 'p2'], completedBy('p2')])
  })

  it('적립된 사람이 없으면 임무 결과도 없다', () => {
    const ctx = setup({ live: [], enemies: ['gone'], damage: { gone: 10 } })

    ctx.kill()

    expect(observedOnce(ctx)).toEqual([[]])
    expect(ctx.logger.error).not.toHaveBeenCalled()
  })
})

describe('처치 임무 — 되풀이와 번호 없는 몬스터', () => {
  it('이미 완료했으면 처치 경험치만 받고 이미 완료했다는 결과를 넘긴다', () => {
    const ctx = solo({ character: { completedQuests: [QUEST] } })

    ctx.kill()

    expect(ctx.doc('p1')).toMatchObject({
      experience: SOLO_EXP,
      completedQuests: [QUEST],
      realm: [0, 0, 0, 0],
    })
    expect(observedOnce(ctx)).toEqual([
      ['p1'],
      { characterId: 'p1', outcome: { kind: 'alreadyCompleted' } },
    ])
  })

  it('마지막 사람이 이미 완료했으면 완료하지 않은 앞사람에게 넘기지 않는다', () => {
    const ctx = pair()
    const live = ctx.liveRegistry.get('p2')
    if (live === undefined) throw new Error('픽스처 누락')
    ctx.realRegister({ ...live, character: { ...live.character, completedQuests: [QUEST] } })

    ctx.kill()

    expect(ctx.doc('p1')?.experience).toBe(GROUP_EXP)
    expect(ctx.doc('p2')?.experience).toBe(GROUP_EXP)
    expect(observedOnce(ctx)[1]).toEqual({
      characterId: 'p2',
      outcome: { kind: 'alreadyCompleted' },
    })
  })

  it.each([undefined, 0, -1])(
    '임무 번호가 %s인 몬스터는 처치 경험치만 주고 임무 결과가 없다',
    (questnum) => {
      const ctx = solo({ creature: { questnum } })

      ctx.kill()

      expect(ctx.doc('p1')?.experience).toBe(SOLO_EXP)
      expect(ctx.doc('p1')?.completedQuests ?? []).toEqual([])
      expect(observedOnce(ctx)).toEqual([['p1']])
      expect(ctx.logger.error).not.toHaveBeenCalled()
    },
  )
})

describe('처치 임무 — 단일 확정과 전투상태', () => {
  it('받을 사람의 등록과 저장 표시는 각각 한 번이고 저장 표시 문서에 둘 다 들어 있다', () => {
    const ctx = pair()

    ctx.kill()

    expect(ctx.register.mock.calls.map(([live]) => live.character._id)).toEqual(['p1', 'p2'])
    expect(ctx.markCharacterDirty.mock.calls.map(([id]) => id)).toEqual(['p1', 'p2'])
    expect(ctx.markCharacterDirty.mock.calls[1]?.[1]).toMatchObject({
      experience: GROUP_EXP + REWARD,
      completedQuests: [QUEST],
    })
  })

  it('전투상태는 같은 객체로 남고 숙련과 영역이 새 문서와 같다', () => {
    const ctx = solo({ character: { weaponProficiency: [1_000, 2_000, 30_000, 4_000, 5_000] } })
    const before = ctx.combatRegistry.get('p1')
    const oldWeapon = before?.weapon?.proficiency
    const oldBareHand = before?.bareHandProficiency

    ctx.kill()

    const after = ctx.combatRegistry.get('p1')
    const character = ctx.doc('p1')
    if (after === undefined || character === undefined) throw new Error('등록 누락')
    const index = after.weapon?.proficiencyIndex
    if (index === undefined) throw new Error('무기 숙련 칸 누락')
    expect(after).toBe(before)
    expect(ctx.combatRegister).not.toHaveBeenCalled()
    expect(after.weapon?.proficiency).toBe(proficiencyPercentOf(character, index))
    expect(after.bareHandProficiency).toBe(proficiencyPercentOf(character, BARE_HAND_INDEX))
    expect(after.realm).toEqual(character.realm)
    // 양성 전제 — 두 칸의 환산값이 서로 다르고, 보상이 둘 다 실제로 바꿨다.
    expect(after.weapon?.proficiency).not.toBe(after.bareHandProficiency)
    expect(after.weapon?.proficiency).not.toBe(oldWeapon)
    expect(after.bareHandProficiency).not.toBe(oldBareHand)
  })

  it('전투상태가 등록되지 않았어도 임무는 확정된다', () => {
    const ctx = solo()
    vi.spyOn(ctx.combatRegistry, 'get').mockReturnValue(undefined)

    ctx.kill()

    expect(ctx.doc('p1')?.completedQuests).toEqual([QUEST])
    expect(observedOnce(ctx)[1]).toEqual(completedBy('p1'))
    expect(ctx.logger.error).not.toHaveBeenCalled()
  })
})

describe('처치 임무 — 실패 격리', () => {
  it('완료 계산이 던지면 임무만 건너뛰고 모두의 처치 경험치는 그대로다', () => {
    // 1.5는 임무 표에 없는 번호라 completeQuest가 실제로 던진다.
    const ctx = pair({ creature: { questnum: 1.5 } })

    expect(ctx.kill).not.toThrow()

    expect(ctx.doc('p1')?.experience).toBe(GROUP_EXP)
    expect(ctx.doc('p2')?.experience).toBe(GROUP_EXP)
    expect(ctx.doc('p2')?.completedQuests ?? []).toEqual([])
    expect(ctx.markCharacterDirty).toHaveBeenCalledTimes(2)
    expect(observedOnce(ctx)).toEqual([['p1', 'p2']])
    expect(ctx.room.creatures).toEqual([])
    expectSingleLog(ctx, 'applyKillQuest', 'p2', expect.any(Error))
  })

  it.each([
    { name: '새로 완료할 사람', completed: [] },
    { name: '이미 완료한 사람', completed: [QUEST] },
  ])('$name의 등록이 던지면 임무 결과가 없고 다른 사람에게 넘기지 않는다', ({ completed }) => {
    const ctx = pair({ character: { completedQuests: completed } })
    const boom = new Error('register 실패')
    const p2Combat = ctx.combatRegistry.get('p2')
    const realmBefore = p2Combat?.realm
    ctx.register.mockImplementation((live) => {
      if (live.character._id === 'p2') throw boom
      ctx.realRegister(live)
    })

    expect(ctx.kill).not.toThrow()

    expect(ctx.doc('p1')).toMatchObject({ experience: GROUP_EXP, completedQuests: completed })
    expect(ctx.doc('p2')).toMatchObject({ experience: 0, completedQuests: completed })
    expect(p2Combat?.realm).toBe(realmBefore)
    expect(ctx.markCharacterDirty.mock.calls.map(([id]) => id)).toEqual(['p1'])
    expect(observedOnce(ctx)).toEqual([['p1']])
    expectSingleLog(ctx, 'register', 'p2', boom)
  })

  it('저장 표시가 던져도 라이브에 오른 임무 결과를 넘긴다', () => {
    const ctx = solo()
    const boom = new Error('mark 실패')
    ctx.markCharacterDirty.mockImplementation(() => {
      throw boom
    })

    expect(ctx.kill).not.toThrow()

    expect(ctx.doc('p1')).toMatchObject({
      experience: SOLO_EXP + REWARD,
      completedQuests: [QUEST],
    })
    expect(observedOnce(ctx)).toEqual([['p1'], completedBy('p1')])
    expectSingleLog(ctx, 'markCharacterDirty', 'p1', boom)
  })

  it('전투상태 숙련 대입이 던져도 저장 표시를 하고 임무 결과를 넘긴다', () => {
    const ctx = solo()
    const boom = new Error('대입 실패')
    const combat = ctx.combatRegistry.get('p1')
    if (combat === undefined) throw new Error('등록 누락')
    // 성향 대입은 통과하고 숙련 대입만 던지게 한다.
    Object.defineProperty(combat, 'bareHandProficiency', {
      set: () => {
        throw boom
      },
    })

    expect(ctx.kill).not.toThrow()

    expect(ctx.markCharacterDirty).toHaveBeenCalledTimes(1)
    expect(ctx.doc('p1')?.completedQuests).toEqual([QUEST])
    expect(observedOnce(ctx)).toEqual([['p1'], completedBy('p1')])
    expectSingleLog(ctx, 'syncCombatProficiency', 'p1', boom)
  })
})
