import { describe, it, expect, vi } from 'vitest'
import {
  SPELL_NO,
  serverEventSchema,
  type Character,
  type ClientCommand,
  type DebuffEffectKind,
  type ServerEvent,
} from 'shared'

// 굴림 결정성 — `pvpLiveWorld.integration.test.ts`와 같은 문서화된 예외(defaultCombatRng export만 교체).
vi.mock('../combat/dice.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../combat/dice.js')>()
  const { combatRngScript } = await import('./scriptedCombatRng.testutil.js')
  return { ...actual, defaultCombatRng: combatRngScript.rng }
})

import { combatRngScript } from './scriptedCombatRng.testutil.js'
import {
  ARENA,
  REVIVE,
  START_TICK,
  expectAllSentWireValid,
  only,
  player,
  useTrackedHarness,
  type HarnessOptions,
  type LiveWorldHarness,
} from './creatureTickLiveWorld.testutil.js'
import { MAGE, SUB_DM } from '../combat/constants.js'
import { applyVitals } from '../combat/applyVitals.js'
import { spellCooldownSeconds } from '../magic/castCooldown.js'
import { regenVitals } from '../progression/regen.js'
import { F_ISSET, PBLIND, PFEARS } from '../world/hexFlags.js'
import { RNOKIL } from '../world/moveGates.js'
import { roomFlags } from '../world/roomFixtures.testutil.js'
import { castCommand, knownSpells, nameOf } from './castFixtures.testutil.js'
import { INITIAL_HEAL_INTERVAL_SEC } from './healthPulseWiring.js'
import { createMoveDeps } from './moveWiring.js'
import { createCommandRegistry, dispatch } from './router.js'
import { createNoopChannelAdapter } from './noopChannelAdapter.js'
import { createPermissivePermissionAdapter } from './permissivePermissionAdapter.js'
import { skipWorldNotices } from './worldNotice.testutil.js'

/**
 * 주문·디버프 PvP 세 세션 통합 테스트(pvp-spell-debuff-opening 스펙 §3.6·§8, G1~G5) — boot 순서 하네스의 프로덕션
 * 조립(`wiring.castDeps`·`wiring.attackDeps`)을 라우터 레지스트리로 꺼내 디스패치한다. A(시전자)가 같은 방의
 * B(피해자)에게 공격 주문·디버프를 걸고 C는 관찰자다. A·B는 `chaos: true`(PCHAOS)라 주문 PvP 게이트를 통과한다.
 *
 * 방은 flags 없음(RDARK 없음)·하네스 시각 12시라 밝다 — 관찰자 시야 필터(#129)가 방 뷰를 가리지 않는다.
 *
 * 시전자 A는 SUB_DM(실명 최소 계급, magic8.c:204)이다. SUB_DM은 spell_fail 확률 표 밖이라 굴리지 않는다(magic.md D6).
 * 굴림 예산:
 *   - 삭풍(SHURTS) 사람 명중: 피해 1d8 1굴림.
 *   - 공포: dur rng(1,30) 1굴림. 이혼대법: dur rng(1,30) 1굴림. 실명: 0. 혼동: dice(2,6) 2굴림.
 *   - 게이트 거부(안전지대·매혹)와 근접 매혹 거부·대기 거부: 0.
 *
 * 송신 프레임 검사: 송신 기록을 비우는 지점은 모두 `flush`(비우기 전 `expectAllSentWireValid`)를 거치고, 디스패치
 * 반환 이벤트도 `serverEventSchema`로 검사한다. 마지막 구간은 `useTrackedHarness`의 afterEach가 검사한다.
 *
 * 원본 근거(계획 "확인한 사실" 1·2): `die()` PLAYER 분기(creature.c:371-526)는 PCHARM·매혹 목록·PBLIND를 지우지
 * 않는다. 포트는 부활 재조립이 carry로 `charmedUntil`·`charmedPlayers`를 이어받고, 실명은 문서 `statusEffects`에 남는다.
 */

const A = 'char-a'
const B = 'char-b'
const C = 'char-c'
const A_NAME = '임꺽정'
const B_NAME = '홍길동'
const C_NAME = '구경꾼'
const B_EXP = 5000
const CASTER_MP = 60

/** 삭풍 피해 주사위 굴림 — 최솟값. HP 42 피해자는 살아남고 HP 1 피해자는 죽는다(하한 1). */
const SHURTS_LOW = 1
/**
 * 공통 레벨 — 이혼대법은 시전자 level ≥ 피해자 level이어야 반탄되지 않는다(magic8.c:748). 시드에 명시한다.
 * 주문 저레벨 보호(magic1.c:1053)도 양쪽 trunc((7+3)/4) = 2라 걸리지 않는다.
 */
const LEVEL = 7
/** B 시드 hp — 최대치보다 낮아 health pulse 재생이 관측된다. */
const HURT_HP = 20
/** 첫 health pulse 도래 시각 — START_TICK 초기화 뒤 도래 판정 `now > lastAt + interval`을 처음 만족한다. */
const FIRST_PULSE = START_TICK + INITIAL_HEAL_INTERVAL_SEC + 1
/** 사망·부활과 재대면 사이의 경과 — 매혹 만료 전 조건이 실제 시간 경과를 견디는지 본다. */
const AFTER_DEATH_GAP = 30

const harness = useTrackedHarness()

function casterA(overrides: Partial<Character> = {}): Character {
  return player(A, A_NAME, ARENA, {
    chaos: true,
    class: SUB_DM,
    level: LEVEL,
    mpCurrent: CASTER_MP,
    spells: knownSpells(
      SPELL_NO.SHURTS,
      SPELL_NO.SCHARM,
      SPELL_NO.SFEARS,
      SPELL_NO.SBLIND,
      SPELL_NO.SBEFUD,
    ),
    ...overrides,
  })
}

/** 피해자 B — MAGE·삭풍 습득(매혹 뒤 A에게 주문을 거는 시도용). */
function victimB(overrides: Partial<Character> = {}): Character {
  return player(B, B_NAME, ARENA, {
    chaos: true,
    class: MAGE,
    level: LEVEL,
    experience: B_EXP,
    mpCurrent: CASTER_MP,
    spells: knownSpells(SPELL_NO.SHURTS),
    ...overrides,
  })
}

/** 시드 전원을 입장시키고 송신·저장 기록을 비운다. */
async function enterArena(
  options: Partial<HarnessOptions> & { readonly victim?: Partial<Character> } = {},
): Promise<LiveWorldHarness> {
  const { victim, ...rest } = options
  const seeds = rest.seeds ?? [casterA(), victimB(victim), player(C, C_NAME, ARENA)]
  const h = harness({ ...rest, seeds })
  for (const seed of seeds) await h.enter(seed._id)
  flush(h)
  h.markDirty.mockClear()
  return h
}

/** 송신 기록을 비우기 전에 그때까지의 모든 송신 프레임을 와이어 스키마로 검사한다. */
function flush(h: LiveWorldHarness): void {
  expectAllSentWireValid(h)
  h.clearSent()
}

/** 프로덕션 조립 deps로 만든 레지스트리에 명령을 디스패치한다(라우터 경로까지 관통). */
function dispatchAs(
  h: LiveWorldHarness,
  characterId: string,
  command: ClientCommand,
): readonly ServerEvent[] {
  const registry = createCommandRegistry(createNoopChannelAdapter({ info: vi.fn() }), {
    attack: h.wiring.attackDeps,
    cast: h.wiring.castDeps,
    move: createMoveDeps(h.wiring.moveDeps, h.wiring.attackDeps),
  })
  const result = dispatch(
    registry,
    command,
    { accountId: `acct-${characterId}`, characterId },
    createPermissivePermissionAdapter(),
  )
  expect(result.outcome).toBe('handled')
  for (const event of result.events) {
    expect(serverEventSchema.safeParse(event).success, JSON.stringify(event)).toBe(true)
  }
  return result.events
}

/** 굴림을 싣고 명령을 디스패치한 뒤 소비 수·잔여 0을 단언한다(빈 큐 공허 통과 방지). */
function withRolls(
  h: LiveWorldHarness,
  characterId: string,
  command: ClientCommand,
  rolls: readonly number[],
): readonly ServerEvent[] {
  combatRngScript.load([...rolls])
  const events = dispatchAs(h, characterId, command)
  expect(combatRngScript.consumed()).toHaveLength(rolls.length)
  expect(combatRngScript.remaining()).toBe(0)
  return events
}

const castAt = (spellNo: number, target: string): ClientCommand =>
  castCommand(nameOf(spellNo), { target })
const attackAt = (target: string): ClientCommand => ({ type: 'combat:attack', target })

const typesFor = (h: LiveWorldHarness, id: string): string[] =>
  h.eventsFor(id).map((event) => event.type)

/**
 * 시계를 넘기고 송신 기록을 검사·비운다. SUB_DM 재시전 간격은 `spellCooldownSeconds(SUB_DM)` = 0이라 연속 시전에
 * 시계를 넘길 필요가 없다 — 시간 경과가 의미 있는 지점에서만 초를 명시해 부른다.
 */
function advance(h: LiveWorldHarness, seconds: number): void {
  h.setNow(h.now() + seconds)
  flush(h)
}

/** 디버프 시전자 반환 순서(§3.6: `magic:cast debuffed` → `character:stats`, push 0건)와 관찰자 페이로드. */
function expectDebuffed(
  h: LiveWorldHarness,
  events: readonly ServerEvent[],
  effect: DebuffEffectKind,
): void {
  expect(events.map((e) => e.type)).toEqual(['magic:cast', 'character:stats'])
  expect(only(events, 'magic:cast')).toMatchObject({ outcome: 'debuffed', effect })
  expect(h.eventsFor(A)).toEqual([])
  expect(h.eventsFor(B)[0]).toMatchObject({
    type: 'magic:debuffReceived',
    actor: { characterId: A, name: A_NAME },
    effect,
    resisted: false,
  })
  expect(h.eventsFor(C)).toEqual([
    expect.objectContaining({
      type: 'magic:debuffObserved',
      actor: { characterId: A, name: A_NAME },
      targetName: B_NAME,
      effect,
      resisted: false,
    }),
  ])
}

/** 전투장에서 부활의 방으로 가는 출구를 붙이고 A를 걸어 보낸다(이동 핸들러 경로). */
function walkAToRevive(h: LiveWorldHarness): void {
  h.arena.exits.push({
    name: '북',
    targetRoomId: REVIVE,
    flags: [0, 0, 0, 0],
    key: 0,
    ltime: 0,
    interval: 60,
  })
  dispatchAs(h, A, { type: 'world:move', direction: '북' })
  expect(h.live(A).currentRoom).toBe(REVIVE)
  expect(h.revive.occupants.has(A)).toBe(true)
}

describe('공격 주문 PvP — 세 세션 소켓별 순서(스펙 §3.6)', () => {
  it('생존: A는 magic:cast hit → stats, B는 pvpReceived → stats, C는 pvpObserved만 받는다', async () => {
    const h = await enterArena()
    const hpBefore = h.state(B).hpCurrent
    const mpBefore = h.live(A).mpCurrent

    const events = withRolls(h, A, castAt(SPELL_NO.SHURTS, B_NAME), [SHURTS_LOW])

    expect(events.map((e) => e.type)).toEqual(['magic:cast', 'character:stats'])
    expect(only(events, 'magic:cast')).toMatchObject({ outcome: 'hit', killed: false })
    // A 응답은 반환 경로다 — push 송신은 없다.
    expect(h.eventsFor(A)).toEqual([])
    expect(typesFor(h, B)).toEqual(['magic:pvpReceived', 'character:stats'])
    expect(h.eventsFor(B)[0]).toMatchObject({
      actor: { characterId: A, name: A_NAME },
      died: false,
    })
    expect(typesFor(h, C)).toEqual(['magic:pvpObserved'])
    expect(h.eventsFor(C)[0]).toMatchObject({
      actor: { characterId: A, name: A_NAME },
      target: { characterId: B, name: B_NAME },
      died: false,
    })
    // 피해자 hp — 전투상태·라이브 문서가 같은 값이고 시전자 마나는 줄었다.
    const hpAfter = h.state(B).hpCurrent
    expect(hpAfter).toBeLessThan(hpBefore)
    expect(h.live(B).hpCurrent).toBe(hpAfter)
    // 피해자 통지의 피해량이 실제 hp 감소와 같다(관찰자 이벤트는 피해량을 싣지 않는다).
    expect(h.eventsFor(B)[0]).toMatchObject({ damage: hpBefore - hpAfter })
    expect(h.live(A).mpCurrent).toBeLessThan(mpBefore)
    expect(h.logger.error).not.toHaveBeenCalled()
    expectAllSentWireValid(h)
  })

  it('안전지대(RNOKIL): A만 rule_rejected를 받고 B·C 수신 0건, A 마나·B hp 불변', async () => {
    const h = await enterArena({ arenaFlags: roomFlags(RNOKIL) })
    const hpBefore = h.state(B).hpCurrent
    const mpBefore = h.live(A).mpCurrent

    const events = withRolls(h, A, castAt(SPELL_NO.SHURTS, B_NAME), [])

    expect(events).toHaveLength(1)
    expect(events[0]).toMatchObject({
      type: 'error',
      code: 'rule_rejected',
      message: '이 방에선 전투가 금지되있습니다.',
    })
    expect(h.eventsFor(A)).toEqual([])
    expect(h.eventsFor(B)).toEqual([])
    expect(h.eventsFor(C)).toEqual([])
    expect(h.live(A).mpCurrent).toBe(mpBefore)
    expect(h.state(B).hpCurrent).toBe(hpBefore)
    expect(h.logger.error).not.toHaveBeenCalled()
  })

  it('처치: A는 magic:cast{killed} 뒤 B 퇴장 presence, B는 부활 방·경험치 불변, C는 pvpObserved{died} → presence → world:room', async () => {
    const h = await enterArena({ victim: { hpCurrent: 1 } })

    const events = withRolls(h, A, castAt(SPELL_NO.SHURTS, B_NAME), [SHURTS_LOW])
    skipWorldNotices(h.send)

    // 처치 응답은 push 경로다(D11) — 반환 이벤트는 없다.
    expect(events).toEqual([])
    expect(h.logger.error).not.toHaveBeenCalled()
    // 시전자는 처치 결과를 피해자 퇴장 presence보다 먼저 본다.
    expect(typesFor(h, A)).toEqual([
      'magic:cast',
      'character:stats',
      'world:presence',
      'world:room',
    ])
    expect(h.eventsFor(A)[0]).toMatchObject({ outcome: 'hit', killed: true })
    expect(h.eventsFor(A)[2]).toMatchObject({
      subject: { characterId: B },
      change: { change: 'exited' },
    })

    expect(typesFor(h, B)).toEqual([
      'magic:pvpReceived',
      'world:room',
      'inventory:snapshot',
      'character:stats',
    ])
    expect(h.eventsFor(B)[0]).toMatchObject({ died: true })
    expect(h.eventsFor(B)[1]).toMatchObject({ roomId: REVIVE })
    expect(h.eventsFor(B)[2]).toMatchObject({ reason: 'death' })

    expect(typesFor(h, C)).toEqual(['magic:pvpObserved', 'world:presence', 'world:room'])
    expect(h.eventsFor(C)[0]).toMatchObject({ died: true })

    expect(h.live(B).currentRoom).toBe(REVIVE)
    expect(h.live(B).experience).toBe(B_EXP)
    expect(h.arena.occupants.has(B)).toBe(false)
    expect(h.revive.occupants.has(B)).toBe(true)
    expectAllSentWireValid(h)
  })
})

describe('디버프 PvP — 피해자 반영과 pulse 안정성', () => {
  it('공포·실명: B 문서 statusEffects에 반영되고 B를 실제로 처리한 다음 health pulse 뒤에도 PFEARS·PBLIND를 유지한다', async () => {
    const h = await enterArena({ victim: { hpCurrent: HURT_HP } })
    // 첫 pulse는 스케줄만 심는다(START_TICK — 처리 없음).
    h.runHealthPulse()
    flush(h)

    // 전제 — SUB_DM 재시전 간격이 0이라 같은 시각에 연속 시전할 수 있다.
    expect(spellCooldownSeconds(SUB_DM)).toBe(0)
    const fear = withRolls(h, A, castAt(SPELL_NO.SFEARS, B_NAME), [10])
    expectDebuffed(h, fear, 'fear')
    expect(typesFor(h, B)).toEqual(['magic:debuffReceived', 'character:stats'])
    flush(h)

    const blind = withRolls(h, A, castAt(SPELL_NO.SBLIND, B_NAME), [])
    expectDebuffed(h, blind, 'blind')
    expect(typesFor(h, B)).toEqual(['magic:debuffReceived', 'character:stats'])

    const fearUntil = h.live(B).statusEffects?.fear?.until ?? 0
    expect(fearUntil).toBeGreaterThan(FIRST_PULSE)
    expect(h.live(B).statusEffects?.blind).toBeDefined()
    expect(F_ISSET(h.state(B).flags, PFEARS)).toBe(true)
    expect(F_ISSET(h.state(B).flags, PBLIND)).toBe(true)

    // 다음 health pulse — 도래 시각으로 넘겨 B를 실제로 처리하게 한다. 분기 A 재생은 굴림이 없다.
    advance(h, FIRST_PULSE - h.now())
    const hpBefore = h.state(B).hpCurrent
    const expectedHp = regenVitals(
      applyVitals(h.live(B), h.state(B)),
      h.arena,
      FIRST_PULSE,
    ).hpCurrent
    expect(expectedHp).toBeGreaterThan(hpBefore)
    combatRngScript.load([])
    h.runHealthPulse()
    expect(combatRngScript.remaining()).toBe(0)
    expect(h.logger.error).not.toHaveBeenCalled()

    // 처리 증거 — B hp가 재생되고 B에게 stats가 나갔다.
    expect(h.state(B).hpCurrent).toBe(expectedHp)
    expect(only(h.eventsFor(B), 'character:stats').hpCurrent).toBe(expectedHp)
    // 재조립이 상태이상을 되돌리지 않는다 — 값과 합성 flags 모두.
    expect(h.now()).toBe(FIRST_PULSE)
    expect(h.live(B).statusEffects?.fear?.until).toBe(fearUntil)
    expect(h.live(B).statusEffects?.blind).toBeDefined()
    expect(F_ISSET(h.state(B).flags, PFEARS)).toBe(true)
    expect(F_ISSET(h.state(B).flags, PBLIND)).toBe(true)
  })

  it('혼동: B의 다음 근접 공격이 대기 문구로 거부된다', async () => {
    const h = await enterArena()
    // 전제 — 혼동 전에는 B가 공격 대기 중이 아니다.
    expect(h.state(B).nextAttackAt).toBeLessThanOrEqual(h.now())

    const befuddle = withRolls(h, A, castAt(SPELL_NO.SBEFUD, B_NAME), [3, 4])
    expectDebuffed(h, befuddle, 'befuddle')
    // 혼동은 전투상태 필드만 바꿔 피해자 stats가 없다.
    expect(typesFor(h, B)).toEqual(['magic:debuffReceived'])
    expect(h.state(B).nextAttackAt).toBeGreaterThan(h.now())
    flush(h)

    const events = withRolls(h, B, attackAt(A_NAME), [])

    expect(events).toEqual([
      { type: 'error', code: 'rule_rejected', message: '아직 공격할 준비가 되지 않았습니다' },
    ])
    expect(h.eventsFor(A)).toEqual([])
    expect(h.eventsFor(C)).toEqual([])
    expect(h.logger.error).not.toHaveBeenCalled()
  })
})

describe('플레이어 매혹 — 거부와 피해자 사망 뒤 유지', () => {
  const charmRefusal = `당신은 ${A_NAME}을(를) 너무 좋아해서 그럴수 없습니다.`

  it('이혼대법 뒤 B가 A를 근접 공격하면 한국어 문구, 공격 주문이면 원문 영어로 거부된다', async () => {
    const h = await enterArena()
    expect(h.live(A).level).toBeGreaterThanOrEqual(h.live(B).level)

    const charm = withRolls(h, A, castAt(SPELL_NO.SCHARM, B_NAME), [10])
    expectDebuffed(h, charm, 'charm')
    expect(typesFor(h, B)).toEqual(['magic:debuffReceived'])
    expect(h.state(B).charmedUntil).toBeGreaterThan(h.now())
    expect(h.state(A).charmedPlayers).toEqual([B])
    flush(h)
    const hpA = h.state(A).hpCurrent
    const mpB = h.live(B).mpCurrent

    const melee = withRolls(h, B, attackAt(A_NAME), [])
    expect(melee).toEqual([{ type: 'error', code: 'rule_rejected', message: charmRefusal }])

    const spell = withRolls(h, B, castAt(SPELL_NO.SHURTS, A_NAME), [])
    expect(spell).toHaveLength(1)
    expect(spell[0]).toMatchObject({
      type: 'error',
      code: 'rule_rejected',
      message: "You just can't bring yourself to do that.",
    })

    expect(h.state(A).hpCurrent).toBe(hpA)
    expect(h.live(B).mpCurrent).toBe(mpB)
    expect(h.eventsFor(A)).toEqual([])
    expect(h.eventsFor(C)).toEqual([])
    // 거부는 매혹 목록을 지우지 않는다.
    expect(h.state(A).charmedPlayers).toEqual([B])
    expectAllSentWireValid(h)
  })

  it('B가 사망·부활한 뒤에도 매혹 만료 전이면 B의 A 근접 공격이 계속 거부된다(원본 die()가 매혹을 지우지 않음, creature.c:371-526)', async () => {
    const h = await enterArena({ victim: { hpCurrent: 1 } })

    const charm = withRolls(h, A, castAt(SPELL_NO.SCHARM, B_NAME), [10])
    expectDebuffed(h, charm, 'charm')
    const charmedUntil = h.state(B).charmedUntil
    expect(charmedUntil).toBeGreaterThan(h.now() + AFTER_DEATH_GAP)
    flush(h)

    withRolls(h, A, castAt(SPELL_NO.SHURTS, B_NAME), [SHURTS_LOW])
    expect(h.live(B).currentRoom).toBe(REVIVE)
    // 부활 재조립이 carry로 매혹 만료 시각을 이어받고, 시전자의 매혹 목록도 그대로다.
    expect(h.state(B).charmedUntil).toBe(charmedUntil)
    expect(h.state(A).charmedPlayers).toEqual([B])

    // 시간이 흐른 뒤(만료 전) A가 부활의 방으로 걸어가 B와 다시 같은 방에 선다.
    advance(h, AFTER_DEATH_GAP)
    walkAToRevive(h)
    expect(h.now()).toBe(START_TICK + AFTER_DEATH_GAP)
    expect(h.now()).toBeLessThan(charmedUntil)
    flush(h)

    const melee = withRolls(h, B, attackAt(A_NAME), [])
    expect(melee).toEqual([{ type: 'error', code: 'rule_rejected', message: charmRefusal }])
    expect(h.eventsFor(A)).toEqual([])
    expect(h.logger.error).not.toHaveBeenCalled()
    expectAllSentWireValid(h)
  })

  it('실명도 B의 사망·부활 뒤 유지된다(원본 die()가 PBLIND를 지우지 않음, creature.c:371-526)', async () => {
    const h = await enterArena({ victim: { hpCurrent: 1 } })

    const blind = withRolls(h, A, castAt(SPELL_NO.SBLIND, B_NAME), [])
    expectDebuffed(h, blind, 'blind')
    expect(F_ISSET(h.state(B).flags, PBLIND)).toBe(true)
    flush(h)

    withRolls(h, A, castAt(SPELL_NO.SHURTS, B_NAME), [SHURTS_LOW])

    expect(h.live(B).currentRoom).toBe(REVIVE)
    expect(h.live(B).statusEffects?.blind).toBeDefined()
    expect(F_ISSET(h.state(B).flags, PBLIND)).toBe(true)
    expect(h.logger.error).not.toHaveBeenCalled()
    expectAllSentWireValid(h)
  })
})
