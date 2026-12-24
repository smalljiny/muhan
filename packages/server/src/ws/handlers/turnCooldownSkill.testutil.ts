import { expect, vi, type Mock, type MockInstance } from 'vitest'
import { type Character, type ClientCommand, type CreatureInstance, type ServerEvent } from 'shared'
import { makeCharacter } from '../../world/characterFixtures.testutil.js'
import { flagsHex } from '../../world/roomFixtures.testutil.js'
import { createScriptedMrand, type ScriptedMrand } from '../../world/scriptedMrand.testutil.js'
import { MUNDED } from '../../world/hexFlags.js'
import type { CombatStateCarry } from '../../combat/assemblePlayerCombatState.js'
import { ASSASSIN, CLERIC, MAGE, RANGER } from '../../combat/constants.js'
import type { TurnCooldownSkill } from '../../combat/turnCooldownSkill.js'
import type { CommandHandler } from '../commandHandler.js'
import { makeToughCreature, run, setup, type AttackHarness } from './attack.testutil.js'
import type { AttackHandlerDeps } from './combatHandlerDeps.js'
import {
  ACTOR,
  CARRY,
  NOW,
  OBSERVER,
  SINVIS_KEY,
  rejected,
  types,
} from './meleeSkillCreature.testutil.js'
import { expectWireValid } from '../castFixtures.testutil.js'
import { createTurnCooldownSkillHandler } from './turnCooldownSkill.js'

/**
 * 직업 대기 공유 기술 핸들러 테스트 공용 하네스(`turnCooldownSkill.test.ts`·`.flow.test.ts`·`.outcome.test.ts`).
 *
 * 근접 공격 하네스(`attack.testutil.ts` `setup`)의 실 레지스트리·원장·사망 seam·투명 해제 헬퍼 위에 핸들러를 짓는다.
 * 굴림은 스크립트 mrand(범위 밖 값·예산 초과는 던진다)다. `setup`이 `vi.mocked(composeCharacterFlags).mockClear()`를
 * 부르므로 각 테스트 파일이 `character/flags.js`를 spy로 감싼다.
 *
 * 기본 능력치(`makeCharacter`): 레벨 7(c = 2), 능력치 [16, 18, 12, 10, 14]. 기본 몬스터는 레벨 3(c = 1)이라
 * Δc*20 = 20이다 — 혈도봉쇄(포졸) 42, 독살포 32, 방혼술(불제자) 50, 흡성대법 20. 첫 굴림 1은 성공, 100은 실패다.
 */

export { ACTOR, CARRY, NOW, OBSERVER, expectWireValid, rejected, types }

export const CMD_ID = 'cmd-1'
export const OBSERVER_NAME = '구경꾼'

/** 실패 굴림 — 네 기술 모두 성공률 ≤ 90이라 첫 굴림 100은 `resisted`다(굴림 1개 소비). */
export const FAIL = [100] as const

export const SKILLS: readonly TurnCooldownSkill[] = ['magic_stop', 'poison_mon', 'turn', 'absorb']

/** 기술별 기본 허용 클래스 — 포졸·자객·불제자·도술사. */
export const SKILL_CLASS: Readonly<Record<TurnCooldownSkill, number>> = {
  magic_stop: RANGER,
  poison_mon: ASSASSIN,
  turn: CLERIC,
  absorb: MAGE,
}

/** 행위자 — 남성, 은신·투명 없음. */
export function caster(cls: number, over: Partial<Character> = {}): Character {
  return makeCharacter({ _id: ACTOR, name: '공격자', class: cls, gender: 1, ...over })
}

/** 활성 투명(SINVIS)인 행위자. `hidden`이면 은신도 켠다. */
export function invisibleCaster(
  cls: number,
  opts: { readonly hidden?: boolean } = {},
  over: Partial<Character> = {},
): Character {
  return caster(cls, {
    buffs: { [SINVIS_KEY]: { until: NOW + 30 } },
    ...(opts.hidden === true ? { hidden: { until: NOW + 30 } } : {}),
    ...over,
  })
}

/** 은신만 켠 행위자. */
export function hiddenCaster(cls: number): Character {
  return caster(cls, { hidden: { until: NOW + 30 } })
}

/** 비언데드 몬스터 `고블린` — hp 500, 레벨 3. */
export function goblin(over: Partial<CreatureInstance> = {}): CreatureInstance {
  return makeToughCreature(over)
}

/** 언데드(MUNDED) 몬스터 `해골` — hp 500, 레벨 3. `extraFlags`로 비트를 더한다. */
export function skeleton(
  over: Partial<CreatureInstance> = {},
  extraFlags: readonly number[] = [],
): CreatureInstance {
  return makeToughCreature({ name: '해골', flags: flagsHex(MUNDED, ...extraFlags), ...over })
}

/** 사전 단계를 통과하는 기본 대상 — 방혼술은 언데드, 나머지는 고블린. */
export function eligibleTarget(skill: TurnCooldownSkill): CreatureInstance {
  return skill === 'turn' ? skeleton() : goblin()
}

export interface TurnArranged {
  readonly h: AttackHarness
  readonly deps: AttackHandlerDeps
  readonly handler: CommandHandler
  readonly creatures: readonly CreatureInstance[]
  readonly register: MockInstance
  readonly fireCreatureDeath: Mock<AttackHandlerDeps['fireCreatureDeath']>
  readonly scripted: ScriptedMrand
  /** `skill:turnCooldown{skill, target, ordinal?, id: CMD_ID}`를 보낸다. target 기본값은 첫 몬스터 이름. */
  readonly send: (
    skill: TurnCooldownSkill,
    target?: string,
    ordinal?: number,
  ) => readonly ServerEvent[]
}

/**
 * `carry: null`이면 전투상태 미등록(첫 사용). 관찰자 `구경꾼`(char-2)이 늘 같은 방에 있다.
 */
export function arrange(opts: {
  readonly character: Character
  readonly creatures?: readonly CreatureInstance[]
  readonly rolls?: readonly number[]
  readonly carry?: CombatStateCarry | null
  readonly roomless?: boolean
}): TurnArranged {
  const creatures = opts.creatures ?? [goblin()]
  const scripted = createScriptedMrand(opts.rolls ?? [])
  const h = setup({
    character: opts.character,
    creatures,
    others: [makeCharacter({ _id: OBSERVER, name: OBSERVER_NAME })],
    ...(opts.carry === null ? {} : { carry: opts.carry ?? CARRY }),
    rng: scripted.rng,
    invisibilityRelease: true,
    ...(opts.roomless === true ? { roomless: true } : {}),
  })
  const fireCreatureDeath = vi.fn(h.deps.fireCreatureDeath)
  const deps: AttackHandlerDeps = { ...h.deps, fireCreatureDeath }
  const handler = createTurnCooldownSkillHandler(deps)
  const register = vi.spyOn(h.combatRegistry, 'register')
  const send: TurnArranged['send'] = (skill, target, ordinal) => {
    const command: ClientCommand = {
      type: 'skill:turnCooldown',
      skill,
      target: target ?? creatures[0]?.name ?? '',
      ...(ordinal === undefined ? {} : { ordinal }),
      id: CMD_ID,
    }
    return run(handler, command)
  }
  return { h, deps, handler, creatures, register, fireCreatureDeath, scripted, send }
}

/** 행위자 투명 해제 선두(cause `turnCooldown`). */
export function unveiled(): ServerEvent {
  return {
    type: 'world:unveiled',
    actor: { characterId: ACTOR, name: '공격자' },
    cause: 'turnCooldown',
  }
}

/** 응답에서 한 종류의 이벤트(첫 번째) — 없으면 던진다. */
export function eventOf<T extends ServerEvent['type']>(
  events: readonly ServerEvent[],
  type: T,
): Extract<ServerEvent, { type: T }> {
  const found = events.find((e): e is Extract<ServerEvent, { type: T }> => e.type === type)
  if (found === undefined) throw new Error(`응답에 ${type} 없음: ${types(events).join(',')}`)
  return found
}

/**
 * 부작용 없음 단언의 기준 — 라이브 엔트리·등록 전투상태는 객체 동일성과 깊은 사본으로, 몬스터는 적대·flags·HP로 뜬다.
 */
export function snapshot(a: TurnArranged) {
  const live = a.h.liveRegistry.get(ACTOR)
  const state = a.h.combatRegistry.get(ACTOR)
  return {
    live,
    character: structuredClone(live?.character),
    state,
    stateCopy: structuredClone(state),
    creatures: a.creatures.map((c) => ({ enemies: [...c.enemies], flags: c.flags, hp: c.hpcur })),
  }
}

/** 사전 거부의 부작용 없음 — 투명·은신·대기·적대·등록·마킹·관찰자 통지 모두 그대로다(D3·D17). */
export function expectUntouched(a: TurnArranged, before: ReturnType<typeof snapshot>): void {
  const live = a.h.liveRegistry.get(ACTOR)
  const state = a.h.combatRegistry.get(ACTOR)
  expect(live).toBe(before.live)
  expect(live?.character).toEqual(before.character)
  expect(state).toBe(before.state)
  expect(state).toEqual(before.stateCopy)
  expect(a.creatures.map((c) => ({ enemies: c.enemies, flags: c.flags, hp: c.hpcur }))).toEqual(
    before.creatures,
  )
  expect(a.register).not.toHaveBeenCalled()
  expect(a.h.releaseStealth).not.toHaveBeenCalled()
  expect(a.h.releaseInvisibility).not.toHaveBeenCalled()
  expect(a.h.broadcastVisibility).not.toHaveBeenCalled()
  expect(a.h.markCharacterDirty).not.toHaveBeenCalled()
  expect(a.h.sendToCharacter).not.toHaveBeenCalled()
  expect(a.scripted.consumed()).toEqual([])
}

/** 사전 거부 한 건 — 응답이 원문 error 하나(`id` 반향)이고 부작용이 없다. */
export function expectPreRejected(
  a: TurnArranged,
  skill: TurnCooldownSkill,
  target: string | undefined,
  message: string,
  ordinal?: number,
): void {
  const before = snapshot(a)
  expect(a.send(skill, target, ordinal)).toEqual([rejected(message)])
  expectUntouched(a, before)
}
