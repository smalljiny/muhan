import { expect } from 'vitest'
import type { Character, ServerEvent } from 'shared'
import type { MeleeSkill } from '../../combat/meleeSkill.js'
import { makeCharacter } from '../../world/characterFixtures.testutil.js'
import { barbarian, makeWeapon, thief } from './meleeSkillCreature.testutil.js'
import {
  PLAYER_ID,
  PLAYER_NAME,
  arrange,
  rejected,
  snapshot,
  expectUntouched,
  type Arranged,
} from './meleeSkill.testutil.js'

/**
 * 직업 전투 기술 사전 단계 사람 대상 테스트 공용 하네스(`meleeSkill.pvp.test.ts`·`meleeSkill.pvp.charm.test.ts`).
 * 사전 단계 하네스(`meleeSkill.testutil.ts` `arrange`)에 PCHAOS 공격자·피해자(전투상태 등록)를 얹고, 거부 시 공격자와
 * 피해자(라이브 엔트리·등록 전투상태 — 매혹 목록 포함) 모두 그대로임을 한 곳에서 단언한다.
 */

export const SKILLS = ['backstab', 'circle', 'bash', 'kick'] as const

/** 기술별 대상 없음 원문(command7.c:379, command8.c:376·523·1193). */
export const NOT_FOUND: Record<MeleeSkill, string> = {
  backstab: '그런건 여기 없어요.',
  circle: '그런것은 여기 없습니다.',
  bash: '그런 것은 여기 없습니다.',
  kick: '그런 것은 여기 없습니다.',
}

/** 같은 방 피해자 — PCHAOS, 체력이 넉넉해 최대 굴림에도 살아남는다. */
export function victimDoc(over: Partial<Character> = {}): Character {
  return makeCharacter({
    _id: PLAYER_ID,
    name: PLAYER_NAME,
    accountId: 'acc-v',
    chaos: true,
    hpCurrent: 999,
    ...over,
  })
}

/** 사전 단계를 통과할 PCHAOS 공격자 — 기습은 은신·투명 도둑 + 찌르기 무기, 나머지는 권법가. */
export function attacker(skill: MeleeSkill, over: Partial<Character> = {}) {
  return skill === 'backstab'
    ? { character: thief({ chaos: true, ...over }), inventory: [makeWeapon()] }
    : { character: barbarian({ chaos: true, ...over }), inventory: [] }
}

export type PvpOptions = Omit<Parameters<typeof arrange>[0], 'character' | 'inventory'> & {
  readonly attackerOver?: Partial<Character>
}

export function pvpArrange(skill: MeleeSkill, opts: PvpOptions = {}): Arranged {
  const { attackerOver, ...rest } = opts
  return arrange({
    ...attacker(skill, attackerOver),
    creatures: [],
    victim: victimDoc(),
    victimInCombat: true,
    ...rest,
  })
}

export const victimState = (a: Arranged) => {
  const state = a.h.combatRegistry.get(PLAYER_ID)
  if (state === undefined) throw new Error('피해자 전투상태 미등록')
  return state
}

/** 거부 한 건 — 원문 error 하나, 공격자·피해자 모두 부작용 없음. */
export function expectPvpRejected(
  a: Arranged,
  skill: MeleeSkill,
  target: string,
  message: string,
): void {
  const before = snapshot(a)
  const victimLive = a.h.liveRegistry.get(PLAYER_ID)
  const victimDocCopy = structuredClone(victimLive?.character)
  const state = a.h.combatRegistry.get(PLAYER_ID)
  const stateCopy = structuredClone(state)
  expect(a.send(skill, target)).toEqual(rejected(message))
  expectUntouched(a, before)
  expect(a.h.liveRegistry.get(PLAYER_ID)).toBe(victimLive)
  expect(a.h.liveRegistry.get(PLAYER_ID)?.character).toEqual(victimDocCopy)
  expect(a.h.combatRegistry.get(PLAYER_ID)).toBe(state)
  expect(a.h.combatRegistry.get(PLAYER_ID)).toEqual(stateCopy)
}

export const resultOf = (events: readonly ServerEvent[]) =>
  events.find((e) => e.type === 'skill:meleeResult')
