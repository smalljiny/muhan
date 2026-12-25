import { describe, it, expect, vi } from 'vitest'
import {
  SPELL_NO,
  type Character,
  type ClientCommand,
  type CreatureInstance,
  type ServerEvent,
} from 'shared'

// 굴림 결정성 — `castSupportLiveWorld.integration.test.ts`와 같은 문서화된 예외(defaultCombatRng export만 교체).
vi.mock('../combat/dice.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../combat/dice.js')>()
  const { combatRngScript } = await import('./scriptedCombatRng.testutil.js')
  return { ...actual, defaultCombatRng: combatRngScript.rng }
})

import { combatRngScript } from './scriptedCombatRng.testutil.js'
import {
  ARENA,
  START_TICK,
  expectAllSentWireValid,
  monster,
  only,
  player,
  useTrackedHarness,
  type LiveWorldHarness,
} from './creatureTickLiveWorld.testutil.js'
import { DM, INVINCIBLE, MAGE, SUB_DM } from '../combat/constants.js'
import { toCaster } from '../magic/caster.js'
import { spellCooldownSeconds } from '../magic/castCooldown.js'
import { spellFailChance } from '../magic/spellFail.js'
import {
  F_ISSET,
  F_SET,
  MBEFUD,
  MBLIND,
  MCHARM,
  MFEARS,
  MNOCHA,
  MPERMT,
  MSILNC,
  MUNKIL,
} from '../world/hexFlags.js'
import { RSUVIV } from '../world/moveGates.js'
import { roomFlags } from '../world/roomFixtures.testutil.js'
import { castCommand, knownSpells, nameOf } from './castFixtures.testutil.js'
import { createCommandRegistry, dispatch } from './router.js'
import { createNoopChannelAdapter } from './noopChannelAdapter.js'
import { createPermissivePermissionAdapter } from './permissivePermissionAdapter.js'

/**
 * 디버프 시전 라이브 통합 테스트(스펙 G4·Story 5) — 프로덕션 조립(`wiring.castDeps`)을 라우터 레지스트리로 꺼낸
 * `progress:cast` 핸들러가 디버프 경로(`handlers/castDebuff.ts`)로 몬스터에 효과를 반영하고, 결과별로 마나·
 * 대기시간(D9)·적대 등록(D10)·관찰자 통지(D11)·저장 마킹이 달라지는지를 boot 순서 하네스로 관통한다.
 *
 * 공통 전제: 시전자 A·관찰자 B·몬스터 VICTIM(비선공, level 3, 경험치 1000)은 모두 ARENA에 있다. A의 시드
 * 능력치 int 10 → bonus 0. MAGE level 7 spell_fail chance 85(굴림 1 성공·100 실패). SUB_DM·DM·INVINCIBLE은
 * chance 표 밖이라 spell_fail을 굴리지 않는다(magic.md D6). 시계는 하네스 단일 틱(START_TICK)이다.
 *
 * 굴림 예산(시나리오별 — `debuff_cast.json` 행과 같은 순서):
 * - 혼동 MAGE: spell_fail 1 + dice(2,6) 2 = 3. failed는 spell_fail 1.
 * - 실명·봉합구 SUB_DM: 0.
 * - 공포 MAGE: dur rng(1,30) 1 + spell_fail 1 = 2. INVINCIBLE은 dur 1.
 * - 이혼대법 MAGE: dur rng(1,30) 1(반탄도 굴린다).
 * - 백치술 DM L20: dice(5,5,1) 5.
 * - 대상 거부: 0.
 */

const A = 'char-a'
const B = 'char-b'
const A_NAME = '시전자'
const B_NAME = '구경꾼'
const VICTIM = `${ARENA}:c0`
const VICTIM_NAME = '고블린'
const VICTIM_EXP = 1000
const CASTER_MP = 40

const ALL_DEBUFF = [
  SPELL_NO.SBEFUD,
  SPELL_NO.SBLIND,
  SPELL_NO.SFEARS,
  SPELL_NO.SSILNC,
  SPELL_NO.SCHARM,
  SPELL_NO.SDREXP,
] as const

const harness = useTrackedHarness()

function caster(cls: number, overrides: Partial<Character> = {}): Character {
  return player(A, A_NAME, ARENA, {
    class: cls,
    mpCurrent: CASTER_MP,
    spells: knownSpells(...ALL_DEBUFF),
    ...overrides,
  })
}

function victim(overrides: Partial<CreatureInstance> = {}): CreatureInstance {
  return monster(VICTIM, VICTIM_NAME, { experience: VICTIM_EXP, ...overrides })
}

/** 하네스를 만들고 A·B를 입장시킨 뒤 송신·저장 기록을 비운다. */
async function enterArena(
  seed: Character,
  creature: CreatureInstance | readonly CreatureInstance[] = victim(),
  arenaFlags?: readonly number[],
): Promise<LiveWorldHarness> {
  const h = harness({
    arenaCreatures: Array.isArray(creature) ? creature : [creature],
    seeds: [seed, player(B, B_NAME, ARENA)],
    ...(arenaFlags === undefined ? {} : { arenaFlags }),
  })
  await h.enter(A)
  await h.enter(B)
  h.clearSent()
  h.markDirty.mockClear()
  return h
}

/** wiring의 `castDeps`로 등록한 레지스트리에 시전 명령을 디스패치한다. */
function cast(h: LiveWorldHarness, command: ClientCommand): readonly ServerEvent[] {
  const registry = createCommandRegistry(createNoopChannelAdapter({ info: vi.fn() }), {
    cast: h.wiring.castDeps,
  })
  const result = dispatch(
    registry,
    command,
    { accountId: `acct-${A}`, characterId: A },
    createPermissivePermissionAdapter(),
  )
  expect(result.outcome).toBe('handled')
  return result.events
}

function victimOf(h: LiveWorldHarness): CreatureInstance {
  const creature = h.creatureIn(h.arena, VICTIM)
  if (creature === undefined) throw new Error('VICTIM 없음')
  return creature
}

/** A 문서의 저장 마킹 횟수. */
function savesOfA(h: LiveWorldHarness): number {
  return h.markDirty.mock.calls.filter(([col, id]) => col === 'characters' && id === A).length
}

function observedByB(h: LiveWorldHarness): ServerEvent[] {
  return h.eventsFor(B).filter((e) => e.type === 'magic:debuffObserved')
}

/** 굴림을 큐에 싣고 시전한 뒤 소비 수·잔여 0을 단언한다(빈 큐 공허 통과 방지 — 기대 수를 함께 본다). */
function castWithRolls(
  h: LiveWorldHarness,
  command: ClientCommand,
  rolls: readonly number[],
): readonly ServerEvent[] {
  combatRngScript.load([...rolls])
  const events = cast(h, command)
  expect(combatRngScript.consumed()).toHaveLength(rolls.length)
  expect(combatRngScript.remaining()).toBe(0)
  return events
}

const target = { target: VICTIM_NAME }

// ── applied ─────────────────────────────────────────────────────────────────

interface AppliedCase {
  readonly label: string
  readonly spellNo: number
  readonly cls: number
  readonly level?: number
  readonly rolls: readonly number[]
  readonly effect: string
  readonly manaCost: number
  readonly enmity: boolean
  readonly check: (creature: CreatureInstance) => void
}

const APPLIED: readonly AppliedCase[] = [
  {
    label: '혼동 MAGE',
    spellNo: SPELL_NO.SBEFUD,
    cls: MAGE,
    rolls: [1, 3, 4],
    effect: 'befuddle',
    manaCost: 10,
    enmity: true,
    // dur = bonus 0 + 3 + 4 = 7.
    check: (c) => {
      expect(F_ISSET(c.flags, MBEFUD)).toBe(true)
      expect(c.befuddledUntil).toBe(START_TICK + 7)
    },
  },
  {
    label: '실명 SUB_DM',
    spellNo: SPELL_NO.SBLIND,
    cls: SUB_DM,
    rolls: [],
    effect: 'blind',
    manaCost: 15,
    enmity: true,
    check: (c) => expect(F_ISSET(c.flags, MBLIND)).toBe(true),
  },
  {
    label: '공포 MAGE',
    spellNo: SPELL_NO.SFEARS,
    cls: MAGE,
    rolls: [5, 1],
    effect: 'fear',
    manaCost: 15,
    enmity: true,
    check: (c) => expect(F_ISSET(c.flags, MFEARS)).toBe(true),
  },
  {
    label: '봉합구 SUB_DM',
    spellNo: SPELL_NO.SSILNC,
    cls: SUB_DM,
    rolls: [],
    effect: 'silence',
    manaCost: 12,
    enmity: true,
    check: (c) => expect(F_ISSET(c.flags, MSILNC)).toBe(true),
  },
  {
    label: '이혼대법 MAGE(level 7 ≥ 3)',
    spellNo: SPELL_NO.SCHARM,
    cls: MAGE,
    rolls: [10],
    effect: 'charm',
    manaCost: 15,
    enmity: false,
    // dur = 300 + 10*10 = 400.
    check: (c) => {
      expect(F_ISSET(c.flags, MCHARM)).toBe(true)
      expect(c.charmedUntil).toBe(START_TICK + 400)
    },
  },
  {
    label: '백치술 DM L20',
    spellNo: SPELL_NO.SDREXP,
    cls: DM,
    level: 20,
    rolls: [1, 1, 1, 1, 1],
    effect: 'drainExp',
    manaCost: 0,
    enmity: false,
    // L4 = 5, dice(5,5,1) = 6 → loss 180.
    check: (c) => expect(c.experience).toBe(VICTIM_EXP - 180),
  },
]

describe('디버프 시전 라이브 — applied', () => {
  it.each(APPLIED)('$label: 효과·적대·대기시간·관찰자·저장이 반영된다', async (c) => {
    const h = await enterArena(caster(c.cls, c.level === undefined ? {} : { level: c.level }))
    expect(toCaster(h.state(A)).intBonus).toBe(0)
    expect(h.state(A).nextCastAt).toBe(0)

    const events = castWithRolls(h, castCommand(nameOf(c.spellNo), target), c.rolls)

    expect(events.map((e) => e.type)).toEqual(['magic:cast', 'character:stats'])
    expect(only(events, 'magic:cast')).toEqual({
      type: 'magic:cast',
      outcome: 'debuffed',
      spellName: nameOf(c.spellNo),
      targetName: VICTIM_NAME,
      effect: c.effect,
      resisted: false,
    })
    expect(only(events, 'character:stats').mpCurrent).toBe(CASTER_MP - c.manaCost)
    expect(h.live(A).mpCurrent).toBe(CASTER_MP - c.manaCost)
    expect(h.state(A).mpCurrent).toBe(CASTER_MP - c.manaCost)
    const creature = victimOf(h)
    c.check(creature)
    expect(creature.enemies).toEqual(c.enmity ? [A] : [])
    expect(h.state(A).nextCastAt).toBe(START_TICK + spellCooldownSeconds(c.cls))
    expect(savesOfA(h)).toBe(1)
    expect(h.lastSaved(A)?.mpCurrent).toBe(CASTER_MP - c.manaCost)
    expect(observedByB(h)).toEqual([
      {
        type: 'magic:debuffObserved',
        actor: { characterId: A, name: A_NAME },
        spellName: nameOf(c.spellNo),
        effect: c.effect,
        targetName: VICTIM_NAME,
        resisted: false,
      },
    ])
    expect(h.eventsFor(A)).toEqual([])
    expectAllSentWireValid(h)
  })
})

// ── failed·resisted ─────────────────────────────────────────────────────────

/** 실패·반탄 공통 — MP만 차감, 대기시간 불변, 적대 빈 배열, 저장 1회. */
function expectSpentOnly(h: LiveWorldHarness, manaCost: number): void {
  expect(h.live(A).mpCurrent).toBe(CASTER_MP - manaCost)
  expect(h.state(A).mpCurrent).toBe(CASTER_MP - manaCost)
  expect(h.state(A).nextCastAt).toBe(0)
  expect(victimOf(h).enemies).toEqual([])
  expect(savesOfA(h)).toBe(1)
}

describe('디버프 시전 라이브 — failed·resisted', () => {
  it('혼동 failed(MAGE spell_fail 100): MP −10, 대기시간 불변, 몬스터 불변, B 수신 없음', async () => {
    const h = await enterArena(caster(MAGE))
    expect(spellFailChance(MAGE, h.state(A).level, 0)).toBe(85)

    const events = castWithRolls(h, castCommand(nameOf(SPELL_NO.SBEFUD), target), [100])

    expect(only(events, 'magic:cast')).toEqual({
      type: 'magic:cast',
      outcome: 'failed',
      spellName: nameOf(SPELL_NO.SBEFUD),
    })
    expectSpentOnly(h, 10)
    expect(victimOf(h)).toEqual(victim())
    expect(h.eventsFor(B)).toEqual([])
    expectAllSentWireValid(h)
  })

  it.each([
    ['MAGE', MAGE, [5, 1]],
    ['INVINCIBLE', INVINCIBLE, [5]],
  ] as const)(
    '공포 resisted(MPERMT, %s): MP −15, 굴림 수가 클래스별로 다르고 B 수신 없음',
    async (_label, cls, rolls) => {
      const h = await enterArena(caster(cls), victim({ flags: F_SET(victim().flags, MPERMT) }))

      const events = castWithRolls(h, castCommand(nameOf(SPELL_NO.SFEARS), target), rolls)

      expect(only(events, 'magic:cast')).toMatchObject({
        outcome: 'debuffed',
        effect: 'fear',
        resisted: true,
      })
      expectSpentOnly(h, 15)
      expect(F_ISSET(victimOf(h).flags, MFEARS)).toBe(false)
      expect(h.eventsFor(B)).toEqual([])
      expectAllSentWireValid(h)
    },
  )

  it('공포 failed(MPERMT 대상 + MAGE spell_fail 100): 면역보다 spell_fail이 먼저, MP −15, B 수신 없음', async () => {
    // 오라클 magic8.c:329-339 — dur 굴림 → spell_fail 실패면 return 0. MPERMT 면역(:390-393)은 그 뒤다.
    const creature = victim({ flags: F_SET(victim().flags, MPERMT) })
    const h = await enterArena(caster(MAGE), creature)

    const events = castWithRolls(h, castCommand(nameOf(SPELL_NO.SFEARS), target), [5, 100])

    expect(only(events, 'magic:cast')).toEqual({
      type: 'magic:cast',
      outcome: 'failed',
      spellName: nameOf(SPELL_NO.SFEARS),
    })
    expectSpentOnly(h, 15)
    expect(victimOf(h)).toEqual(creature)
    expect(h.eventsFor(B)).toEqual([])
    expectAllSentWireValid(h)
  })

  it.each([
    ['대상 레벨 8 > A 레벨 7', { level: 8 }],
    ['MNOCHA', { flags: F_SET(victim().flags, MNOCHA) }],
  ] as const)(
    '이혼대법 resisted(%s): MP −15, 대기시간·적대 불변, B가 반탄 통지를 받는다',
    async (_label, overrides) => {
      const h = await enterArena(caster(MAGE), victim(overrides))

      const events = castWithRolls(h, castCommand(nameOf(SPELL_NO.SCHARM), target), [10])

      expect(only(events, 'magic:cast')).toMatchObject({
        outcome: 'debuffed',
        effect: 'charm',
        resisted: true,
      })
      expectSpentOnly(h, 15)
      expect(F_ISSET(victimOf(h).flags, MCHARM)).toBe(false)
      expect(observedByB(h)).toEqual([
        {
          type: 'magic:debuffObserved',
          actor: { characterId: A, name: A_NAME },
          spellName: nameOf(SPELL_NO.SCHARM),
          effect: 'charm',
          targetName: VICTIM_NAME,
          resisted: true,
        },
      ])
      expectAllSentWireValid(h)
    },
  )
})

// ── 대상 거부 ───────────────────────────────────────────────────────────────

describe('디버프 시전 라이브 — 대상 거부는 아무것도 바꾸지 않는다', () => {
  it.each([
    ['이름 없음', victim(), { target: '없는것' }, '그런 사람이 존재하지 않습니다.'],
    [
      'MUNKIL(MMALES 없음)',
      victim({ flags: F_SET(victim().flags, MUNKIL) }),
      target,
      '당신은 그녀를 해칠수 없습니다.',
    ],
    ['다른 사람 B 한글 1자(D8)', victim(), { target: '구' }, '그런 사람이 존재하지 않습니다.'],
    ['자기 이름', victim(), { target: A_NAME }, '그런 사람이 존재하지 않습니다.'],
    ['대상 생략', victim(), {}, '아직 쓸 수 없는 주문입니다.'],
  ] as const)('%s → error{rule_rejected} 1개', async (_label, creature, extra, message) => {
    const h = await enterArena(caster(MAGE), creature)
    const before = structuredClone(victimOf(h))

    const events = castWithRolls(
      h,
      castCommand(nameOf(SPELL_NO.SBEFUD), { ...extra, id: 'q1' }),
      [],
    )

    expect(events).toEqual([{ type: 'error', code: 'rule_rejected', message, correlationId: 'q1' }])
    expect(h.live(A).mpCurrent).toBe(CASTER_MP)
    expect(h.state(A).mpCurrent).toBe(CASTER_MP)
    expect(h.state(A).nextCastAt).toBe(0)
    expect(victimOf(h)).toEqual(before)
    expect(savesOfA(h)).toBe(0)
    expect(h.allSent()).toEqual([])
  })
})

// ── 라이브 배선 대상 해석(playerFirst·RSUVIV·서수) ──────────────────────────

/** 거부 공통 — 응답은 error 1개, MP·대기시간·저장·송신 불변. */
function expectRejectedUntouched(
  h: LiveWorldHarness,
  events: readonly ServerEvent[],
  message: string,
): void {
  expect(events).toEqual([{ type: 'error', code: 'rule_rejected', message, correlationId: 'q1' }])
  expect(h.live(A).mpCurrent).toBe(CASTER_MP)
  expect(h.state(A).mpCurrent).toBe(CASTER_MP)
  expect(h.state(A).nextCastAt).toBe(0)
  expect(savesOfA(h)).toBe(0)
  expect(h.allSent()).toEqual([])
}

describe('디버프 시전 라이브 — 라이브 리졸버 관통', () => {
  it('이혼대법(playerFirst): 같은 이름의 사람 B와 몬스터가 있으면 사람 B에게 걸리고 몬스터는 그대로다', async () => {
    const twin = victim({ name: B_NAME })
    const h = await enterArena(caster(MAGE), twin)
    const before = structuredClone(victimOf(h))

    const events = castWithRolls(
      h,
      castCommand(nameOf(SPELL_NO.SCHARM), { target: B_NAME, id: 'q1' }),
      [10],
    )

    expect(only(events, 'magic:cast')).toMatchObject({
      outcome: 'debuffed',
      effect: 'charm',
      targetName: B_NAME,
    })
    expect(h.state(A).charmedPlayers).toEqual([B])
    expect(h.state(B).charmedUntil).toBeGreaterThan(0)
    expect(victimOf(h)).toEqual(before)
    expectAllSentWireValid(h)
  })

  it('이혼대법: RSUVIV(대련장) 방이면 arena 문구로 거부', async () => {
    const h = await enterArena(caster(MAGE), victim(), roomFlags(RSUVIV))
    const before = structuredClone(victimOf(h))

    const events = castWithRolls(
      h,
      castCommand(nameOf(SPELL_NO.SCHARM), { ...target, id: 'q1' }),
      [],
    )

    expectRejectedUntouched(h, events, '대련장에서는 이 주문을 사용할 수 없습니다.')
    expect(victimOf(h)).toEqual(before)
  })

  it('백치술 DM L20: 서수 2 지목은 같은 이름의 둘째 몬스터에 적용된다(D5)', async () => {
    const SECOND = `${ARENA}:c1`
    const SECOND_EXP = 2000
    const first = victim()
    const second = monster(SECOND, VICTIM_NAME, { experience: SECOND_EXP })
    const h = await enterArena(caster(DM, { level: 20 }), [first, second])

    // L4 = 5, dice(5,5,1) = 6 → loss 180.
    const events = castWithRolls(
      h,
      castCommand(nameOf(SPELL_NO.SDREXP), { ...target, ordinal: 2 }),
      [1, 1, 1, 1, 1],
    )

    expect(only(events, 'magic:cast')).toMatchObject({
      outcome: 'debuffed',
      effect: 'drainExp',
      targetName: VICTIM_NAME,
      resisted: false,
    })
    expect(h.creatureIn(h.arena, SECOND)?.experience).toBe(SECOND_EXP - 180)
    expect(victimOf(h)).toEqual(first)
    expectAllSentWireValid(h)
  })
})
