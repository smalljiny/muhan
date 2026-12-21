import { expect, vi } from 'vitest'
import type {
  Character,
  ClientCommand,
  CreatureInstance,
  ObjectInstance,
  ServerEvent,
} from 'shared'
import { makeCharacter } from '../../world/characterFixtures.testutil.js'
import type { CombatStateCarry } from '../../combat/assemblePlayerCombatState.js'
import type { MeleeSkill } from '../../combat/meleeSkill.js'
import { run, setup, type AttackHarness } from './attack.testutil.js'
import {
  ACTOR,
  CARRY,
  NOW,
  barbarian,
  makeWeapon,
  thief,
  tough,
  types,
} from './meleeSkillCreature.testutil.js'
import { createMeleeSkillHandler } from './meleeSkill.js'

/**
 * 직업 전투 기술 사전 단계 핸들러 테스트 하네스(`meleeSkill.test.ts`). 근접 공격 하네스(`attack.testutil.ts` `setup`)의
 * 실 레지스트리·해제 헬퍼 위에 핸들러를 짓고, 거부의 부작용 없음(은신·투명·대기·적대·등록 불변)을 한 곳에서 단언한다.
 * `setup`이 `vi.mocked(composeCharacterFlags).mockClear()`를 부르므로 테스트 파일이 `character/flags.js`를 spy로 감싼다.
 */

export const CMD_ID = 'cmd-1'
export const PLAYER_ID = 'char-2'
export const PLAYER_NAME = '철수'
export const BLIND = { blind: { until: NOW + 10 } }

export interface Arranged {
  readonly h: AttackHarness
  readonly handler: ReturnType<typeof createMeleeSkillHandler>
  readonly creatures: readonly CreatureInstance[]
  readonly register: ReturnType<typeof vi.spyOn>
  readonly send: (skill: MeleeSkill, target: string, ordinal?: number) => readonly ServerEvent[]
}

/**
 * `carry: null`이면 전투상태 미등록(첫 사용). 사람 대상(Story 9)은 `victim`으로 같은 방 사람(기본 `철수`)을 바꾸고
 * `victimInCombat`으로 그 전투상태를 등록한다. `roomFlags`·`resolveActorFlags`·`resolveCharacterName`은 근접 하네스에 그대로 넘긴다.
 */
export function arrange(opts: {
  readonly character: Character
  readonly creatures?: readonly CreatureInstance[]
  readonly inventory?: readonly ObjectInstance[]
  readonly carry?: CombatStateCarry | null
  readonly roomless?: boolean
  readonly victim?: Character
  readonly victimInCombat?: boolean
  readonly roomFlags?: readonly number[]
  readonly resolveActorFlags?: (characterId: string) => string
  readonly resolveCharacterName?: (characterId: string) => string | undefined
}): Arranged {
  const creatures = opts.creatures ?? [tough()]
  const h = setup({
    character: opts.character,
    inventory: opts.inventory ?? [],
    creatures,
    others: [opts.victim ?? makeCharacter({ _id: PLAYER_ID, name: PLAYER_NAME })],
    ...(opts.carry === null ? {} : { carry: opts.carry ?? CARRY }),
    invisibilityRelease: true,
    ...(opts.roomless === true ? { roomless: true } : {}),
    ...(opts.victimInCombat === true ? { othersInCombat: true } : {}),
    ...(opts.roomFlags === undefined ? {} : { roomFlags: opts.roomFlags }),
    ...(opts.resolveActorFlags === undefined ? {} : { resolveActorFlags: opts.resolveActorFlags }),
    ...(opts.resolveCharacterName === undefined
      ? {}
      : { resolveCharacterName: opts.resolveCharacterName }),
  })
  const handler = createMeleeSkillHandler(h.deps)
  const register = vi.spyOn(h.combatRegistry, 'register')
  const send: Arranged['send'] = (skill, target, ordinal) => {
    const command: ClientCommand = {
      type: 'skill:melee',
      skill,
      target,
      ...(ordinal === undefined ? {} : { ordinal }),
      id: CMD_ID,
    }
    return run(handler, command)
  }
  return { h, handler, creatures, register, send }
}

/** 사전 단계를 통과할 기본 공격자 — 기습은 은신·투명 도둑 + 찌르기 무기, 나머지는 권법가. */
export function eligible(skill: MeleeSkill): {
  readonly character: Character
  readonly inventory: readonly ObjectInstance[]
} {
  return skill === 'backstab'
    ? { character: thief(), inventory: [makeWeapon()] }
    : { character: barbarian(), inventory: [] }
}

export function rejected(message: string): ServerEvent[] {
  return [{ type: 'error', code: 'rule_rejected', message, correlationId: CMD_ID }]
}

/**
 * 부작용 없음 단언의 기준 — 라이브 엔트리·등록 전투상태는 객체 동일성과 함께 `structuredClone` 깊은 사본(캐릭터
 * 문서의 hidden·buffs·statusEffects, 등록 상태의 대기·매혹 등 전 필드)으로 떠서 비교한다. 몬스터는 적대·flags·HP.
 */
export function snapshot(a: Arranged) {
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

export function expectUntouched(a: Arranged, before: ReturnType<typeof snapshot>): void {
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
}

/** 거부 한 건 — 응답이 원문 error 하나이고 부작용이 없다. */
export function expectRejected(
  a: Arranged,
  skill: MeleeSkill,
  target: string,
  message: string,
  ordinal?: number,
): void {
  const before = snapshot(a)
  expect(a.send(skill, target, ordinal)).toEqual(rejected(message))
  expectUntouched(a, before)
}

/** 사전 단계 통과 — 실행 모듈이 결과 이벤트를 냈다. */
export function expectExecuted(events: readonly ServerEvent[]): void {
  expect(types(events)).toContain('skill:meleeResult')
}
