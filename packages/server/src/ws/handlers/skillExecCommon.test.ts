import { describe, it, expect, vi, beforeEach } from 'vitest'
import { serverEventSchema, type ClientCommand, type ServerEvent } from 'shared'
import { composeCharacterFlags } from '../../character/flags.js'
import { projectRoomView } from '../../world/roomView.js'
import { actor, setup, type AttackHarness } from './attack.testutil.js'
import type { AttackHandlerDeps } from './combatHandlerDeps.js'
import {
  registerSkillState,
  releaseSkillInvisibility,
  respondSkill,
  startSkill,
  type SkillExecAttacker,
  type PreparedSkill,
} from './skillExecCommon.js'
import type { TurnCooldownResultEvent } from './turnCooldownSkillEvents.js'
import { strikeCreature } from './skillStrike.js'
import { ACTOR, CARRY, NOW, thief, tough } from './meleeSkillCreature.testutil.js'

/**
 * 직업 기술 실행 공통 단계의 일반화(turn-cooldown-skills D14, Story 4).
 *
 * 근접 기술 밖의 명령 타입(`skill:turnCooldown`)으로 준비값을 지어 공통 단계를 직접 부른다 — 투명 해제 원인 인자,
 * 원인 생략 시 기본값 `'skill'` 보존, 기술 결과 이벤트 응답(다른 이벤트는 타입 오류), 몬스터 타격 단계
 * (`strikeCreature`) export를 본다.
 * 근접 기술 동작 불변은 기존 근접 기술 테스트가 수정 없이 통과하는 것으로 본다.
 */

// 하네스가 `vi.mocked(composeCharacterFlags).mockClear()`를 부르므로 spy로 감싼다(실 구현 위임).
vi.mock('../../character/flags.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../character/flags.js')>()
  return { ...actual, composeCharacterFlags: vi.fn(actual.composeCharacterFlags) }
})

beforeEach(() => {
  vi.clearAllMocks()
})

type TurnCooldownCommand = Extract<ClientCommand, { type: 'skill:turnCooldown' }>

const COMMAND: TurnCooldownCommand = {
  type: 'skill:turnCooldown',
  skill: 'turn',
  target: '고블린',
  id: 'cmd-9',
}

interface Arranged {
  readonly h: AttackHarness
  readonly deps: AttackHandlerDeps
  readonly creature: ReturnType<typeof tough>
  readonly attacker: SkillExecAttacker<TurnCooldownCommand>
}

/** 투명(활성)·은신 도둑과 hp 500 몬스터 — 실 투명 해제 헬퍼·실 사망 seam(spy 위임). */
function arrange(over: { readonly invisible?: boolean } = {}): Arranged {
  const character = over.invisible === false ? thief({ buffs: {}, hidden: null }) : thief()
  const creature = tough()
  const h = setup({
    character,
    creatures: [creature],
    carry: CARRY,
    invisibilityRelease: true,
  })
  const deps: AttackHandlerDeps = { ...h.deps, fireCreatureDeath: vi.fn(h.deps.fireCreatureDeath) }
  const live = h.liveRegistry.get(ACTOR)
  if (live === undefined) throw new Error('하네스: 공격자 미등록')
  const prepared: PreparedSkill<TurnCooldownCommand> = {
    actor,
    command: COMMAND,
    now: NOW,
    room: h.room,
    live,
    flags: composeCharacterFlags(live.character, NOW),
    registered: h.combatRegistry.get(ACTOR),
  }
  return { h, deps, creature, attacker: startSkill(prepared) }
}

const turnResult = (died: boolean): TurnCooldownResultEvent => ({
  type: 'skill:turnCooldownResult',
  skill: 'turn',
  target: { instanceId: '1:c0', name: '고블린' },
  outcome: died ? 'destroyed' : 'damaged',
  damage: died ? 0 : 7,
  died,
})

describe('releaseSkillInvisibility — 해제 원인 인자', () => {
  it("원인 'turnCooldown'이면 활성 투명 해제 선두가 world:unveiled{cause:'turnCooldown'} 하나다", () => {
    const { deps, h, attacker } = arrange()

    releaseSkillInvisibility(deps, attacker, 'turnCooldown')

    expect(h.releaseInvisibility).toHaveBeenCalledWith(ACTOR, 'turnCooldown')
    expect(attacker.lead).toHaveLength(1)
    expect(attacker.lead[0]).toMatchObject({ type: 'world:unveiled', cause: 'turnCooldown' })
    expect(serverEventSchema.safeParse(attacker.lead[0]).success).toBe(true)
  })

  it("원인을 생략하면 지금처럼 'skill'이다(기본값 보존)", () => {
    const { deps, h, attacker } = arrange()

    releaseSkillInvisibility(deps, attacker)

    expect(h.releaseInvisibility).toHaveBeenCalledWith(ACTOR, 'skill')
    expect(attacker.lead).toHaveLength(1)
    expect(attacker.lead[0]).toMatchObject({ type: 'world:unveiled', cause: 'skill' })
  })

  it('투명이 아니면 선두가 비어 있다', () => {
    const { deps, h, attacker } = arrange({ invisible: false })

    releaseSkillInvisibility(deps, attacker, 'turnCooldown')

    expect(h.releaseInvisibility).toHaveBeenCalledWith(ACTOR, 'turnCooldown')
    expect(attacker.lead).toEqual([])
  })
})

describe('respondSkill — 기술 결과 이벤트', () => {
  it('skill:turnCooldownResult를 결과로 받아 [...lead, result, character:stats, ...tail]을 돌려준다', () => {
    const { deps, h, attacker } = arrange()
    releaseSkillInvisibility(deps, attacker, 'turnCooldown')
    registerSkillState(deps, attacker)
    const result = turnResult(false)
    const tail: ServerEvent[] = [{ type: 'world:room', ...projectRoomView(h.room, deps, ACTOR) }]

    const events = respondSkill(deps, attacker, result, tail)

    expect(Array.isArray(events)).toBe(true)
    const list = events as readonly ServerEvent[]
    expect(list.map((e) => e.type)).toEqual([
      'world:unveiled',
      'skill:turnCooldownResult',
      'character:stats',
      'world:room',
    ])
    expect(list[1]).toBe(result)
    expect(serverEventSchema.safeParse(list[1]).success).toBe(true)
  })

  it('꼬리를 생략하면 [...lead, result, character:stats]이다', () => {
    const { deps, attacker } = arrange({ invisible: false })
    registerSkillState(deps, attacker)

    const events = respondSkill(deps, attacker, turnResult(false)) as readonly ServerEvent[]

    expect(events.map((e) => e.type)).toEqual(['skill:turnCooldownResult', 'character:stats'])
  })

  it('기술 결과가 아닌 서버 이벤트는 타입 오류다(런타임은 거르지 않는다)', () => {
    const { deps, attacker } = arrange({ invisible: false })
    registerSkillState(deps, attacker)
    const other = {
      type: 'error',
      code: 'internal',
      message: '기술 결과 아님',
    } as const satisfies ServerEvent

    // @ts-expect-error — `result`는 두 기술의 결과 이벤트만 받는다.
    const events = respondSkill(deps, attacker, other) as readonly ServerEvent[]

    expect(events.map((e) => e.type)).toEqual(['error', 'character:stats'])
  })
})

describe('strikeCreature — export된 몬스터 타격 단계', () => {
  it('damage가 있으면 원장 ledger·피해 amount를 쌓고 생존이면 false다', () => {
    const { deps, h, creature, attacker } = arrange({ invisible: false })
    registerSkillState(deps, attacker)

    const { died } = strikeCreature(deps, attacker, creature, {
      succeeded: true,
      damage: { amount: 30, ledger: 40 },
    })

    expect(died).toBe(false)
    expect(creature.hpcur).toBe(500 - 30)
    expect(h.ledgers.for('1:c0').get(ACTOR)).toBe(40)
    expect(deps.fireCreatureDeath).not.toHaveBeenCalled()
  })

  it('처치 피해면 fireCreatureDeath를 1회 부르고 true다', () => {
    const { deps, h, creature, attacker } = arrange({ invisible: false })
    registerSkillState(deps, attacker)

    const { died } = strikeCreature(deps, attacker, creature, {
      succeeded: true,
      damage: { amount: 500, ledger: 500 },
    })

    expect(died).toBe(true)
    expect(deps.fireCreatureDeath).toHaveBeenCalledTimes(1)
    expect(deps.fireCreatureDeath).toHaveBeenCalledWith(creature, h.room, NOW)
    // 원장은 사망 seam이 분배 뒤 비우므로 hp만 본다.
    expect(creature.hpcur).toBeLessThan(1)
  })

  it('damage가 없으면 false이고 원장·hp·사망 seam을 건드리지 않는다', () => {
    const { deps, h, creature, attacker } = arrange({ invisible: false })
    registerSkillState(deps, attacker)

    const { died } = strikeCreature(deps, attacker, creature, { succeeded: true })

    expect(died).toBe(false)
    expect(creature.hpcur).toBe(500)
    expect(h.ledgers.for('1:c0').get(ACTOR)).toBeUndefined()
    expect(deps.fireCreatureDeath).not.toHaveBeenCalled()
  })
})
