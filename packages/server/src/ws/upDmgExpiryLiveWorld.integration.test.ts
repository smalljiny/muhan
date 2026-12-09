import { describe, it, expect, vi, afterEach } from 'vitest'
import {
  bonusOf,
  class_stats,
  resolveHpMax,
  resolveMpMax,
  serverEventSchema,
  type ServerEvent,
} from 'shared'

// 굴림 결정성 — wiring이 `defaultCombatRng`를 하드코딩하므로 그 export만 스크립트 큐로 바꾼다
// (`creatureTickLiveWorld.integration.test.ts`와 같은 문서화된 예외). 나머지 dice export는 실제 구현 그대로다.
vi.mock('../combat/dice.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../combat/dice.js')>()
  const { combatRngScript } = await import('./scriptedCombatRng.testutil.js')
  return { ...actual, defaultCombatRng: combatRngScript.rng }
})

import { combatRngScript } from './scriptedCombatRng.testutil.js'
import {
  ARENA,
  START_TICK,
  MISS,
  PLAYER_HIT,
  COUNTER_DAMAGE_ROLL,
  NO_CRIT,
  monster,
  player,
  expectedCounterDamage,
  useTrackedHarness,
  type LiveWorldHarness,
} from './creatureTickLiveWorld.testutil.js'
import {
  UP_DMG_ACCOUNT_ID,
  UP_DMG_CHARACTER_ID,
  buildUpDmgHarness,
  seedUpDmgCharacter,
  type UpDmgLiveWorldHarness,
} from './upDmgLiveWorld.testutil.js'
import { hitThreshold } from '../combat/attackStats.js'
import { toCombatant } from '../combat/combatant.js'
import { F_ISSET, PUPDMG } from '../world/hexFlags.js'

/**
 * 잠력격발 만료 슬롯 라이브 검증(#249 G3, 스펙 §3.5·D7·D19·D20·D21).
 *
 * 만료 정리 루틴 자체의 (a)–(f) 단계는 `upDmgExpiry.test.ts`가 고정했다. 이 파일은 실 `createLiveWorldWiring`이
 * 조립한 슬롯 처리기가 라이브 경로에서 (1) 만료 1건당 통지 시도 1회를 지키는지, (2) boot 순서(만료 → creatureTick)
 * 에서 같은 틱 자동 반격이 정리된 전투상태를 읽는지, (3) 재조립 실패 틱을 다음 틱이 재시도하는지, (4) 퇴장한
 * 캐릭터의 만료를 접속 뒤 첫 슬롯이 알리는지를 확인한다.
 *
 * 앞 세 묶음의 시나리오는 잠력격발 하네스(`upDmgLiveWorld.testutil.ts`)를, 반격 묶음은 몬스터 전투 하네스
 * (`creatureTickLiveWorld.testutil.ts`)를 쓴다. 두 하네스 모두 boot처럼 만료 지연 바인딩 슬롯을 1회 만들어 묶음에
 * `bindUpDmgExpiry`로 싣는다.
 */

afterEach(() => {
  vi.restoreAllMocks()
})

// ── 잠력격발 하네스 시나리오 ────────────────────────────────────────────────

const ID = UP_DMG_CHARACTER_ID
/** 효과 만료 틱. 저장 `lastSeenTick`과 진입 틱을 1000으로 맞춰 오프라인 보정(delta 0)이 끼지 않게 한다. */
const UNTIL = 1120
const READY_AT = 2200
const ENTRY_TICK = 1000

type ExpiryNoticeType = 'combat:upDmgExpired' | 'character:stats'

/** 본인에게 간 만료 통지(만료 이벤트·스탯)만 순서대로. */
function noticesFor(h: UpDmgLiveWorldHarness, from = 0): ServerEvent[] {
  return h.sent
    .slice(from)
    .filter(
      ({ to, event }) =>
        to === ID && (event.type === 'combat:upDmgExpired' || event.type === 'character:stats'),
    )
    .map(({ event }) => event)
}

function noticeTypes(h: UpDmgLiveWorldHarness, from = 0): ExpiryNoticeType[] {
  return noticesFor(h, from).map((event) => event.type as ExpiryNoticeType)
}

/** 만료 슬롯을 [from, to] 각 틱에 한 번씩 실행한다. */
function runSlotThrough(h: UpDmgLiveWorldHarness, from: number, to: number): void {
  for (let tick = from; tick <= to; tick += 1) {
    h.setNow(tick)
    h.runExpirySlot()
  }
}

async function enteredActive(options?: Parameters<typeof buildUpDmgHarness>[1]) {
  const seed = seedUpDmgCharacter({
    lastSeenTick: ENTRY_TICK,
    upDmg: { until: UNTIL, readyAt: READY_AT },
  })
  const h = buildUpDmgHarness(seed, options)
  await h.enter({ hydrateTick: ENTRY_TICK })
  return { seed, h }
}

describe('잠력격발 만료 슬롯 — 라이브 만료 1회(D7)', () => {
  it('until 틱까지 통지 0, until+1 틱에 만료 이벤트·기본 최대치 character:stats 각 1회, 이후 틱 0회', async () => {
    const { seed, h } = await enteredActive()
    expect(F_ISSET(h.state().flags, PUPDMG)).toBe(true)
    const markedBefore = h.markedCharacters().length

    runSlotThrough(h, ENTRY_TICK + 1, UNTIL)
    expect(noticeTypes(h)).toEqual([])
    expect(h.live().upDmg).toEqual({ until: UNTIL, readyAt: READY_AT })

    runSlotThrough(h, UNTIL + 1, UNTIL + 1)
    expect(noticeTypes(h)).toEqual(['combat:upDmgExpired', 'character:stats'])
    expect(noticesFor(h)[1]).toMatchObject({
      hpMax: resolveHpMax(seed),
      mpMax: resolveMpMax(seed),
    })
    for (const event of noticesFor(h)) {
      expect(serverEventSchema.safeParse(event).success, JSON.stringify(event)).toBe(true)
    }
    expect(h.live().upDmg).toEqual({ until: null, readyAt: READY_AT })
    expect(F_ISSET(h.state().flags, PUPDMG)).toBe(false)
    const marks = h.markedCharacters().slice(markedBefore)
    expect(marks).toHaveLength(1)
    expect(marks[0]?.upDmg).toEqual({ until: null, readyAt: READY_AT })

    // 같은 만료 재통지 0회 — 라이브 until=null이 처리 표시를 겸한다.
    runSlotThrough(h, UNTIL + 2, UNTIL + 30)
    expect(noticeTypes(h)).toEqual(['combat:upDmgExpired', 'character:stats'])
    expect(h.markedCharacters().slice(markedBefore)).toHaveLength(1)
    expect(h.logger.error).not.toHaveBeenCalled()
  })

  it('만료 이벤트 송신이 던져도 character:stats 송신을 호출하고 만료는 확정된다(재전송 없음)', async () => {
    const { h } = await enteredActive({
      failSend: (event) => event.type === 'combat:upDmgExpired',
    })

    runSlotThrough(h, UNTIL + 1, UNTIL + 1)

    expect(noticeTypes(h)).toEqual(['combat:upDmgExpired', 'character:stats'])
    expect(h.logger.error).toHaveBeenCalledTimes(1)
    expect(h.live().upDmg).toEqual({ until: null, readyAt: READY_AT })

    runSlotThrough(h, UNTIL + 2, UNTIL + 5)
    expect(noticeTypes(h)).toEqual(['combat:upDmgExpired', 'character:stats'])
  })
})

describe('잠력격발 만료 슬롯 — 퇴장→재접속(D21)', () => {
  it('정리 전 만료값으로 세션이 끝나면 통지 0·저장 until 그대로, 재접속 뒤 비활성이고 첫 슬롯이 1회씩 알린다', async () => {
    const { seed, h } = await enteredActive()

    // 만료 틱이 지났지만 슬롯이 돌기 전에 세션이 끝난다.
    h.setNow(UNTIL + 1)
    h.wiring.lifecyclePort.onSessionEnd({
      accountId: UP_DMG_ACCOUNT_ID,
      characterId: ID,
      reason: 'graceExpired',
    })

    expect(noticeTypes(h)).toEqual([])
    const saved = h.markedCharacters().at(-1)
    expect(saved?.upDmg).toEqual({ until: UNTIL, readyAt: READY_AT })
    expect(saved?.lastSeenTick).toBe(UNTIL + 1)
    expect(h.bundle.liveRegistry.get(ID)).toBeUndefined()

    // 다음 접속 — 오프라인 보정(delta 879) 뒤에도 비활성.
    h.flush()
    h.clearEntryEvents()
    await h.enter({ hydrateTick: 2000 })
    expect(h.live().upDmg).toEqual({ until: 1999, readyAt: 3079 })
    expect(h.entryStats()).toMatchObject({ hpMax: resolveHpMax(seed), mpMax: resolveMpMax(seed) })
    expect(F_ISSET(h.state().flags, PUPDMG)).toBe(false)
    expect(noticeTypes(h)).toEqual([])

    // 접속 뒤 첫 슬롯이 정리·통지하고, 이후 슬롯은 다시 알리지 않는다.
    runSlotThrough(h, 2001, 2001)
    expect(noticeTypes(h)).toEqual(['combat:upDmgExpired', 'character:stats'])
    expect(h.live().upDmg).toEqual({ until: null, readyAt: 3079 })
    runSlotThrough(h, 2002, 2005)
    expect(noticeTypes(h)).toEqual(['combat:upDmgExpired', 'character:stats'])
  })
})

// ── 몬스터 라운드 같은 틱 반격(D19·D20) ──────────────────────────────────────

const P = 'char-p'
/** 초인(class 10) — 다중공격 분기가 PUPDMG에만 갇힌다. level ≤ 86이라 첫 분기는 성립하지 않는다. */
const CARETAKER = 10
const LEVEL = 80
/** 반격 시나리오의 만료 틱 — 활성화 시각(START_TICK) 가까이 두어 몬스터 재생이 끼지 않게 한다. */
const COMBAT_UNTIL = START_TICK + 5
const COMBAT_READY_AT = START_TICK + 1000
const CREATURE = `${ARENA}:c0`
const CREATURE_HP = 1000

/** 맨손 초인 1타 굴림 — 명중·자기 주사위 ndice개·크리 없음. 다중공격 굴림은 포함하지 않는다. */
const CARETAKER_STRIKE: readonly number[] = [
  PLAYER_HIT,
  ...new Array<number>(class_stats[CARETAKER]!.ndice).fill(COUNTER_DAMAGE_ROLL),
  NO_CRIT,
]

const harness = useTrackedHarness()

/** P(초인, 활성 upDmg)가 자기를 표적으로 삼은 몬스터와 한 방에 있는 장면. */
async function combatScene(): Promise<LiveWorldHarness> {
  const h = harness({
    arenaCreatures: [
      monster(CREATURE, '고블린', { enemies: [P], hpmax: CREATURE_HP, hpcur: CREATURE_HP }),
    ],
    seeds: [
      player(P, '갑돌', ARENA, {
        class: CARETAKER,
        level: LEVEL,
        lastSeenTick: START_TICK,
        upDmg: { until: COMBAT_UNTIL, readyAt: COMBAT_READY_AT },
      }),
    ],
  })
  await h.enter(P)
  return h
}

/** 맨손 초인 1타 피해 — pdice(+잠력격발 보너스) + 주사위 합 + 힘 보정 + trunc((level+3)/4). */
function caretakerStrike(h: LiveWorldHarness, diceBonus: number): number {
  const self = class_stats[CARETAKER]!
  return (
    self.pdice +
    diceBonus +
    self.ndice * COUNTER_DAMAGE_ROLL +
    bonusOf(h.state(P).effectiveStrength) +
    Math.trunc((LEVEL + 3) / 4)
  )
}

function creatureHp(h: LiveWorldHarness): number {
  const creature = h.creatureIn(h.arena, CREATURE)
  if (creature === undefined) throw new Error('몬스터 없음')
  return creature.hpcur
}

function expiredCount(h: LiveWorldHarness): number {
  return h.eventsFor(P).filter((e) => e.type === 'combat:upDmgExpired').length
}

function characterMarks(h: LiveWorldHarness): number {
  return h.markDirty.mock.calls.filter(
    ([collection, id]) => collection === 'characters' && id === P,
  ).length
}

describe('잠력격발 만료 슬롯 — 같은 틱 몬스터 반격(D19)', () => {
  it('전제: 활성 틱(now == until)의 반격은 다중공격 굴림 2개를 소비하고 맨손 주사위 +5로 친다', async () => {
    const h = await combatScene()
    h.setNow(COMBAT_UNTIL)
    const state = h.state(P)
    const creature = h.creatureIn(h.arena, CREATURE)!
    expect(MISS).toBeLessThan(hitThreshold(toCombatant(creature), toCombatant(state)))
    expect(PLAYER_HIT).toBeGreaterThanOrEqual(
      hitThreshold(toCombatant(state), toCombatant(creature)),
    )
    expect(state.weapon).toBeNull()
    expect(F_ISSET(state.flags, PUPDMG)).toBe(true)

    h.runUpDmgExpiry()
    // 굴림 예산: 몬스터 근접 빗맞음 1 + 다중공격 rng(0,3)·rng(1,4)=2(1타) + 1타 굴림.
    combatRngScript.load([MISS, 0, 2, ...CARETAKER_STRIKE])
    h.runCreatureTick()
    expect(combatRngScript.remaining()).toBe(0)

    expect(expiredCount(h)).toBe(0)
    expect(CREATURE_HP - creatureHp(h)).toBe(expectedCounterDamage(state))
    expect(CREATURE_HP - creatureHp(h)).toBe(caretakerStrike(h, 5))
  })

  it('until+1 틱: 만료 슬롯이 먼저 돌아 같은 틱 반격은 다중공격 굴림 없이 기본 맨손 주사위로 친다', async () => {
    const h = await combatScene()
    h.setNow(COMBAT_UNTIL + 1)

    // boot 순서 — 만료 → creatureTick.
    h.runUpDmgExpiry()
    // 굴림 예산: 몬스터 근접 빗맞음 1 + 1타 굴림(다중공격 굴림 없음).
    combatRngScript.load([MISS, ...CARETAKER_STRIKE])
    h.runCreatureTick()
    expect(combatRngScript.remaining()).toBe(0)

    const state = h.state(P)
    expect(F_ISSET(state.flags, PUPDMG)).toBe(false)
    // 맨손 주사위는 기본 pdice — 잠력격발 +5가 빠진 값이다.
    expect(CREATURE_HP - creatureHp(h)).toBe(caretakerStrike(h, 0))
    expect(expiredCount(h)).toBe(1)
    expect(h.live(P).upDmg).toEqual({ until: null, readyAt: COMBAT_READY_AT })
  })
})

describe('잠력격발 만료 슬롯 — 재조립 실패 경계(D20)', () => {
  it('첫 틱 재조립이 던지면 라이브 until·등록 전투상태 불변·로그 1건, 다음 틱 재시도가 정리·마킹·통지 1회씩 하고 그 틱 반격은 PUPDMG 없다', async () => {
    const h = await combatScene()
    const stale = h.state(P)
    const register = vi.spyOn(h.wiring.combatRegistry, 'register')
    register.mockImplementationOnce(() => {
      throw new Error('재조립 실패 주입')
    })
    const marksBefore = characterMarks(h)
    h.clearSent()

    // 실패 틱 — 반격은 돌리지 않는다(낡은 PUPDMG를 읽을 수 있는 허용 구간, 쿨다운도 소모하지 않는다).
    h.setNow(COMBAT_UNTIL + 1)
    h.runUpDmgExpiry()

    expect(h.live(P).upDmg).toEqual({ until: COMBAT_UNTIL, readyAt: COMBAT_READY_AT })
    expect(h.state(P)).toBe(stale)
    expect(F_ISSET(h.state(P).flags, PUPDMG)).toBe(true)
    expect(h.logger.error).toHaveBeenCalledTimes(1)
    expect(h.eventsFor(P)).toEqual([])
    expect(characterMarks(h)).toBe(marksBefore)

    // 재시도 틱 — 만료 → creatureTick.
    h.setNow(COMBAT_UNTIL + 2)
    h.runUpDmgExpiry()

    expect(h.eventsFor(P).map((e) => e.type)).toEqual(['combat:upDmgExpired', 'character:stats'])
    expect(characterMarks(h)).toBe(marksBefore + 1)
    expect(h.live(P).upDmg).toEqual({ until: null, readyAt: COMBAT_READY_AT })

    combatRngScript.load([MISS, ...CARETAKER_STRIKE])
    h.runCreatureTick()
    expect(combatRngScript.remaining()).toBe(0)
    expect(F_ISSET(h.state(P).flags, PUPDMG)).toBe(false)
    expect(CREATURE_HP - creatureHp(h)).toBe(caretakerStrike(h, 0))
    expect(expiredCount(h)).toBe(1)
    expect(h.logger.error).toHaveBeenCalledTimes(1)
  })
})
