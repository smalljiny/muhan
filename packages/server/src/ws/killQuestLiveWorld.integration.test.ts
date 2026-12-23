import { describe, it, expect, vi } from 'vitest'
import type { Character, ClientCommand, ObjectInstance } from 'shared'

// 굴림 결정성 — `meleeSkillLiveWorld.integration.test.ts`와 같은 문서화된 예외(defaultCombatRng export만 교체).
vi.mock('../combat/dice.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../combat/dice.js')>()
  const { combatRngScript } = await import('./scriptedCombatRng.testutil.js')
  return { ...actual, defaultCombatRng: combatRngScript.rng }
})

import { playerSelfDice } from '../combat/attackStats.js'
import { BARBARIAN, CLERIC, MAGE, THIEF } from '../combat/constants.js'
import { SCROLL, WAND } from '../items/taxonomy.js'
import { makeObjectInstance } from '../items/objectFixtures.testutil.js'
import { CAST_OK, SHURTS, SHURTS_MAX, knownSpells, nameOf } from './castFixtures.testutil.js'
import {
  COUNTER_DAMAGE_ROLL,
  PLAYER_HIT,
  START_TICK,
  useTrackedHarness,
  type LiveWorldHarness,
} from './creatureTickLiveWorld.testutil.js'
import { makeWeapon } from './handlers/meleeSkillCreature.testutil.js'
import {
  A,
  ALREADY,
  B,
  C,
  COMPLETED,
  FIRST,
  QUEST,
  REWARD,
  SECOND,
  enterScene,
  hideA,
  questEvents,
  savedExperience,
  sendAsA,
  sentQuests,
  sentTypes,
  typesOf,
} from './killQuestLiveWorld.testutil.js'
import { combatRngScript } from './scriptedCombatRng.testutil.js'

/**
 * 명령으로 임무 몬스터를 처치했을 때의 알림 통합 테스트(monster-kill-quests 스펙 §3.4, G2·G3).
 *
 * 실제 조립의 명령 묶음을 라우터로 보내, 경로마다 응답과 전송의 순서, 저장 문서, 되풀이 처치의 안내를 본다.
 * 자동 라운드는 `killQuestRoundLiveWorld.integration.test.ts`가 본다.
 */

/** 크리티컬이 아닌 굴림 — 임무 보상으로 숙련이 크게 올라도 넘지 않는 최댓값이다. */
const NO_CRIT_MAX = 100
/** 되풀이 처치 시각 — 모든 대기가 끝난 뒤다. */
const LATER = START_TICK + 100

interface KillPath {
  readonly name: string
  readonly actor: Partial<Character>
  readonly inventory?: readonly ObjectInstance[]
  readonly command: (target: string) => ClientCommand
  readonly rolls: (h: LiveWorldHarness) => readonly number[]
  readonly result: string
  readonly observed: string
  /** 방 뷰 뒤에 붙는 소비 이벤트(아이템 경로). */
  readonly after?: readonly string[]
  /** 이미 싸우는 상대에게는 쓸 수 없는 기술 — A가 늘 적 목록의 마지막이 된다. */
  readonly opensFight?: true
  /** 처치 직전에 A를 숨긴다. */
  readonly hides?: true
}

const held = (over: Partial<ObjectInstance>): ObjectInstance =>
  makeObjectInstance({ owner: { type: 'character', id: A }, magicpower: SHURTS + 1, ...over })

/** 아이템 경로는 명령 단계와 주문이 각각 실패 굴림을 한다. */
const ITEM_ROLLS = () => [CAST_OK, CAST_OK, SHURTS_MAX]

const PATHS: readonly KillPath[] = [
  {
    name: '근접 공격',
    actor: {},
    command: (target) => ({ type: 'combat:attack', target }),
    rolls: () => [PLAYER_HIT, COUNTER_DAMAGE_ROLL, NO_CRIT_MAX],
    result: 'combat:attacked',
    observed: 'combat:observed',
  },
  {
    name: '기습',
    actor: { class: THIEF, level: 10 },
    inventory: [makeWeapon({ owner: { type: 'character', id: A } })],
    command: (target) => ({ type: 'skill:melee', skill: 'backstab', target }),
    // 1d20 → 무기 1d4 → 도둑 mrand(20,35)
    rolls: () => [20, 4, 30],
    result: 'skill:meleeResult',
    observed: 'skill:meleeObserved',
    opensFight: true,
    hides: true,
  },
  {
    name: '맹공',
    actor: { class: BARBARIAN },
    command: (target) => ({ type: 'skill:melee', skill: 'bash', target }),
    // 1d100 → 1d20 → 혼동 mrand(5,8) → 자기 주사위 → 권법가 1d100
    rolls: (h) => {
      const { ndice, sdice } = playerSelfDice(h.state(A))
      return [1, 20, 5, ...Array.from({ length: ndice }, () => sdice), 50]
    },
    result: 'skill:meleeResult',
    observed: 'skill:meleeObserved',
    opensFight: true,
  },
  {
    name: '공격 주문',
    actor: { class: MAGE, mpCurrent: 50, spells: knownSpells(SHURTS) },
    command: (target) => ({ type: 'progress:cast', spell: nameOf(SHURTS), target }),
    rolls: () => [CAST_OK, SHURTS_MAX],
    result: 'magic:cast',
    observed: 'magic:observed',
  },
  {
    name: '대기 공유 기술(흡성대법)',
    actor: { class: MAGE },
    command: (target) => ({ type: 'skill:turnCooldown', skill: 'absorb', target }),
    rolls: () => [1],
    result: 'skill:turnCooldownResult',
    observed: 'skill:turnCooldownObserved',
  },
  {
    name: '막대',
    actor: { class: CLERIC },
    inventory: [held({ _id: 'wand', name: '막대', type: WAND, shotscur: 3, shotsmax: 3 })],
    command: (castTarget) => ({ type: 'item:zap', target: '막대', castTarget }),
    rolls: ITEM_ROLLS,
    result: 'magic:cast',
    observed: 'magic:observed',
    after: ['inventory:updated'],
  },
  {
    name: '두루마리',
    actor: { class: CLERIC },
    inventory: ['scroll-1', 'scroll-2'].map((_id) =>
      held({ _id, name: '비서', type: SCROLL, ndice: 1 }),
    ),
    command: (castTarget) => ({ type: 'item:read', target: '비서', castTarget }),
    rolls: ITEM_ROLLS,
    result: 'magic:cast',
    observed: 'magic:observed',
    after: ['item:consumed', 'inventory:removed'],
  },
]

const harness = useTrackedHarness()

function scene(path: KillPath, enemies: readonly string[], questnum?: number) {
  const { actor, inventory } = path
  return enterScene(harness, { enemies, actor, inventory, questnum })
}

/** A가 `target`을 처치하고 받은 응답. 몬스터가 실제로 방에서 사라졌는지도 본다. */
function kill(h: LiveWorldHarness, path: KillPath, target: typeof FIRST | typeof SECOND) {
  if (path.hides) hideA(h)
  combatRngScript.load(path.rolls(h))
  const events = sendAsA(h, path.command(target.name))
  expect(combatRngScript.remaining()).toBe(0)
  expect(h.creatureIn(h.arena, target.instanceId)).toBeUndefined()
  return events
}

/** 임무 번호만 없는 같은 처치에서 `id`가 저장한 경험치 — 처치 경험치의 기준값이다. */
async function plainExperience(path: KillPath, enemies: readonly string[], id: string) {
  const h = await scene(path, enemies, 0)
  const events = kill(h, path, FIRST)
  expect(questEvents(events)).toEqual([])
  expect(sentQuests(h)).toEqual([])
  return savedExperience(h, id)
}

describe.each(PATHS)('처치 임무 알림 — $name', (path) => {
  const responseTypes = (...quest: readonly string[]): string[] => [
    path.result,
    'character:stats',
    ...quest,
    'world:room',
    ...(path.after ?? []),
  ]

  it('행위자가 받으면 응답의 스탯 바로 뒤에 한 번 싣고 다른 사람에게는 보내지 않는다', async () => {
    const plain = await plainExperience(path, [B], A)
    const h = await scene(path, [B])

    const events = kill(h, path, FIRST)

    expect(typesOf(events)).toEqual(responseTypes('quest:completed'))
    expect(questEvents(events)).toEqual([COMPLETED])
    expect(h.lastSaved(A)?.completedQuests).toEqual([QUEST])
    expect(savedExperience(h, A)).toBe(plain + REWARD)
    // 스탯은 보상이 든 값이다.
    expect(events[1]).toMatchObject({ experience: plain + REWARD })
    // 경험치를 받은 B는 스탯만, 구경꾼 C는 방의 변화만 받는다.
    expect(sentQuests(h)).toEqual([])
    expect(sentTypes(h, B)).toEqual(['character:stats', path.observed, 'world:room'])
    expect(sentTypes(h, C)).toEqual([path.observed, 'world:room'])
    expect(h.lastSaved(B)?.completedQuests ?? []).toEqual([])
    expect(h.logger.error).not.toHaveBeenCalled()
  })

  it('이미 완료한 임무면 두 번째 처치는 보상 없이 안내만 싣는다', async () => {
    const plain = await plainExperience(path, [B], A)
    const h = await scene(path, [B])
    const start = h.live(A).experience
    kill(h, path, FIRST)
    h.setNow(LATER)
    h.clearSent()

    const events = kill(h, path, SECOND)

    expect(typesOf(events)).toEqual(responseTypes('quest:alreadyCompleted'))
    expect(questEvents(events)).toEqual([ALREADY])
    expect(sentQuests(h)).toEqual([])
    expect(h.lastSaved(A)?.completedQuests).toEqual([QUEST])
    expect(savedExperience(h, A)).toBe(start + 2 * (plain - start) + REWARD)
  })

  // 싸움을 여는 기술은 이미 싸우는 상대에게 쓰지 못해 행위자가 늘 마지막이다. 다른 사람이 받는 경우가 없다.
  if (path.opensFight) return

  it('다른 사람이 받으면 그 사람에게 스탯 바로 뒤에 보내고 행위자의 응답에는 없다', async () => {
    const plain = await plainExperience(path, [A, B], B)
    const h = await scene(path, [A, B])

    const events = kill(h, path, FIRST)

    expect(typesOf(events)).toEqual(responseTypes())
    expect(sentQuests(h)).toEqual([[B, COMPLETED]])
    expect(sentTypes(h, B)).toEqual([
      'character:stats',
      'quest:completed',
      path.observed,
      'world:room',
    ])
    expect(h.lastSaved(B)?.completedQuests).toEqual([QUEST])
    expect(savedExperience(h, B)).toBe(plain + REWARD)
    expect(h.lastSaved(A)?.completedQuests ?? []).toEqual([])

    // 되풀이 처치의 안내도 같은 자리에 같은 사람에게 간다.
    h.setNow(LATER)
    h.clearSent()
    expect(questEvents(kill(h, path, SECOND))).toEqual([])
    expect(sentQuests(h)).toEqual([[B, ALREADY]])
    expect(sentTypes(h, B).slice(0, 2)).toEqual(['character:stats', 'quest:alreadyCompleted'])
  })
})
