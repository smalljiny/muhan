import { describe, it, expect, vi } from 'vitest'
import {
  SPELL_NO,
  type Character,
  type ClientCommand,
  type CreatureInstance,
  type ServerEvent,
} from 'shared'

// 굴림 결정성 — `castDebuffLiveWorld.integration.test.ts`와 같은 문서화된 예외(defaultCombatRng export만 교체).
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
import { DM, MAGE } from '../combat/constants.js'
import { toCaster } from '../magic/caster.js'
import { spellCooldownSeconds } from '../magic/castCooldown.js'
import { spellFailChance } from '../magic/spellFail.js'
import { castCommand, knownSpells, nameOf } from './castFixtures.testutil.js'
import { createCommandRegistry, dispatch } from './router.js'
import { createNoopChannelAdapter } from './noopChannelAdapter.js'
import { createPermissivePermissionAdapter } from './permissivePermissionAdapter.js'

/**
 * 버프 시전 라이브 통합 테스트(#229 스펙 G5·Story 13) — 프로덕션 조립(`wiring.castDeps`)을 라우터 레지스트리로 꺼낸
 * `progress:cast` 핸들러가 버프 경로(`handlers/castBuff.ts`)로 자기·같은 방 플레이어에게 버프를 반영하고, 결과별로
 * 마나·대기시간(D7)·대상/관찰자 통지(D20)·저장 마킹이 달라지는지를 boot 순서 하네스로 관통한다.
 *
 * 공통 전제: 시전자 A(MAGE level 7, 14종 습득, MP 50)·B·C는 모두 ARENA에 있다. 시드 int 10 → bonus 0. MAGE level 7
 * spell_fail chance = trunc(10/4)*5 + 75 = 85(굴림 1 성공·100 실패). DM은 chance 표 밖이라 굴리지 않는다. RPMEXT 없음.
 * 시계는 하네스 단일 틱(START_TICK)이다.
 *
 * 굴림 예산: spell_fail 1(선악감지·DM 0). 은둔법 전투 중 거부도 spell_fail 1. 대상 거부는 0.
 */

const A = 'char-a'
const B = 'char-b'
const C = 'char-c'
const A_NAME = '시전자'
const B_NAME = '받는이'
const C_NAME = '구경꾼'
const MOB = `${ARENA}:c0`
const MOB_NAME = '고블린'
const CASTER_MP = 50
const CAST_OK = 1
const CAST_FAIL = 100

const ALL_BUFF = [
  SPELL_NO.SLIGHT,
  SPELL_NO.SPROTE,
  SPELL_NO.SBLESS,
  SPELL_NO.SINVIS,
  SPELL_NO.SDINVI,
  SPELL_NO.SDMAGI,
  SPELL_NO.SLEVIT,
  SPELL_NO.SRFIRE,
  SPELL_NO.SFLYSP,
  SPELL_NO.SRMAGI,
  SPELL_NO.SKNOWA,
  SPELL_NO.SRCOLD,
  SPELL_NO.SBRWAT,
  SPELL_NO.SSSHLD,
] as const

const harness = useTrackedHarness()

function caster(overrides: Partial<Character> = {}): Character {
  return player(A, A_NAME, ARENA, {
    class: MAGE,
    mpCurrent: CASTER_MP,
    spells: knownSpells(...ALL_BUFF),
    ...overrides,
  })
}

/** 하네스를 만들고 A·B·C를 입장시킨 뒤 송신·저장 기록을 비운다. */
async function enterArena(
  options: {
    readonly a?: Character
    readonly b?: Character
    readonly creatures?: readonly CreatureInstance[]
  } = {},
): Promise<LiveWorldHarness> {
  const h = harness({
    arenaCreatures: options.creatures ?? [],
    seeds: [options.a ?? caster(), options.b ?? player(B, B_NAME, ARENA), player(C, C_NAME, ARENA)],
  })
  await h.enter(A)
  await h.enter(B)
  await h.enter(C)
  h.clearSent()
  h.markDirty.mockClear()
  return h
}

/** wiring의 `castDeps`로 등록한 레지스트리에 A의 시전 명령을 디스패치한다. */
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

function savesOf(h: LiveWorldHarness, id: string): number {
  return h.markDirty.mock.calls.filter(([col, cid]) => col === 'characters' && cid === id).length
}

function buffUntil(character: Character | undefined, spellNo: number): number | undefined {
  return character?.buffs?.[String(spellNo)]?.until
}

function ofType<T extends ServerEvent['type']>(
  h: LiveWorldHarness,
  id: string,
  type: T,
): Extract<ServerEvent, { type: T }>[] {
  return h.eventsFor(id).filter((e): e is Extract<ServerEvent, { type: T }> => e.type === type)
}

const actorA = { characterId: A, name: A_NAME }

// ── 주문별 자기 적용 ────────────────────────────────────────────────────────

interface SelfCase {
  readonly label: string
  readonly spellNo: number
  readonly effect: string
  readonly manaCost: number
  readonly rolls: readonly number[]
  /** 손계산 dur(초) — A6 §6 표준식·§11 복원식, MAGE L7(L4=2)·B=0·RPMEXT 없음. */
  readonly dur: number
}

// 표준: MAX(300, 1200+0) = 1200. MAGE 클래스 보너스(은둔법·은둔감지술·주문감지술): +60*L4 = +120 → 1320.
// 발광: 300 + L4*300 = 900. 부양술: MAX(300, 2400+0) = 2400.
const SELF_CASES: readonly SelfCase[] = [
  {
    label: '발광',
    spellNo: SPELL_NO.SLIGHT,
    effect: 'light',
    manaCost: 5,
    rolls: [CAST_OK],
    dur: 900,
  },
  {
    label: '수호진',
    spellNo: SPELL_NO.SPROTE,
    effect: 'protection',
    manaCost: 10,
    rolls: [CAST_OK],
    dur: 1200,
  },
  {
    label: '성현진',
    spellNo: SPELL_NO.SBLESS,
    effect: 'bless',
    manaCost: 10,
    rolls: [CAST_OK],
    dur: 1200,
  },
  {
    label: '은둔법',
    spellNo: SPELL_NO.SINVIS,
    effect: 'invisibility',
    manaCost: 15,
    rolls: [CAST_OK],
    dur: 1320,
  },
  {
    label: '은둔감지술',
    spellNo: SPELL_NO.SDINVI,
    effect: 'detectInvisible',
    manaCost: 10,
    rolls: [CAST_OK],
    dur: 1320,
  },
  {
    label: '주문감지술',
    spellNo: SPELL_NO.SDMAGI,
    effect: 'detectMagic',
    manaCost: 10,
    rolls: [CAST_OK],
    dur: 1320,
  },
  {
    label: '부양술',
    spellNo: SPELL_NO.SLEVIT,
    effect: 'levitate',
    manaCost: 10,
    rolls: [CAST_OK],
    dur: 2400,
  },
  {
    label: '방열진',
    spellNo: SPELL_NO.SRFIRE,
    effect: 'resistFire',
    manaCost: 12,
    rolls: [CAST_OK],
    dur: 1200,
  },
  {
    label: '비상술',
    spellNo: SPELL_NO.SFLYSP,
    effect: 'fly',
    manaCost: 15,
    rolls: [CAST_OK],
    dur: 1200,
  },
  {
    label: '보마진',
    spellNo: SPELL_NO.SRMAGI,
    effect: 'resistMagic',
    manaCost: 12,
    rolls: [CAST_OK],
    dur: 1200,
  },
  {
    label: '선악감지',
    spellNo: SPELL_NO.SKNOWA,
    effect: 'knowAlignment',
    manaCost: 6,
    rolls: [],
    dur: 1200,
  },
  {
    label: '방한진',
    spellNo: SPELL_NO.SRCOLD,
    effect: 'resistCold',
    manaCost: 12,
    rolls: [CAST_OK],
    dur: 1200,
  },
  {
    label: '수생술',
    spellNo: SPELL_NO.SBRWAT,
    effect: 'breatheWater',
    manaCost: 12,
    rolls: [CAST_OK],
    dur: 1200,
  },
  {
    label: '지방호',
    spellNo: SPELL_NO.SSSHLD,
    effect: 'earthShield',
    manaCost: 12,
    rolls: [CAST_OK],
    dur: 1200,
  },
]

describe('버프 시전 라이브 — 주문별 자기 적용', () => {
  it.each(SELF_CASES)('$label: buffed{self}·dur·MP·대기시간·저장 1회·B·C 관찰 1건', async (c) => {
    const h = await enterArena()
    // 결정성 전제 — int bonus 0, MAGE L7 chance 85(굴림 1 성공), 대기시간 0에서 시작.
    expect(toCaster(h.state(A)).intBonus).toBe(0)
    expect(spellFailChance(MAGE, h.state(A).level, 0)).toBe(85)
    expect(h.state(A).nextCastAt).toBe(0)

    const events = castWithRolls(h, castCommand(nameOf(c.spellNo)), c.rolls)

    expect(events.map((e) => e.type)).toEqual(['magic:cast', 'character:stats'])
    expect(only(events, 'magic:cast')).toEqual({
      type: 'magic:cast',
      outcome: 'buffed',
      spellName: nameOf(c.spellNo),
      target: { kind: 'self' },
      effect: c.effect,
      extended: false,
    })
    expect(only(events, 'character:stats').mpCurrent).toBe(CASTER_MP - c.manaCost)
    expect(buffUntil(h.live(A), c.spellNo)).toBe(START_TICK + c.dur)
    expect(buffUntil(h.lastSaved(A), c.spellNo)).toBe(START_TICK + c.dur)
    expect(h.live(A).mpCurrent).toBe(CASTER_MP - c.manaCost)
    expect(h.state(A).mpCurrent).toBe(CASTER_MP - c.manaCost)
    expect(h.lastSaved(A)?.mpCurrent).toBe(CASTER_MP - c.manaCost)
    expect(h.state(A).nextCastAt).toBe(START_TICK + spellCooldownSeconds(MAGE))
    expect(savesOf(h, A)).toBe(1)
    const observed = {
      type: 'magic:buffObserved',
      actor: actorA,
      spellName: nameOf(c.spellNo),
      effect: c.effect,
      target: { kind: 'self' },
    }
    expect(ofType(h, B, 'magic:buffObserved')).toEqual([observed])
    expect(ofType(h, C, 'magic:buffObserved')).toEqual([observed])
    expect(h.eventsFor(A)).toEqual([])
    expectAllSentWireValid(h)
  })

  it('수호진 DM: chance 표 밖이라 굴림 0으로 적용된다', async () => {
    const h = await enterArena({ a: caster({ class: DM }) })
    expect(spellFailChance(DM, h.state(A).level, 0)).toBeNull()

    const events = castWithRolls(h, castCommand(nameOf(SPELL_NO.SPROTE)), [])

    expect(only(events, 'magic:cast')).toMatchObject({ outcome: 'buffed', effect: 'protection' })
    expect(buffUntil(h.live(A), SPELL_NO.SPROTE)).toBe(START_TICK + 1200)
    expect(h.state(A).nextCastAt).toBe(START_TICK + spellCooldownSeconds(DM))
    expectAllSentWireValid(h)
  })
})

// ── 타인 적용·수호진 AC·발광 대상 무시 ──────────────────────────────────────

describe('버프 시전 라이브 — 타인 적용', () => {
  it('수호진 A→B: B buffReceived{actor A}, C buffObserved{player B}, B 문서 버프·저장 1회', async () => {
    const h = await enterArena()

    const events = castWithRolls(h, castCommand(nameOf(SPELL_NO.SPROTE), { target: B_NAME }), [
      CAST_OK,
    ])

    expect(events.map((e) => e.type)).toEqual(['magic:cast', 'character:stats'])
    expect(only(events, 'magic:cast')).toEqual({
      type: 'magic:cast',
      outcome: 'buffed',
      spellName: nameOf(SPELL_NO.SPROTE),
      target: { kind: 'player', name: B_NAME },
      effect: 'protection',
      extended: false,
    })
    expect(h.eventsFor(B)).toEqual([
      {
        type: 'magic:buffReceived',
        actor: actorA,
        spellName: nameOf(SPELL_NO.SPROTE),
        effect: 'protection',
      },
    ])
    expect(h.eventsFor(C)).toEqual([
      {
        type: 'magic:buffObserved',
        actor: actorA,
        spellName: nameOf(SPELL_NO.SPROTE),
        effect: 'protection',
        target: { kind: 'player', name: B_NAME },
      },
    ])
    expect(h.eventsFor(A)).toEqual([])
    expect(buffUntil(h.live(B), SPELL_NO.SPROTE)).toBe(START_TICK + 1200)
    expect(buffUntil(h.lastSaved(B), SPELL_NO.SPROTE)).toBe(START_TICK + 1200)
    expect(buffUntil(h.live(A), SPELL_NO.SPROTE)).toBeUndefined()
    expect(savesOf(h, B)).toBe(1)
    expect(savesOf(h, A)).toBe(1)
    expect(h.state(A).mpCurrent).toBe(CASTER_MP - 10)
    expect(h.state(A).nextCastAt).toBe(START_TICK + spellCooldownSeconds(MAGE))
    expectAllSentWireValid(h)
  })

  it('수호진 AC(D8): 전투 중인 B의 등록 전투상태 AC가 시전 전후로 바뀐다', async () => {
    const h = await enterArena({ creatures: [monster(MOB, MOB_NAME, { enemies: [B] })] })
    const before = h.state(B).armor

    castWithRolls(h, castCommand(nameOf(SPELL_NO.SPROTE), { target: B_NAME }), [CAST_OK])

    const after = h.state(B).armor
    // 원본 computeAc는 protection이면 10을 뺀다(shared/src/oracle/computeAc.ts)
    expect(after).toBe(before - 10)
    expect(h.creatureIn(h.arena, MOB)?.enemies).toEqual([B])
    expectAllSentWireValid(h)
  })

  it('발광 target B: 대상 인자를 무시하고 A 자신에게 걸린다, B 버프 없음', async () => {
    const h = await enterArena()

    const events = castWithRolls(h, castCommand(nameOf(SPELL_NO.SLIGHT), { target: B_NAME }), [
      CAST_OK,
    ])

    expect(only(events, 'magic:cast')).toMatchObject({
      outcome: 'buffed',
      target: { kind: 'self' },
    })
    expect(buffUntil(h.live(A), SPELL_NO.SLIGHT)).toBe(START_TICK + 900)
    expect(buffUntil(h.live(B), SPELL_NO.SLIGHT)).toBeUndefined()
    expect(ofType(h, B, 'magic:buffReceived')).toEqual([])
    expect(ofType(h, B, 'magic:buffObserved')).toEqual([
      {
        type: 'magic:buffObserved',
        actor: actorA,
        spellName: nameOf(SPELL_NO.SLIGHT),
        effect: 'light',
        target: { kind: 'self' },
      },
    ])
    expect(savesOf(h, B)).toBe(0)
    expectAllSentWireValid(h)
  })
})

// ── failed·rejected ─────────────────────────────────────────────────────────

describe('버프 시전 라이브 — failed·은둔법 전투 중 rejected', () => {
  it('수호진 A→B failed(굴림 100): MP −10, 대기시간 불변, B 버프 없음, B·C 수신 0', async () => {
    const h = await enterArena()

    const events = castWithRolls(h, castCommand(nameOf(SPELL_NO.SPROTE), { target: B_NAME }), [
      CAST_FAIL,
    ])

    expect(events.map((e) => e.type)).toEqual(['magic:cast', 'character:stats'])
    expect(only(events, 'magic:cast')).toEqual({
      type: 'magic:cast',
      outcome: 'failed',
      spellName: nameOf(SPELL_NO.SPROTE),
    })
    expect(h.live(A).mpCurrent).toBe(CASTER_MP - 10)
    expect(h.state(A).mpCurrent).toBe(CASTER_MP - 10)
    expect(h.state(A).nextCastAt).toBe(0)
    expect(savesOf(h, A)).toBe(1)
    expect(buffUntil(h.live(B), SPELL_NO.SPROTE)).toBeUndefined()
    expect(savesOf(h, B)).toBe(0)
    expect(h.eventsFor(B)).toEqual([])
    expect(h.eventsFor(C)).toEqual([])
    expectAllSentWireValid(h)
  })

  it('은둔법 rejected(몬스터 enemies [A]): 굴림 1, MP·대기시간·버프 불변, error{rule_rejected}', async () => {
    const h = await enterArena({ creatures: [monster(MOB, MOB_NAME, { enemies: [A] })] })

    const events = castWithRolls(h, castCommand(nameOf(SPELL_NO.SINVIS), { id: 'q1' }), [CAST_OK])

    expect(events).toEqual([
      {
        type: 'error',
        code: 'rule_rejected',
        message: '지금 싸우고 있잖아요..!!.',
        correlationId: 'q1',
      },
    ])
    expect(h.live(A).mpCurrent).toBe(CASTER_MP)
    expect(h.state(A).mpCurrent).toBe(CASTER_MP)
    expect(h.state(A).nextCastAt).toBe(0)
    expect(buffUntil(h.live(A), SPELL_NO.SINVIS)).toBeUndefined()
    expect(savesOf(h, A)).toBe(0)
    expect(h.allSent()).toEqual([])
  })
})

// ── 대상 거부 ───────────────────────────────────────────────────────────────

const NOT_FOUND_EUN = '그런 사람은 존재하지 않습니다.'
const NOT_FOUND_I = '그런 사람이 존재하지 않습니다.'
const NOT_FOUND_SPACED = '그런 사람이 존재하지 않습니다 .'

const INVISIBLE_B = player(B, B_NAME, ARENA, {
  buffs: { [String(SPELL_NO.SINVIS)]: { until: START_TICK + 600 } },
})

const REJECT_SPELLS = [
  ['수호진', SPELL_NO.SPROTE, NOT_FOUND_EUN],
  ['성현진', SPELL_NO.SBLESS, NOT_FOUND_I],
  ['방한진', SPELL_NO.SRCOLD, NOT_FOUND_SPACED],
] as const

const REJECT_TARGETS = [
  ['이름 없음', { target: '없는사람' }, undefined],
  ['몬스터 이름', { target: MOB_NAME }, undefined],
  ['몬스터 instanceId', { instanceId: MOB }, undefined],
  ['투명 B(A는 PDINVI 없음)', { target: B_NAME }, INVISIBLE_B],
] as const

const REJECT_CASES = REJECT_SPELLS.flatMap(([spell, spellNo, message]) =>
  REJECT_TARGETS.map(([label, extra, b]) => ({ spell, spellNo, message, label, extra, b })),
)

describe('버프 시전 라이브 — 대상 거부는 아무것도 바꾸지 않는다', () => {
  it.each(REJECT_CASES)(
    '$spell · $label → 주문별 notFound, 굴림 0, MP·대기시간·B 버프 불변',
    async ({ spellNo, message, extra, b }) => {
      const h = await enterArena({
        creatures: [monster(MOB, MOB_NAME)],
        ...(b === undefined ? {} : { b }),
      })
      const buffsOfB = structuredClone(h.live(B).buffs)

      const events = castWithRolls(h, castCommand(nameOf(spellNo), { ...extra, id: 'q1' }), [])

      expect(events).toEqual([
        { type: 'error', code: 'rule_rejected', message, correlationId: 'q1' },
      ])
      expect(h.live(A).mpCurrent).toBe(CASTER_MP)
      expect(h.state(A).mpCurrent).toBe(CASTER_MP)
      expect(h.state(A).nextCastAt).toBe(0)
      expect(h.live(B).buffs).toEqual(buffsOfB)
      expect(buffUntil(h.live(A), spellNo)).toBeUndefined()
      expect(savesOf(h, A)).toBe(0)
      expect(savesOf(h, B)).toBe(0)
      expect(h.allSent()).toEqual([])
    },
  )
})
