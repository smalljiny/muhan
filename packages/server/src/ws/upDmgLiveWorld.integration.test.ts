import { describe, it, expect, vi, afterEach } from 'vitest'
import {
  StatIndex,
  bonusOf,
  isUpDmgActive,
  resolveHpMax,
  resolveMpMax,
  serverEventSchema,
  UP_DMG_EFFECT_SEC,
  UP_DMG_SUCCESS_COOLDOWN_SEC,
  UP_DMG_VITAL_BONUS,
  type Character,
  type ServerEvent,
} from 'shared'

// 굴림 결정성 — wiring이 `defaultCombatRng`를 하드코딩하므로 그 export만 스크립트 큐로 바꾼다
// (`upDmgExpiryLiveWorld.integration.test.ts`와 같은 문서화된 예외). 잠력격발 굴림 seam(upDmgRng)은 wiring이
// `createUpDmgRng(defaultCombatRng)`로 만들므로 같은 큐에서 나간다.
vi.mock('../combat/dice.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../combat/dice.js')>()
  const { combatRngScript } = await import('./scriptedCombatRng.testutil.js')
  return { ...actual, defaultCombatRng: combatRngScript.rng }
})

import { combatRngScript } from './scriptedCombatRng.testutil.js'
import {
  ARENA,
  START_TICK,
  monster,
  player,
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
import { INVINCIBLE } from '../combat/constants.js'
import { upDmgSucceeds, upDmgWaitMessage } from '../combat/upDmg.js'
import { F_ISSET, PUPDMG } from '../world/hexFlags.js'
import { buildGameCommandDeps } from './commandRegistryDeps.js'
import type { LiveWorldWiring } from './liveWorldWiring.js'
import { createNoopChannelAdapter } from './noopChannelAdapter.js'
import { createPermissivePermissionAdapter } from './permissivePermissionAdapter.js'
import { createCommandRegistry, dispatch, type DispatchResult } from './router.js'

/**
 * 잠력격발 명령 라이브 월드 통합 테스트(#249 Story 11, 스펙 G1·G2·G3).
 *
 * 프로덕션 조립(`createLiveWorldWiring`)의 deps를 plugin과 같은 `buildGameCommandDeps`로 라우터 레지스트리에
 * 연결하고 `dispatch`로 `combat:upDmg`를 보낸다. 핸들러 deps를 손으로 조립하지 않는다. 굴림만 스크립트 큐다.
 *
 * - 시전 성공·재조립 실패는 관찰자가 필요해 몬스터 전투 하네스(`creatureTickLiveWorld.testutil.ts`)를 쓴다.
 * - 대기 거부·재시전 만료 우선은 단일 캐릭터 잠력격발 하네스(`upDmgLiveWorld.testutil.ts`)를 쓴다. "정리 전
 *   만료값"은 활성으로 진입한 뒤 만료 슬롯을 돌리지 않고 시계만 `until` 너머로 옮겨 재현한다.
 *
 * 굴림 예산: 판정까지 간 명령만 `mrand(1,100)` 1회, 거부 경로 0회.
 */

/** 성공 굴림 — `mrand(1,100)` 최솟값. 전제 `it`이 시드 성공률로 성공임을 단언한다. */
const UP_DMG_PASS = 1

/** 라우터 레지스트리 — plugin과 같은 `buildGameCommandDeps(wiring, liveWorldBinding)`. */
function dispatchUpDmg(
  wiring: LiveWorldWiring,
  characterId: string,
  accountId: string,
): DispatchResult {
  const registry = createCommandRegistry(
    createNoopChannelAdapter({ info: vi.fn() }),
    buildGameCommandDeps(wiring, wiring.liveWorldBinding),
  )
  return dispatch(
    registry,
    { type: 'combat:upDmg', id: 'u1' },
    { accountId, characterId },
    createPermissivePermissionAdapter(),
  )
}

function expectWireValid(events: readonly ServerEvent[]): void {
  for (const event of events) {
    expect(serverEventSchema.safeParse(event).success, JSON.stringify(event)).toBe(true)
  }
}

afterEach(() => {
  vi.restoreAllMocks()
})

// ── 관찰자가 있는 장면(몬스터 전투 하네스) ───────────────────────────────────

const A = 'char-a'
const B = 'char-b'
const A_NAME = '격발자'
const B_NAME = '구경꾼'
const CREATURE = `${ARENA}:c0`

const harness = useTrackedHarness()

/** 무적 A(체력·마력 덜 참, 첫 사용 — upDmg 키 없음)와 관찰자 B가 한 방에 있고, 몬스터가 A와 싸우는 중이다. */
function seedA(): Character {
  return player(A, A_NAME, ARENA, {
    class: INVINCIBLE,
    hpCurrent: 10,
    mpCurrent: 1,
    lastSeenTick: START_TICK,
  })
}

async function combatScene(): Promise<LiveWorldHarness> {
  const h = harness({
    arenaCreatures: [monster(CREATURE, '고블린', { enemies: [A] })],
    seeds: [seedA(), player(B, B_NAME, ARENA, { lastSeenTick: START_TICK })],
  })
  await h.enter(A)
  await h.enter(B)
  h.clearSent()
  return h
}

function characterMarks(h: LiveWorldHarness, id: string): number {
  return h.markDirty.mock.calls.filter(
    ([collection, cid]) => collection === 'characters' && cid === id,
  ).length
}

describe('잠력격발 명령 — 결정성 전제', () => {
  it('시드 A(무적 level 7)와 잠력격발 하네스 시드는 굴림 1에 성공한다', () => {
    for (const seed of [seedA(), seedUpDmgCharacter({ class: INVINCIBLE })]) {
      const input = { level: seed.level, dexBonus: bonusOf(seed.stats[StatIndex.dexterity]) }
      expect(upDmgSucceeds(input, UP_DMG_PASS)).toBe(true)
    }
    // 시드 체력·마력이 기본 최대치보다 낮아 "가득 채움"이 관측 가능하다.
    expect(seedA().hpCurrent).toBeLessThan(resolveHpMax(seedA()))
    expect(seedA().mpCurrent).toBeLessThan(resolveMpMax(seedA()))
  })
})

describe('잠력격발 명령 — 시전 성공(전투 중)', () => {
  it('A는 upDmgResult{true} → 늘어난 최대치로 가득 찬 character:stats를, B는 upDmgObserved를 받고, until+1 틱에 만료 통지가 1회 간다', async () => {
    const h = await combatScene()
    expect(h.creatureIn(h.arena, CREATURE)?.enemies).toContain(A)
    const seed = seedA()
    const hpMax = resolveHpMax(seed) + UP_DMG_VITAL_BONUS
    const mpMax = resolveMpMax(seed) + UP_DMG_VITAL_BONUS
    const until = START_TICK + UP_DMG_EFFECT_SEC
    const readyAt = START_TICK + UP_DMG_SUCCESS_COOLDOWN_SEC

    combatRngScript.load([UP_DMG_PASS])
    const result = dispatchUpDmg(h.wiring, A, `acct-${A}`)
    expect(combatRngScript.remaining()).toBe(0)

    expect(result.outcome).toBe('handled')
    expect(result.events.map((e) => e.type)).toEqual(['combat:upDmgResult', 'character:stats'])
    expect(result.events[0]).toEqual({ type: 'combat:upDmgResult', succeeded: true })
    expect(result.events[1]).toMatchObject({ hpMax, mpMax, hpCurrent: hpMax, mpCurrent: mpMax })
    expectWireValid(result.events)

    // 관찰자 B만 1건 — 본인 A에게는 송신 경로로 아무것도 가지 않는다.
    expect(h.eventsFor(B)).toEqual([
      { type: 'combat:upDmgObserved', actor: { characterId: A, name: A_NAME }, succeeded: true },
    ])
    expect(h.eventsFor(A)).toEqual([])

    // 라이브 문서·등록 전투상태.
    const live = h.live(A)
    expect(live.upDmg).toEqual({ until, readyAt })
    expect(live.hpCurrent).toBe(hpMax)
    expect(live.mpCurrent).toBe(mpMax)
    const state = h.state(A)
    expect(F_ISSET(state.flags, PUPDMG)).toBe(true)
    expect(state.hpCurrent).toBe(hpMax)
    expect(state.mpCurrent).toBe(mpMax)
    expect(h.lastSaved(A)?.upDmg).toEqual({ until, readyAt })

    // until 틱까지 만료 통지 0, until+1 틱에 1회, 이후 0.
    h.setNow(until)
    h.runUpDmgExpiry()
    expect(h.eventsFor(A)).toEqual([])
    h.setNow(until + 1)
    h.runUpDmgExpiry()
    expect(h.eventsFor(A).map((e) => e.type)).toEqual(['combat:upDmgExpired', 'character:stats'])
    expect(h.live(A).upDmg).toEqual({ until: null, readyAt })
    expect(F_ISSET(h.state(A).flags, PUPDMG)).toBe(false)
    for (let tick = until + 2; tick <= until + 30; tick += 1) {
      h.setNow(tick)
      h.runUpDmgExpiry()
    }
    expect(h.eventsFor(A).map((e) => e.type)).toEqual(['combat:upDmgExpired', 'character:stats'])
    expect(h.logger.error).not.toHaveBeenCalled()
  })
})

describe('잠력격발 명령 — 성공 재조립 실패(D5)', () => {
  it('재조립이 던지면 error{internal}이고 라이브·전투상태·저장·결과·관찰자 통지가 모두 시전 전 그대로다', async () => {
    const h = await combatScene()
    const before = h.live(A)
    const staleState = h.state(A)
    const hpBefore = staleState.hpCurrent
    const mpBefore = staleState.mpCurrent
    const marksBefore = characterMarks(h, A)
    const register = vi.spyOn(h.wiring.combatRegistry, 'register').mockImplementationOnce(() => {
      throw new Error('재조립 실패 주입')
    })

    combatRngScript.load([UP_DMG_PASS])
    const result = dispatchUpDmg(h.wiring, A, `acct-${A}`)
    expect(combatRngScript.remaining()).toBe(0)
    expect(register).toHaveBeenCalledTimes(1)

    expect(result.outcome).toBe('rejected')
    expect(result.events).toHaveLength(1)
    expect(result.events[0]).toMatchObject({ type: 'error', code: 'internal', correlationId: 'u1' })
    expect(result.events.some((e) => e.type === 'combat:upDmgResult')).toBe(false)

    const live = h.live(A)
    expect(live).toBe(before)
    expect(isUpDmgActive(live, h.now())).toBe(false)
    expect(live.hpCurrent).toBe(before.hpCurrent)
    expect(live.mpCurrent).toBe(before.mpCurrent)
    expect(h.state(A)).toBe(staleState)
    expect(F_ISSET(h.state(A).flags, PUPDMG)).toBe(false)
    expect(h.state(A).hpCurrent).toBe(hpBefore)
    expect(h.state(A).mpCurrent).toBe(mpBefore)
    expect(characterMarks(h, A)).toBe(marksBefore)
    expect(h.allSent()).toEqual([])
    // 예외는 라우터가 internal로 격리한다 — 묶음 logger로는 기록하지 않는다.
    expect(h.logger.error).not.toHaveBeenCalled()
  })
})

// ── 단일 캐릭터 장면(잠력격발 하네스) ────────────────────────────────────────

const ID = UP_DMG_CHARACTER_ID
/** 진입 틱 == 저장 lastSeenTick — 오프라인 보정(delta 0)이 끼지 않는다. */
const ENTRY_TICK = 1000
const UNTIL = 1120
const READY_AT = 2200

/** 활성 upDmg로 진입한 무적 캐릭터. 이후 시계만 옮기면 라이브 문서가 "정리 전 만료값"이 된다. */
async function enteredActive(): Promise<UpDmgLiveWorldHarness> {
  const seed = seedUpDmgCharacter({
    class: INVINCIBLE,
    lastSeenTick: ENTRY_TICK,
    upDmg: { until: UNTIL, readyAt: READY_AT },
  })
  const h = buildUpDmgHarness(seed)
  await h.enter({ hydrateTick: ENTRY_TICK })
  return h
}

function noticeTypes(h: UpDmgLiveWorldHarness): string[] {
  return h.sent
    .filter(
      ({ to, event }) =>
        to === ID && (event.type === 'combat:upDmgExpired' || event.type === 'character:stats'),
    )
    .map(({ event }) => event.type)
}

function runSlotThrough(h: UpDmgLiveWorldHarness, from: number, to: number): void {
  for (let tick = from; tick <= to; tick += 1) {
    h.setNow(tick)
    h.runExpirySlot()
  }
}

describe('잠력격발 명령 — 대기 거부의 만료 우선 정리(D21·D8)', () => {
  it('정리 전 만료값 + readyAt > now: 만료 이벤트·character:stats 1회씩 뒤 error{rule_rejected} 1개, 문서는 until=null·readyAt 유지, 이후 슬롯 재통지 0', async () => {
    const h = await enteredActive()
    const now = UNTIL + 1
    h.setNow(now)
    expect(h.live().upDmg).toEqual({ until: UNTIL, readyAt: READY_AT })
    expect(noticeTypes(h)).toEqual([])
    const marksBefore = h.markedCharacters().length

    combatRngScript.load([])
    const result = dispatchUpDmg(h.wiring, ID, UP_DMG_ACCOUNT_ID)
    expect(combatRngScript.consumed()).toEqual([])

    // 응답은 거부 1개 — 결과 이벤트 없음.
    expect(result.outcome).toBe('handled')
    expect(result.events).toEqual([
      {
        type: 'error',
        code: 'rule_rejected',
        message: upDmgWaitMessage(READY_AT - now),
        correlationId: 'u1',
      },
    ])
    // 응답 전에 만료 통지가 1회씩 이미 나갔다.
    expect(noticeTypes(h)).toEqual(['combat:upDmgExpired', 'character:stats'])
    expectWireValid(h.sent.map(({ event }) => event))

    // 결과 문서 — 정리만 확정되고 거부는 문서를 바꾸지 않는다(대기 미소모).
    expect(h.live().upDmg).toEqual({ until: null, readyAt: READY_AT })
    expect(F_ISSET(h.state().flags, PUPDMG)).toBe(false)
    const marks = h.markedCharacters().slice(marksBefore)
    expect(marks).toHaveLength(1)
    expect(marks[0]?.upDmg).toEqual({ until: null, readyAt: READY_AT })

    // 이후 슬롯은 같은 만료를 다시 알리지 않는다.
    runSlotThrough(h, now, now + 30)
    expect(noticeTypes(h)).toEqual(['combat:upDmgExpired', 'character:stats'])
    expect(h.markedCharacters().slice(marksBefore)).toHaveLength(1)
    expect(h.logger.error).not.toHaveBeenCalled()
  })
})

describe('잠력격발 명령 — 재시전 만료 우선 성공(D21)', () => {
  it('정리 전 만료값 + readyAt <= now: 이전 만료 통지 1회 뒤 새 결과, 이후 슬롯은 이전 만료를 다시 알리지 않는다', async () => {
    const h = await enteredActive()
    const now = READY_AT
    h.setNow(now)
    expect(h.live().upDmg).toEqual({ until: UNTIL, readyAt: READY_AT })

    combatRngScript.load([UP_DMG_PASS])
    const result = dispatchUpDmg(h.wiring, ID, UP_DMG_ACCOUNT_ID)
    expect(combatRngScript.remaining()).toBe(0)

    // 이전 만료 통지(송신)가 새 결과(반환) 앞에 1회.
    expect(noticeTypes(h)).toEqual(['combat:upDmgExpired', 'character:stats'])
    expect(result.outcome).toBe('handled')
    expect(result.events.map((e) => e.type)).toEqual(['combat:upDmgResult', 'character:stats'])
    expect(result.events[0]).toEqual({ type: 'combat:upDmgResult', succeeded: true })
    expectWireValid([...h.sent.map(({ event }) => event), ...result.events])

    const until = now + UP_DMG_EFFECT_SEC
    expect(h.live().upDmg).toEqual({ until, readyAt: now + UP_DMG_SUCCESS_COOLDOWN_SEC })
    expect(F_ISSET(h.state().flags, PUPDMG)).toBe(true)

    // 새 효과가 도는 동안 이전 만료 재통지 0.
    runSlotThrough(h, now, until)
    expect(noticeTypes(h)).toEqual(['combat:upDmgExpired', 'character:stats'])
    expect(F_ISSET(h.state().flags, PUPDMG)).toBe(true)
    expect(h.logger.error).not.toHaveBeenCalled()
  })
})
