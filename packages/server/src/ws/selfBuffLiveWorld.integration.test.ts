import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  SELF_BUFF_RULES,
  StatIndex,
  bonusOf,
  effectiveStatsAt,
  isSelfBuffActive,
  selfBuffDuration,
  serverEventSchema,
  type Character,
  type SelfBuffSkill,
  type ServerEvent,
} from 'shared'

// 굴림 결정성 — wiring이 `defaultCombatRng`를 하드코딩하므로 그 export만 스크립트 큐로 바꾼다
// (`upDmgLiveWorld.integration.test.ts`와 같은 문서화된 예외). 자기 강화 굴림 seam(selfBuffRng)은
// `upDmgDeps.upDmgRng` 참조 그대로라(D12) 같은 큐에서 나간다.
vi.mock('../combat/dice.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../combat/dice.js')>()
  const { combatRngScript } = await import('./scriptedCombatRng.testutil.js')
  return { ...actual, defaultCombatRng: combatRngScript.rng }
})

import { combatRngScript } from './scriptedCombatRng.testutil.js'
import {
  ARENA,
  START_TICK,
  player,
  useTrackedHarness,
  type LiveWorldHarness,
} from './creatureTickLiveWorld.testutil.js'
import {
  UP_DMG_ACCOUNT_ID,
  UP_DMG_CHARACTER_ID,
  buildUpDmgHarness,
  seedUpDmgCharacter,
} from './upDmgLiveWorld.testutil.js'
import { RANGER } from '../combat/constants.js'
import { upDmgSucceeds } from '../combat/upDmg.js'
import { F_ISSET, PHASTE } from '../world/hexFlags.js'
import { buildGameCommandDeps } from './commandRegistryDeps.js'
import type { LiveWorldWiring } from './liveWorldWiring.js'
import { createNoopChannelAdapter } from './noopChannelAdapter.js'
import { createPermissivePermissionAdapter } from './permissivePermissionAdapter.js'
import { createCommandRegistry, dispatch, type DispatchResult } from './router.js'

/**
 * 자기 강화 기술 라이브 월드 통합 테스트(class-self-buff-skills Story 9, 스펙 G1·G3·G5, D9).
 *
 * 프로덕션 조립(`createLiveWorldWiring`)의 deps를 plugin과 같은 `buildGameCommandDeps`로 라우터 레지스트리에
 * 연결하고 `dispatch`로 `skill:selfBuff`를 보낸다. 만료는 boot와 같은 잠력격발 만료 슬롯(1Hz)이 정리한다 —
 * 같은 루틴이 다섯 기술도 정리하므로 부팅·조립 코드는 바뀌지 않는다. 굴림만 스크립트 큐다.
 *
 * - 성공·관찰·만료는 관찰자가 필요해 몬스터 전투 하네스(`creatureTickLiveWorld.testutil.ts`)를 쓴다.
 * - 퇴장·재접속 복원은 단일 캐릭터 하네스(`upDmgLiveWorld.testutil.ts`)의 `flush` → `enter`로 재현한다.
 *
 * 굴림 예산: 판정까지 간 명령만 `mrand(1,100)` 1회.
 */

/** 성공 굴림 — `mrand(1,100)` 최솟값. 전제 `it`이 시드 성공률로 성공임을 단언한다. */
const PASS = 1
const HASTE: SelfBuffSkill = 'haste'
const HASTE_DELTA = SELF_BUFF_RULES.haste.statDelta?.delta ?? 0

function dispatchSelfBuff(
  wiring: LiveWorldWiring,
  characterId: string,
  accountId: string,
  skill: SelfBuffSkill,
): DispatchResult {
  const registry = createCommandRegistry(
    createNoopChannelAdapter({ info: vi.fn() }),
    buildGameCommandDeps(wiring, wiring.liveWorldBinding),
  )
  return dispatch(
    registry,
    { type: 'skill:selfBuff', id: 's1', skill },
    { accountId, characterId },
    createPermissivePermissionAdapter(),
  )
}

function expectWireValid(events: readonly ServerEvent[]): void {
  for (const event of events) {
    expect(serverEventSchema.safeParse(event).success, JSON.stringify(event)).toBe(true)
  }
}

function dexOf(event: ServerEvent | undefined): number | undefined {
  return event?.type === 'character:stats' ? event.stats[StatIndex.dexterity] : undefined
}

afterEach(() => {
  vi.restoreAllMocks()
})

// ── 관찰자가 있는 장면(몬스터 전투 하네스, 몬스터 없음) ──────────────────────

const A = 'char-ranger'
const B = 'char-watcher'
const A_NAME = '포졸'
const B_NAME = '구경꾼'

/** 포졸(RANGER) A — 활보법 허용 클래스, 첫 사용(selfBuffs 키 없음). */
function seedA(): Character {
  return player(A, A_NAME, ARENA, { class: RANGER, lastSeenTick: START_TICK })
}

const harness = useTrackedHarness()

async function scene(): Promise<LiveWorldHarness> {
  const h = harness({
    seeds: [seedA(), player(B, B_NAME, ARENA, { lastSeenTick: START_TICK })],
  })
  await h.enter(A)
  await h.enter(B)
  h.clearSent()
  return h
}

describe('자기 강화 기술 라이브 월드 — 결정성 전제', () => {
  it('시드 포졸(level 7)은 굴림 1에 활보법이 성공하고, 지속은 selfBuffDuration을 따른다', () => {
    const seed = seedA()
    const input = { level: seed.level, dexBonus: bonusOf(seed.stats[StatIndex.dexterity]) }
    expect(upDmgSucceeds(input, PASS)).toBe(true)
    expect(selfBuffDuration(HASTE, seed.level)).toBeGreaterThan(0)
    expect(HASTE_DELTA).toBe(15)
  })
})

describe('자기 강화 기술 라이브 월드 — 성공·관찰·만료 슬롯', () => {
  it('활보법 성공은 본인 결과·민첩 +15 스탯, 관찰자 통지를 내고, until+1 틱 슬롯이 만료·base 스탯을 1회 보낸다', async () => {
    const h = await scene()
    const seed = seedA()
    const baseDex = seed.stats[StatIndex.dexterity]
    const until = START_TICK + selfBuffDuration(HASTE, seed.level)
    const readyAt = START_TICK + SELF_BUFF_RULES.haste.cooldownSec

    combatRngScript.load([PASS])
    const result = dispatchSelfBuff(h.wiring, A, `acct-${A}`, HASTE)
    expect(combatRngScript.remaining()).toBe(0)

    expect(result.outcome).toBe('handled')
    expect(result.events.map((e) => e.type)).toEqual(['skill:selfBuffResult', 'character:stats'])
    expect(result.events[0]).toEqual({
      type: 'skill:selfBuffResult',
      skill: HASTE,
      succeeded: true,
    })
    expect(dexOf(result.events[1])).toBe(baseDex + HASTE_DELTA)
    expectWireValid(result.events)

    // 관찰자 B만 1건 — 본인 A에게는 송신 경로로 아무것도 가지 않는다.
    expect(h.eventsFor(B)).toEqual([
      {
        type: 'skill:selfBuffObserved',
        skill: HASTE,
        actor: { characterId: A, name: A_NAME },
        succeeded: true,
      },
    ])
    expect(h.eventsFor(A)).toEqual([])
    expect(h.live(A).selfBuffs?.haste).toEqual({ until, readyAt })
    expect(F_ISSET(h.state(A).flags, PHASTE)).toBe(true)

    // until 틱까지 만료 통지 0.
    h.setNow(until)
    h.runUpDmgExpiry()
    expect(h.eventsFor(A)).toEqual([])

    // until+1 틱 — 만료 이벤트 → base 민첩 character:stats.
    h.setNow(until + 1)
    h.runUpDmgExpiry()
    const notices = h.eventsFor(A)
    expect(notices.map((e) => e.type)).toEqual(['skill:selfBuffExpired', 'character:stats'])
    expect(notices[0]).toEqual({ type: 'skill:selfBuffExpired', skill: HASTE })
    expect(dexOf(notices[1])).toBe(baseDex)
    expectWireValid(notices)
    expect(h.live(A).selfBuffs?.haste).toEqual({ until: null, readyAt })
    expect(F_ISSET(h.state(A).flags, PHASTE)).toBe(false)
    // 관찰자에게는 만료 통지가 가지 않는다(본인만).
    expect(h.eventsFor(B)).toHaveLength(1)

    // 이후 슬롯은 같은 만료를 다시 알리지 않는다.
    for (let tick = until + 2; tick <= until + 10; tick += 1) {
      h.setNow(tick)
      h.runUpDmgExpiry()
    }
    expect(h.eventsFor(A)).toHaveLength(2)
    expect(h.logger.error).not.toHaveBeenCalled()
  })
})

// ── 퇴장·재접속(단일 캐릭터 하네스) ─────────────────────────────────────────

const ID = UP_DMG_CHARACTER_ID
/** 진입 틱 == 저장 lastSeenTick — 첫 진입에는 오프라인 보정(delta 0)이 끼지 않는다. */
const ENTRY_TICK = 1000
/** 활성 중 퇴장 틱. */
const LEAVE_TICK = 1010
/** 재접속 틱 — 오프라인 delta = REENTER_TICK − LEAVE_TICK. */
const REENTER_TICK = 2000

describe('자기 강화 기술 라이브 월드 — 활성 중 퇴장·재접속 복원(G5)', () => {
  it('selfBuffs가 저장·복원되고 오프라인 보정만큼 밀린 until로 활성 판정하며, 보정된 until+1 슬롯이 만료를 알린다', async () => {
    const seed = seedUpDmgCharacter({ class: RANGER, lastSeenTick: ENTRY_TICK })
    const baseDex = seed.stats[StatIndex.dexterity]
    const h = buildUpDmgHarness(seed)
    await h.enter({ hydrateTick: ENTRY_TICK })

    combatRngScript.load([PASS])
    const result = dispatchSelfBuff(h.wiring, ID, UP_DMG_ACCOUNT_ID, HASTE)
    expect(combatRngScript.remaining()).toBe(0)
    expect(result.events[0]).toMatchObject({ type: 'skill:selfBuffResult', succeeded: true })
    const until = ENTRY_TICK + selfBuffDuration(HASTE, seed.level)
    const readyAt = ENTRY_TICK + SELF_BUFF_RULES.haste.cooldownSec
    expect(h.live().selfBuffs?.haste).toEqual({ until, readyAt })

    // 활성 중 세션 종료 — 저장 스냅샷에 selfBuffs가 실린다.
    h.setNow(LEAVE_TICK)
    h.wiring.lifecyclePort.onSessionEnd({
      accountId: UP_DMG_ACCOUNT_ID,
      characterId: ID,
      reason: 'graceExpired',
    })
    const saved = h.markedCharacters().at(-1)
    expect(saved?.selfBuffs?.haste).toEqual({ until, readyAt })
    expect(saved?.lastSeenTick).toBe(LEAVE_TICK)
    expect(h.bundle.liveRegistry.get(ID)).toBeUndefined()

    // 재접속 — 오프라인 보정(delta)이 until·readyAt을 함께 민다.
    h.flush()
    h.clearEntryEvents()
    await h.enter({ hydrateTick: REENTER_TICK })
    const delta = REENTER_TICK - LEAVE_TICK
    const shiftedUntil = until + delta
    expect(h.live().selfBuffs?.haste).toEqual({ until: shiftedUntil, readyAt: readyAt + delta })
    expect(isSelfBuffActive(h.live(), HASTE, REENTER_TICK)).toBe(true)
    expect(dexOf(h.entryStats())).toBe(baseDex + HASTE_DELTA)
    expect(effectiveStatsAt(h.live(), REENTER_TICK)[StatIndex.dexterity]).toBe(
      baseDex + HASTE_DELTA,
    )
    expect(F_ISSET(h.state().flags, PHASTE)).toBe(true)

    // 보정된 until까지는 슬롯이 아무것도 보내지 않고, until+1에 만료·base 스탯을 1회 보낸다.
    const selfBuffNotices = (): ServerEvent[] =>
      h.sent
        .filter(
          ({ to, event }) =>
            to === ID &&
            (event.type === 'skill:selfBuffExpired' || event.type === 'character:stats'),
        )
        .map(({ event }) => event)
    h.setNow(shiftedUntil)
    h.runExpirySlot()
    expect(selfBuffNotices()).toEqual([])
    h.setNow(shiftedUntil + 1)
    h.runExpirySlot()
    const notices = selfBuffNotices()
    expect(notices.map((e) => e.type)).toEqual(['skill:selfBuffExpired', 'character:stats'])
    expect(dexOf(notices[1])).toBe(baseDex)
    expect(F_ISSET(h.state().flags, PHASTE)).toBe(false)
    expect(h.logger.error).not.toHaveBeenCalled()
  })
})
