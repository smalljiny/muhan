import { describe, it, expect, vi } from 'vitest'
import {
  SPELL_NO,
  bonusOf,
  resolveHpMax,
  type Character,
  type ClientCommand,
  type ServerEvent,
} from 'shared'

// 굴림 결정성 — `castLiveWorld.integration.test.ts`와 같은 문서화된 예외(defaultCombatRng export만 교체).
vi.mock('../combat/dice.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../combat/dice.js')>()
  const { combatRngScript } = await import('./scriptedCombatRng.testutil.js')
  return { ...actual, defaultCombatRng: combatRngScript.rng }
})

import { combatRngScript } from './scriptedCombatRng.testutil.js'
import {
  ARENA,
  MISS,
  MONSTER_HIT,
  expectedMonsterDamage,
  monster,
  only,
  player,
  useTrackedHarness,
  type LiveWorldHarness,
} from './creatureTickLiveWorld.testutil.js'
import { CLERIC } from '../combat/constants.js'
import { INDEFINITE_UNTIL, grantPoison } from '../combat/statusEffects.js'
import { spellFailChance } from '../magic/spellFail.js'
import { toCaster } from '../magic/caster.js'
import { hasFlag } from '../world/door.js'
import { F_ISSET, PPOISN } from '../world/hexFlags.js'
import { RPMEXT } from '../world/roomFlags.js'
import { CAST_OK, castCommand, knownSpells, nameOf } from './castFixtures.testutil.js'
import { createCommandRegistry, dispatch } from './router.js'
import { createNoopChannelAdapter } from './noopChannelAdapter.js'
import { createPermissivePermissionAdapter } from './permissivePermissionAdapter.js'

/**
 * 지원 주문 시전 라이브 통합 테스트(스펙 G7·Story 9) — 프로덕션 조립(`wiring.castDeps`)을 라우터 레지스트리로
 * 꺼낸 `progress:cast` 핸들러가 지원 경로(`handlers/castSupport.ts`)로 해독·전투 중 회복·전회복을 반영하고,
 * 같은 하네스의 몬스터 tick이 그 반영 결과(등록 전투상태)에서 출발하는지를 boot 순서 하네스로 관통한다.
 *
 * 공통 전제(굴림 계산 근거): 시전자 A는 CLERIC(3) level 7. 시드 능력치 int 10 → bonus 0, piety 14 → bonus 1.
 * L4 = trunc((7+3)/4) = 2. CLERIC spell_fail chance = (L4 + 0)*5 + 65 = 75 → 굴림 1(CAST_OK)은 성공.
 * 전투장(ARENA)에는 RPMEXT가 없어 회복식의 방 보너스 굴림이 없다(전제는 각 테스트가 단언한다).
 *
 * 굴림 예산(시나리오별 — 각 `it`의 큐 주석과 같다):
 * - (a) 해독(SCUREP): spell_fail `rng(1,100)` 1(failClasses 'all', D9) + 효과 굴림 0(cure는 굴리지 않는다).
 * - (b) 회복(SVIGOR, CLERIC): spell_fail 0(failClasses [], D9) + 클래스 항 `rng(1, 1+L4/2)` = `rng(1,2)` 1 +
 *   `rng(1,6)` 1. 이어지는 몬스터 tick은 별도 구간 — 몬스터 근접 명중 `rng(1,20)` 1 + 대상 반격 빗맞음 `rng(1,30)` 1.
 * - (c) 전회복(SRVIGO): spell_fail `rng(1,100)` 1(failClasses 'all', D9) + 회복량 `rng(1,6)` 1벌. 한 번 굴린 값을
 *   방 전원(시전자 포함)에 쓰므로 대상 수만큼 굴리지 않는다(오라클 magic8.c:52-71 동일).
 */

const A = 'char-a'
const B = 'char-b'
const C = 'char-c'
const VICTIM = `${ARENA}:c0`
const A_NAME = '시전자'
const B_NAME = '받는이'
const C_NAME = '곁사람'

/** 시전자 MP — 해독 6·회복 2·전회복 12 어느 것도 마나 게이트에 걸리지 않는다. */
const CASTER_MP = 30

/** 회복 클래스 항 굴림 `rng(1, 1+L4/2)` = `rng(1,2)` 최댓값. */
const VIGOR_CLASS_ROLL = 2
/** 회복 기본 굴림 `rng(1,6)`. */
const VIGOR_BASE_ROLL = 6
/**
 * 회복 기대량 — magic2.c:120-127(타인 시전): MAX(bonus[int]=0, bonus[piety]=1) + (L4 + rng(1,2)) + rng(1,6)
 * = 1 + (2 + 2) + 6 = 11. MAX(1, ·)는 영향 없음.
 */
const VIGOR_AMOUNT = 11

/** 전회복 회복량 굴림 `rng(1,6)`. */
const ROOM_VIGOR_ROLL = 4
/** 전회복 기대량 — magic8.c:52: rng(1,6) + bonus[piety] = 4 + 1 = 5. */
const ROOM_VIGOR_AMOUNT = 5

const harness = useTrackedHarness()

/** CLERIC 시전자 시드 — 지정 주문만 습득한다. */
function cleric(spellNos: readonly number[], overrides: Partial<Character> = {}): Character {
  const spells = knownSpells(...spellNos)
  return player(A, A_NAME, ARENA, { class: CLERIC, mpCurrent: CASTER_MP, spells, ...overrides })
}

/** wiring의 `castDeps`로 등록한 레지스트리에 시전 명령을 디스패치한다(조건부 등록·dispatch 경로까지 관통). */
function cast(
  h: LiveWorldHarness,
  casterId: string,
  command: ClientCommand,
): readonly ServerEvent[] {
  const registry = createCommandRegistry(createNoopChannelAdapter({ info: vi.fn() }), {
    cast: h.wiring.castDeps,
  })
  const result = dispatch(
    registry,
    command,
    { accountId: `acct-${casterId}`, characterId: casterId },
    createPermissivePermissionAdapter(),
  )
  expect(result.outcome).toBe('handled')
  return result.events
}

/** 공통 굴림 전제 — CLERIC 시전자의 spell_fail 통과와 방 보너스 굴림 없음. */
function expectCastPreconditions(h: LiveWorldHarness): void {
  const s = h.state(A)
  expect(s.class).toBe(CLERIC)
  expect(s.level).toBe(7)
  expect(toCaster(s).intBonus).toBe(0)
  expect(bonusOf(s.piety)).toBe(1)
  expect(spellFailChance(CLERIC, s.level, toCaster(s).intBonus)).toBe(75)
  expect(hasFlag(h.arena.flags, RPMEXT)).toBe(false)
}

describe('지원 주문 시전 — 프로덕션 조립 경로', () => {
  it('(a) 독 걸린 B에게 해독을 걸면 문서 poison과 등록 상태 PPOISN이 함께 꺼지고 B는 stats를 받는다', async () => {
    const poisoned = grantPoison(player(B, B_NAME, ARENA), INDEFINITE_UNTIL, 0)
    const h = harness({ seeds: [cleric([SPELL_NO.SCUREP]), poisoned] })
    await h.enter(A)
    await h.enter(B)
    expectCastPreconditions(h)
    expect(F_ISSET(h.state(B).flags, PPOISN)).toBe(true)
    h.clearSent()

    // 굴림 예산: spell_fail rng(1,100) 1(D9 모든 클래스) + 효과 0.
    combatRngScript.load([CAST_OK])
    const events = cast(h, A, castCommand(nameOf(SPELL_NO.SCUREP), { target: B_NAME }))
    expect(combatRngScript.consumed()).toEqual([[1, 100, CAST_OK]])

    expect(events.map((e) => e.type)).toEqual(['magic:cast', 'character:stats'])
    expect(only(events, 'magic:cast')).toEqual({
      type: 'magic:cast',
      outcome: 'restored',
      spellName: nameOf(SPELL_NO.SCUREP),
      target: { kind: 'player', name: B_NAME },
      effect: { kind: 'cure', status: 'poison' },
    })
    expect(only(events, 'character:stats').mpCurrent).toBe(CASTER_MP - 6)
    expect(h.live(B).statusEffects?.poison).toBeUndefined()
    expect(h.lastSaved(B)?.statusEffects?.poison).toBeUndefined()
    expect(F_ISSET(h.state(B).flags, PPOISN)).toBe(false)
    // 대상 송신 순서 — 반영 stats가 received보다 먼저(§3.4 단계 순서).
    expect(h.eventsFor(B).map((e) => e.type)).toEqual(['character:stats', 'magic:received'])
    expect(only(h.eventsFor(B), 'magic:received')).toMatchObject({
      actor: { characterId: A, name: A_NAME },
      effect: { kind: 'cure', status: 'poison' },
    })
  })

  it('(b) 전투 중인 B에게 회복을 걸면 등록 전투상태 HP에 얹히고, 다음 몬스터 tick이 그 HP에서 출발한다', async () => {
    const m = monster(VICTIM, '고블린', { enemies: [B] })
    const h = harness({
      arenaCreatures: [m],
      seeds: [cleric([SPELL_NO.SVIGOR]), player(B, B_NAME, ARENA)],
    })
    await h.enter(A)
    await h.enter(B)
    expectCastPreconditions(h)
    // 전투 중 HP의 진실은 등록 전투상태다 — 문서(시드 42)와 다른 값으로 바꿔 기준값 출처를 가른다(D14).
    const hpBeforeCast = 40
    h.state(B).hpCurrent = hpBeforeCast
    expect(h.live(B).hpCurrent).not.toBe(hpBeforeCast)
    // min(hpMax FIGHTER L7 74, 40 + 11) = 51 — 상한에 묻히지 않는다.
    const hpAfterCast = Math.min(resolveHpMax(h.live(B)), hpBeforeCast + VIGOR_AMOUNT)
    expect(hpAfterCast).toBe(51)
    h.clearSent()

    // 시전 구간 굴림 예산: spell_fail 0(D9) + 클래스 항 rng(1,2) 1 + rng(1,6) 1.
    combatRngScript.load([VIGOR_CLASS_ROLL, VIGOR_BASE_ROLL])
    const events = cast(h, A, castCommand(nameOf(SPELL_NO.SVIGOR), { target: B_NAME }))
    expect(combatRngScript.consumed()).toEqual([
      [1, 2, VIGOR_CLASS_ROLL],
      [1, 6, VIGOR_BASE_ROLL],
    ])
    expectVigorOnB(h, events, hpAfterCast)

    // tick 구간 굴림 예산(시전과 별도): 몬스터 근접 명중 rng(1,20) 1 + B 반격 빗맞음 rng(1,30) 1.
    // 피해는 굴림 없이 정해진다(근접 주사위 없음): max(1, pdice 30 − trunc((70 − B armor)/5)) = 34
    // (프로덕션 `monsterDamage`로 산출) → tick 뒤 51 − 34 = 17(사망 없음).
    const damage = expectedMonsterDamage(m, h.state(B))
    expect([damage, hpAfterCast - damage]).toEqual([34, 17])
    h.clearSent()
    combatRngScript.load([MONSTER_HIT, MISS])
    h.runCreatureTick()
    expect(combatRngScript.remaining()).toBe(0)

    expect(only(h.eventsFor(B), 'combat:round')).toMatchObject({
      received: { hit: true, damage },
      youDied: false,
    })
    expect(h.state(B).hpCurrent).toBe(hpAfterCast - damage)
    expect(h.live(B).hpCurrent).toBe(hpAfterCast - damage)
    expect(h.logger.error).not.toHaveBeenCalled()
  })

  it('(c) 전회복은 한 번 굴린 값을 방 전원에 상한 적용해 반영하고, B·C만 received를 받으며 observed는 없다', async () => {
    const h = harness({
      seeds: [
        cleric([SPELL_NO.SRVIGO], { hpCurrent: 50 }),
        player(B, B_NAME, ARENA, { hpCurrent: 30 }),
        player(C, C_NAME, ARENA, { hpCurrent: 72 }),
      ],
    })
    await h.enter(A)
    await h.enter(B)
    await h.enter(C)
    expectCastPreconditions(h)
    // 기대 HP = min(hpMax, 시전 전 HP + 5): A(CLERIC L7 상한 66) 50+5 = 55, B(FIGHTER L7 상한 74) 30+5 = 35,
    // C(상한 74) 72+5 = 77 → 74(상한 적용).
    const expected: Record<string, number> = { [A]: 55, [B]: 35, [C]: 74 }
    h.clearSent()

    // 굴림 예산: spell_fail rng(1,100) 1(D9 모든 클래스) + 회복량 rng(1,6) 1벌(대상 수만큼 굴리지 않는다).
    combatRngScript.load([CAST_OK, ROOM_VIGOR_ROLL])
    const events = cast(h, A, castCommand(nameOf(SPELL_NO.SRVIGO)))
    expect(combatRngScript.consumed()).toEqual([
      [1, 100, CAST_OK],
      [1, 6, ROOM_VIGOR_ROLL],
    ])

    expect(only(events, 'magic:cast')).toMatchObject({
      outcome: 'restored',
      target: { kind: 'room' },
      effect: { kind: 'heal', amount: ROOM_VIGOR_AMOUNT },
    })
    expect(only(events, 'character:stats')).toMatchObject({
      hpCurrent: expected[A],
      mpCurrent: CASTER_MP - 12,
    })
    for (const id of [A, B, C]) {
      expect(h.live(id).hpCurrent).toBe(expected[id])
      expect(h.state(id).hpCurrent).toBe(expected[id])
    }
    expectRoomVigorNotices(h)
  })
})

describe('지원 주문 시전 — characterId 지목(프로덕션 조립 경로)', () => {
  it('(d) 가람별이 먼저, 가람이 나중에 입장한 방에서 characterId=가람으로 회복을 걸면 가람에게 반영된다', async () => {
    const h = harness({
      seeds: [
        cleric([SPELL_NO.SVIGOR]),
        player(B, '가람별', ARENA, { hpCurrent: 30 }),
        player(C, '가람', ARENA, { hpCurrent: 30 }),
      ],
    })
    await h.enter(A)
    await h.enter(B)
    await h.enter(C)
    expectCastPreconditions(h)
    const expectedHp = Math.min(resolveHpMax(h.live(C)), 30 + VIGOR_AMOUNT)
    h.clearSent()

    // 굴림 예산: (b)와 같다 — spell_fail 0(D9) + 클래스 항 rng(1,2) 1 + rng(1,6) 1.
    combatRngScript.load([VIGOR_CLASS_ROLL, VIGOR_BASE_ROLL])
    const events = cast(h, A, castCommand(nameOf(SPELL_NO.SVIGOR), { characterId: C }))
    expect(combatRngScript.remaining()).toBe(0)

    expect(only(events, 'magic:cast')).toMatchObject({
      outcome: 'restored',
      target: { kind: 'player', name: '가람' },
      effect: { kind: 'heal', amount: VIGOR_AMOUNT },
    })
    expect(h.live(C).hpCurrent).toBe(expectedHp)
    expect(h.live(B).hpCurrent).toBe(30)
    expect(h.eventsFor(C).map((e) => e.type)).toEqual(['character:stats', 'magic:received'])
    expect(h.eventsFor(B).filter((e) => e.type === 'magic:received')).toEqual([])
  })
})

/** (b) 시전 결과 — 시전자 응답 magic:cast(player B·heal), B의 등록 상태·문서 HP, B 송신 stats → received. */
function expectVigorOnB(
  h: LiveWorldHarness,
  events: readonly ServerEvent[],
  hpAfterCast: number,
): void {
  const effect = { kind: 'heal', amount: VIGOR_AMOUNT }
  expect(only(events, 'magic:cast')).toEqual({
    type: 'magic:cast',
    outcome: 'restored',
    spellName: nameOf(SPELL_NO.SVIGOR),
    target: { kind: 'player', name: B_NAME },
    effect,
  })
  expect(h.state(B).hpCurrent).toBe(hpAfterCast)
  expect(h.live(B).hpCurrent).toBe(hpAfterCast)
  expect(h.eventsFor(B).map((e) => e.type)).toEqual(['character:stats', 'magic:received'])
  expect(only(h.eventsFor(B), 'character:stats').hpCurrent).toBe(hpAfterCast)
  expect(only(h.eventsFor(B), 'magic:received')).toEqual({
    type: 'magic:received',
    actor: { characterId: A, name: A_NAME },
    spellName: nameOf(SPELL_NO.SVIGOR),
    effect,
  })
}

/** 전회복 송신 — B·C는 stats → received, 시전자는 전송 없음(응답만), 누구도 observed를 받지 않는다. */
function expectRoomVigorNotices(h: LiveWorldHarness): void {
  for (const id of [B, C]) {
    expect(h.eventsFor(id).map((e) => e.type)).toEqual(['character:stats', 'magic:received'])
    expect(only(h.eventsFor(id), 'magic:received')).toEqual({
      type: 'magic:received',
      actor: { characterId: A, name: A_NAME },
      spellName: nameOf(SPELL_NO.SRVIGO),
      effect: { kind: 'heal', amount: ROOM_VIGOR_AMOUNT },
    })
  }
  expect(h.eventsFor(A)).toEqual([])
  expect(h.allSent().filter(([, e]) => e.type === 'magic:observed')).toEqual([])
}
