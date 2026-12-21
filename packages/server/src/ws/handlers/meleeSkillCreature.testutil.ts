import { vi, type Mock } from 'vitest'
import {
  SPELL_NO,
  type Character,
  type CreatureInstance,
  type ObjectInstance,
  type ServerEvent,
} from 'shared'
import { makeCharacter } from '../../world/characterFixtures.testutil.js'
import { makeObjectInstance } from '../../items/objectFixtures.testutil.js'
import { WIELD_SLOT } from '../../items/taxonomy.js'
import type { CombatStateCarry } from '../../combat/assemblePlayerCombatState.js'
import { BARBARIAN, CARETAKER, FIGHTER, THIEF } from '../../combat/constants.js'
import { createScriptedMrand } from '../../world/scriptedMrand.testutil.js'
import type { MeleeSkill } from '../../combat/meleeSkill.js'
import type { PlayerCombatState } from '../../combat/playerState.js'
import type { LiveCharacter } from '../../world/liveCharacterRegistry.js'
import { composeCharacterFlags } from '../../character/flags.js'
import { normalizeHandlerEvents } from '../router.js'
import {
  NOW,
  actor,
  makeToughCreature,
  receivedBy,
  setup,
  type AttackHarness,
} from './attack.testutil.js'
import type { AttackHandlerDeps } from './combatHandlerDeps.js'
import { executeCreatureMeleeSkill, type PreparedCreatureMeleeSkill } from './meleeSkillCreature.js'

/**
 * 직업 전투 기술 몬스터 대상 실행 모듈 테스트 공용 하네스(`meleeSkillCreature.test.ts`·
 * `meleeSkillCreature.outcome.test.ts`). 근접 공격 하네스(`attack.testutil.ts` `setup`)의 실 레지스트리·원장·
 * 사망 seam·투명 해제 위에 사전 단계 통과 준비값을 지어 실행 모듈을 직접 부른다. `setup`이
 * `vi.mocked(composeCharacterFlags).mockClear()`를 부르므로 각 테스트 파일이 `character/flags.js`를 spy로 감싼다.
 */

export { BARBARIAN, CARETAKER, FIGHTER, NOW, THIEF }

export const ACTOR = actor.characterId
export const OBSERVER = 'char-2'
export const SINVIS_KEY = String(SPELL_NO.SINVIS)

/** 등록 전 대기 값 — 거부 갈래가 "등록 전 값 그대로"임을 가리기 위해 0이 아닌 과거 시각을 쓴다. */
export const PRIOR_ATTACK_AT = NOW - 50
export const PRIOR_KICK_AT = NOW - 40

export const CARRY: CombatStateCarry = {
  hpCurrent: 42,
  mpCurrent: 15,
  nextAttackAt: PRIOR_ATTACK_AT,
  nextCastAt: 0,
  charmList: [],
  charmedPlayers: [],
  charmedUntil: 0,
  nextKickAt: PRIOR_KICK_AT,
}

/** 1d4 찌르기 무기(type 1) — 기습 무기 단계 통과. */
export function makeWeapon(over: Partial<ObjectInstance> = {}): ObjectInstance {
  return makeObjectInstance({
    _id: 'obj-w',
    owner: { type: 'character', id: ACTOR },
    slot: WIELD_SLOT,
    equipped: true,
    type: 1,
    ndice: 1,
    sdice: 4,
    pdice: 0,
    adjustment: 0,
    shotsmax: 10,
    shotscur: 7,
    ...over,
  })
}

/** 민첩 19 도둑 — 은신·투명 중, 남성. */
export function thief(over: Partial<Character> = {}): Character {
  return makeCharacter({
    _id: ACTOR,
    name: '공격자',
    class: THIEF,
    stats: [16, 19, 12, 10, 14],
    gender: 1,
    hidden: { until: NOW + 30 },
    buffs: { [SINVIS_KEY]: { until: NOW + 30 } },
    ...over,
  })
}

/** 권법가 — 교란·맹공·차기 공통. */
export function barbarian(over: Partial<Character> = {}): Character {
  return makeCharacter({ _id: ACTOR, name: '공격자', class: BARBARIAN, gender: 1, ...over })
}

/** 방어도 80 → `trunc(80/8) = 10`만큼 임계가 낮아 1d20 20은 명중, 1은 빗맞음이다. */
export function tough(over: Partial<CreatureInstance> = {}): CreatureInstance {
  return makeToughCreature({ armor: 80, ...over })
}

export interface Run {
  readonly h: AttackHarness
  readonly deps: AttackHandlerDeps
  /** 소비된 굴림의 `[min, max]`(스크립트 mrand 기록, 범위 밖 값·예산 초과는 던진다). */
  readonly calls: ReadonlyArray<readonly [number, number]>
  readonly creature: CreatureInstance
  readonly fireCreatureDeath: Mock<AttackHandlerDeps['fireCreatureDeath']>
  /** 준비값으로 실행 모듈을 부른다. `live`를 주면 그 엔트리로 준비값을 짓는다(재조회 실패 주입용). */
  readonly exec: (over?: {
    readonly live?: LiveCharacter | undefined
    readonly registered?: PlayerCombatState | undefined
  }) => readonly ServerEvent[]
}

export function arrange(
  skill: MeleeSkill,
  opts: {
    readonly character: Character
    readonly creature: CreatureInstance
    readonly rolls?: readonly number[]
    readonly inventory?: readonly ObjectInstance[]
    readonly carry?: CombatStateCarry
  },
): Run {
  const scripted = createScriptedMrand(opts.rolls ?? [])
  const observer = makeCharacter({ _id: OBSERVER, name: '구경꾼' })
  const h = setup({
    character: opts.character,
    inventory: opts.inventory ?? [],
    creatures: [opts.creature],
    others: [observer],
    carry: opts.carry ?? CARRY,
    rng: scripted.rng,
    invisibilityRelease: true,
  })
  const fireCreatureDeath = vi.fn(h.deps.fireCreatureDeath)
  const deps: AttackHandlerDeps = { ...h.deps, fireCreatureDeath }
  const exec: Run['exec'] = (over = {}) => {
    const live = 'live' in over ? over.live : h.liveRegistry.get(ACTOR)
    if (live === undefined) throw new Error('하네스: 공격자 미등록')
    const prepared: PreparedCreatureMeleeSkill = {
      actor,
      command: { type: 'skill:melee', skill, target: opts.creature.name, id: 'cmd-1' },
      now: NOW,
      room: h.room,
      live,
      flags: composeCharacterFlags(live.character, NOW),
      registered: 'registered' in over ? over.registered : h.combatRegistry.get(ACTOR),
      creature: opts.creature,
    }
    return normalizeHandlerEvents(executeCreatureMeleeSkill(deps, prepared))
  }
  return {
    h,
    deps,
    get calls() {
      return scripted.consumed().map(([min, max]) => [min, max] as const)
    },
    creature: opts.creature,
    fireCreatureDeath,
    exec,
  }
}

/** 등록 전투상태 — 기본은 공격자, 사람 대상 테스트는 피해자 id를 넘긴다. */
export const stateOf = (h: AttackHarness, id: string = ACTOR): PlayerCombatState => {
  const state = h.combatRegistry.get(id)
  if (state === undefined) throw new Error(`전투상태 미등록: ${id}`)
  return state
}

export const types = (events: readonly ServerEvent[]): string[] => events.map((e) => e.type)
export const observerEvents = (h: AttackHarness): ServerEvent[] =>
  receivedBy(h.sendToCharacter, OBSERVER)

export function rejected(message: string): ServerEvent {
  return { type: 'error', code: 'rule_rejected', message, correlationId: 'cmd-1' }
}
