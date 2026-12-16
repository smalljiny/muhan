import type { Character, RoomNode, ServerEvent } from 'shared'
import { composeCharacterFlags } from '../character/flags.js'
import { applyVitals } from '../combat/applyVitals.js'
import type { CombatRegistry } from '../combat/combatRegistry.js'
import type { CombatRng } from '../combat/dice.js'
import { resolveHealthPulse } from '../combat/healthPulse.js'
import type { PlayerCombatState } from '../combat/playerState.js'
import type { HealthPulseHandler } from '../world/healthPulseBinding.js'
import type { EntryLogger } from '../world/liveCharacterEntry.js'
import type { LiveCharacter, LiveCharacterRegistry } from '../world/liveCharacterRegistry.js'
import type { MarkCharacterDirty } from '../world/markCharacterDirty.js'
import type { DeathSeams } from './assembleDeathSeams.js'
import { characterStatsEvent } from './characterStatsEvent.js'
import { sendDeathInventory, sendDeathRoomView } from './deathDropNotice.js'
import { safeLogError, type SafeLogError } from './isolate.js'
import { refreshCombatState } from './refreshCombatState.js'
import { sendRevivalNotice, type RevivalNoticeDeps } from './revivalNotice.js'
import type { SendToRoom } from './roomBroadcast.js'

/**
 * 플레이어별 health-pulse 라이브 처리기(스펙 §3.3, D1) — 1Hz 월드 tick 슬롯(`world/healthPulseBinding.ts`)에
 * 꽂혀 라이브 플레이어마다 오라클 `LT_HEALS` 스케줄을 돌리고, 도래한 플레이어에게 `resolveHealthPulse`
 * (재생·DoT 단일 resolver)를 적용해 전투상태·라이브 문서·영속·통지에 반영한다.
 *
 * ## 시각
 * 처리기는 `deps.now()`를 호출당 1회 읽는다(combatTick·공격 핸들러와 같은 tick 도메인). 슬롯이 넘기는
 * `tickSec`은 쓰지 않는다 — 상태이상 `until`·`nextAttackAt`이 모두 `now` 도메인이라 섞이면 판정이 갈린다.
 *
 * ## 단계(§3.3)
 *   1. 스케줄 `Map<characterId, {lastAt, interval}>`은 이 처리기 인스턴스가 소유한다(영속하지 않음, D9).
 *      처음 보는 플레이어는 `{lastAt: now, interval: INITIAL_HEAL_INTERVAL_SEC}`, 레지스트리에서 빠진
 *      플레이어의 엔트리는 같은 순회에서 지운다(재접속하면 처음부터).
 *   2. `now > lastAt + interval`인 플레이어만 처리한다. 전투상태 또는 방이 없으면 로그를 남기고 건너뛴다.
 *   3. 입력 = 라이브 문서에 `applyVitals`로 전투상태 hp·mp를 얹은 문서(세션 중 hp 기준은 전투상태, D8),
 *      flags = `composeCharacterFlags(입력, now)`. 전투상태 hp가 음수면 `applyVitals`가 0으로 클램프한 값에서
 *      재생한다.
 *   4. statusEffects가 바뀌었으면(RPPOIS 부여) 라이브 문서에 **statusEffects만** 얹어 등록하고(hp·mp 등
 *      나머지는 라이브 문서 그대로 — `statusGrant`의 부여 형태와 같다) `refreshCombatState`로 재조립한 뒤,
 *      이후 단계는 레지스트리에서 **다시 읽은** 전투상태를 쓴다. 그 전투상태의 hp·mp를 결과값으로
 *      in-place 갱신하고(carve-out), 쿨다운이 있으면 `nextAttackAt = now + cooldown`으로 덮어쓴다(D14).
 *      RPPOIS 상주 중에는 resolver가 같은 statusEffects 참조를 돌려주므로 재조립은 부여 pulse 1회뿐이다.
 *   5. 사망이면 사망 seam → 부활 이동 알림(출발 방 = pulse 시점 방) → 본인 `inventory:snapshot{reason:'death'}`
 *      → 사망한 방(pulse 시점 방) 점유자 중 사망자를 뺀 전원에게 그 방의 관찰자별 `world:room`(#226,
 *      `ws/deathDropNotice.ts`, 출발 방 = 부활 방이어도 보낸다 — 플랜 OQ1) → 부활 문서 `character:stats`.
 *      6단계 생략. 네 전송은 각각 격리한다(앞 전송이 실패해도 뒤 전송은 나간다).
 *      - 순서가 라운드 통지기(stats → 이동 알림)와 반대인 것은 스펙 §3.3 5단계 순서를 따른 것이다. 통지기는
 *        `combat:round` 다음에 바로 stats를 묶어 보내야 하지만, pulse에는 앞선 라운드 이벤트가 없다.
 *      - 사망 seam이 조립 오류로 조기 반환하면(부활 방·라이브 엔트리 없음, seam이 로그) 레지스트리의 현재
 *        문서를 그대로 알리고 보낸다. death 스냅샷도 현재 라이브 소지품으로 보낸다(사망 1건 = 스냅샷 1건).
 *   6. 생존이면 최신 라이브 문서에 `applyVitals`로 되써 등록·마킹하고, hp·mp가 바뀌었을 때만 stats(D10).
 *   7. 예외는 플레이어 단위로 격리해 `{err, characterId}`를 남기고 다음 플레이어로 넘어간다.
 *
 * ## 건너뜀·예외 시 스케줄
 * 도래한 플레이어는 처리 **전에** `lastAt = now`(interval 유지)로 당겨 둔다. 4단계가 결과 interval로 덮어쓰고,
 * 건너뜀·예외면 그대로 남아 다음 시도가 한 주기 뒤가 된다 — 같은 원인의 로그가 매초 반복되지 않는다.
 *
 * ## 영속 마킹은 경로당 1회
 * 생존 경로는 6단계에서 1회 마킹한다. 사망 경로는 사망 seam(`firePlayerDeath` (4))이 부활 문서를 이미
 * 마킹하므로 여기서 다시 마킹하지 않는다(의도적 — 같은 문서의 이중 마킹은 last-write-wins라 무해하지만
 * 단일 writer를 유지한다). 4단계의 RPPOIS 등록도 마킹하지 않는다 — 어느 경로든 뒤에서 최종 문서가
 * 마킹된다(생존: 6단계, 사망: seam이 poison을 해제한 부활 문서).
 */

/**
 * 처음 보는 플레이어의 첫 `LT_HEALS.interval`(초). 포트는 1Hz로 평가하고 최초 관측 시 `lastAt = now`로
 * 등록한 뒤 `now > lastAt + interval`(엄격 비교)로 판정하므로, 첫 pulse는 최초 관측 후 6초에 실행된다.
 *
 * 오라클 확인 결과(OQ1): 신규 캐릭터는 `zero()`(command1.c:217) 뒤 `init_ply`가 기준 시각을 정해
 * (player.c:92, 121-126) `LT_HEALS = {ltime: t, interval: 0}`으로 시작한다. 기존 캐릭터는 저장된 잔여
 * 대기를 이어받는다. 평가는 진입 시 `init_ply`의 `update_ply`(player.c:219, 재생 조건 `t > LT(...)`는
 * 엄격 비교라 같은 초면 미통과, player.c:587), `update_users` 20초 정기 호출(update.c:49-50), 종료
 * 경로(command5.c:1093, player.c:325)에서 일어나 포트의 1Hz 평가와 다르다. 상수와 동작은 그대로 둔다.
 * 초기값·평가 주기 정합은 담당 이슈 미등록이다.
 */
export const INITIAL_HEAL_INTERVAL_SEC = 5

export interface HealthPulseWiringDeps {
  readonly liveRegistry: Pick<LiveCharacterRegistry, 'get' | 'register' | 'list'>
  readonly combatRegistry: Pick<CombatRegistry, 'get' | 'register'>
  /** 방 번호 → 라이브 방 노드(pulse 시점 방 해석). */
  readonly resolveRoomById: (roomId: number) => RoomNode | undefined
  readonly now: () => number
  readonly rng: CombatRng
  readonly markCharacterDirty: MarkCharacterDirty
  readonly sendToCharacter: (characterId: string, event: ServerEvent) => void
  /** 방 송신기 — 라이브 월드의 presence 방송기·라운드 통지기와 **같은 인스턴스**(사망한 방 world:room). */
  readonly sendToRoom: SendToRoom
  /** DoT 사망 seam — 전투 경로와 같은 인스턴스(`assembleDeathSeams`). */
  readonly firePlayerDeath: DeathSeams['firePlayerDeath']
  /**
   * 부활 이동 알림 전용 의존. 방 해석·전송은 최상위 `resolveRoomById`·`sendToCharacter`를, `logError`는 이
   * 처리기의 안전 로거를 합성해 쓴다.
   */
  readonly revival: Pick<
    RevivalNoticeDeps,
    'resolveCharacterName' | 'resolveActorFlags' | 'presence'
  >
  readonly logger: EntryLogger
}

/** 플레이어별 `LT_HEALS` 스케줄. */
interface HealSchedule {
  readonly lastAt: number
  readonly interval: number
}

/** 한 처리기 호출 동안 플레이어 처리가 공유하는 문맥. */
interface PulseContext {
  readonly deps: HealthPulseWiringDeps
  readonly logError: SafeLogError
  readonly schedules: Map<string, HealSchedule>
  readonly now: number
}

/** (1) 이탈 플레이어 스케줄 삭제 + 신규 초기화. 도래한 플레이어 id를 반환한다(2단계 판정). */
function dueCharacterIds(ctx: PulseContext): string[] {
  const liveIds = new Set(ctx.deps.liveRegistry.list().map((live) => live.character._id))
  for (const id of ctx.schedules.keys()) {
    if (!liveIds.has(id)) ctx.schedules.delete(id)
  }
  const due: string[] = []
  for (const id of liveIds) {
    const schedule = ctx.schedules.get(id)
    if (schedule === undefined) {
      ctx.schedules.set(id, { lastAt: ctx.now, interval: INITIAL_HEAL_INTERVAL_SEC })
    } else if (ctx.now > schedule.lastAt + schedule.interval) {
      due.push(id)
    }
  }
  return due
}

/**
 * (4) statusEffects가 바뀌었으면 라이브 문서에 statusEffects만 얹어 등록·재조립하고 전투상태를 레지스트리에서
 * 다시 읽는다. 바뀌지 않았으면 기존 전투상태를 그대로 쓴다. 다시 읽기에 실패하면 undefined(호출자가 로그 후 중단).
 */
function settleStatusChange(
  ctx: PulseContext,
  live: LiveCharacter,
  next: Character,
  state: PlayerCombatState,
): PlayerCombatState | undefined {
  if (next.statusEffects === live.character.statusEffects) return state
  const updated = { ...live, character: { ...live.character, statusEffects: next.statusEffects } }
  ctx.deps.liveRegistry.register(updated)
  refreshCombatState(ctx.deps, updated, ctx.now)
  return ctx.deps.combatRegistry.get(live.character._id)
}

/** 사망 경로 단계 격리 — 부활 알림·사망 장비 알림 실패가 뒤 전송을 막지 않는다. */
function isolate(ctx: PulseContext, id: string, step: string, work: () => void): void {
  try {
    work()
  } catch (err) {
    ctx.logError({ err, characterId: id, step }, `health-pulse 통지 실패(${step})`)
  }
}

/**
 * (5) 사망 seam → 부활 이동 알림 → death 스냅샷 → 사망한 방 world:room → 부활 문서 stats.
 * 마킹은 seam이 한다(헤더 "영속 마킹은 경로당 1회").
 */
function handleDeath(
  ctx: PulseContext,
  id: string,
  state: PlayerCombatState,
  room: RoomNode,
): void {
  const { deps } = ctx
  deps.firePlayerDeath(state, room, ctx.now)
  const revived = deps.liveRegistry.get(id)
  if (revived === undefined) {
    ctx.logError({ characterId: id }, 'health-pulse: 사망 처리 뒤 라이브 엔트리 없음')
    return
  }
  const revivalDeps = {
    ...deps.revival,
    resolveRoomById: deps.resolveRoomById,
    sendToCharacter: deps.sendToCharacter,
    logError: ctx.logError,
  }
  const noticeDeps = {
    sendToCharacter: deps.sendToCharacter,
    sendToRoom: deps.sendToRoom,
    resolveCharacterName: deps.revival.resolveCharacterName,
    resolveActorFlags: deps.revival.resolveActorFlags,
  }
  isolate(ctx, id, 'revival', () => sendRevivalNotice(revivalDeps, id, revived.character, room))
  isolate(ctx, id, 'death-inventory', () => sendDeathInventory(noticeDeps, id, revived))
  isolate(ctx, id, 'death-room-view', () => sendDeathRoomView(noticeDeps, room, id))
  isolate(ctx, id, 'stats', () =>
    deps.sendToCharacter(id, characterStatsEvent(revived.character, ctx.now)),
  )
}

/**
 * (6) 최신 라이브 문서에 hp·mp를 되써 등록·마킹하고, 바뀌었을 때만 stats를 보낸다.
 *
 * 등록·마킹은 pulse 전 라이브 문서(`stored`)와 비교해 hp·mp·statusEffects 중 하나라도 바뀌었을 때만 한다.
 * 풀피 분기 A처럼 아무것도 바뀌지 않은 pulse가 매 주기 전체 문서를 `$set`하면 쓰기가 늘고, out-of-band
 * DB write(`progression/regen.ts` 헤더)를 되돌릴 창이 상시로 열린다. stats는 입력(`before`, 전투상태 hp·mp)
 * 대비 변화로 판정한다.
 */
function writeBackSurvivor(
  ctx: PulseContext,
  id: string,
  state: PlayerCombatState,
  before: Character,
  stored: Character,
): void {
  const { deps } = ctx
  const live = deps.liveRegistry.get(id)
  if (live === undefined) {
    ctx.logError({ characterId: id }, 'health-pulse: 되쓰기 대상 라이브 엔트리 없음')
    return
  }
  const character = applyVitals(live.character, state)
  const changed =
    character.hpCurrent !== stored.hpCurrent ||
    character.mpCurrent !== stored.mpCurrent ||
    character.statusEffects !== stored.statusEffects
  if (changed) {
    deps.liveRegistry.register({ ...live, character })
    deps.markCharacterDirty(id, character)
  }
  if (character.hpCurrent !== before.hpCurrent || character.mpCurrent !== before.mpCurrent) {
    deps.sendToCharacter(id, characterStatsEvent(character, ctx.now))
  }
}

/** 도래한 플레이어 한 명의 pulse(2~6단계). */
function pulsePlayer(ctx: PulseContext, id: string): void {
  const { deps, now } = ctx
  const schedule = ctx.schedules.get(id)
  if (schedule !== undefined) ctx.schedules.set(id, { ...schedule, lastAt: now })

  const live = deps.liveRegistry.get(id)
  const registered = deps.combatRegistry.get(id)
  if (live === undefined || registered === undefined) {
    ctx.logError({ characterId: id }, 'health-pulse: 전투상태 없음 — 건너뛴다')
    return
  }
  const room = deps.resolveRoomById(live.character.currentRoom)
  if (room === undefined) {
    ctx.logError(
      { characterId: id, roomId: live.character.currentRoom },
      'health-pulse: 방을 찾을 수 없다 — 건너뛴다',
    )
    return
  }

  // (3) 입력 = 전투상태 hp·mp를 얹은 문서(D8). statusEffects는 라이브 문서와 같은 참조다(4단계 비교).
  const input = applyVitals(live.character, registered)
  const result = resolveHealthPulse(input, room, {
    rng: deps.rng,
    now,
    flags: composeCharacterFlags(input, now),
  })

  // (4) 상태 변경 반영 → 다시 읽은 전투상태에 hp·mp·쿨다운 in-place(carve-out) → 스케줄.
  const state = settleStatusChange(ctx, live, result.character, registered)
  if (state === undefined) {
    ctx.logError({ characterId: id }, 'health-pulse: 재조립 뒤 전투상태 없음')
    return
  }
  state.hpCurrent = result.character.hpCurrent
  state.mpCurrent = result.character.mpCurrent
  if (result.attackCooldownSec !== null) state.nextAttackAt = now + result.attackCooldownSec
  ctx.schedules.set(id, { lastAt: now, interval: result.intervalSec })

  if (result.died) handleDeath(ctx, id, state, room)
  else writeBackSurvivor(ctx, id, state, input, live.character)
}

/** health-pulse 처리기를 만든다. 반환 함수는 `HealthPulseBinding.bind`에 꽂으며 던지지 않는다. */
export function createHealthPulseHandler(deps: HealthPulseWiringDeps): HealthPulseHandler {
  const schedules = new Map<string, HealSchedule>()
  const logError = safeLogError(deps.logger)
  return () => {
    let ctx: PulseContext
    let due: string[]
    try {
      ctx = { deps, logError, schedules, now: deps.now() }
      due = dueCharacterIds(ctx)
    } catch (err) {
      logError({ err }, 'health-pulse: 시각 읽기·스케줄 순회 실패 — 이번 tick을 건너뛴다')
      return
    }
    for (const id of due) {
      try {
        pulsePlayer(ctx, id)
      } catch (err) {
        // (7) 플레이어 단위 격리 — 전투 tick 래퍼 관례.
        logError({ err, characterId: id }, 'health-pulse 처리 실패 — 이 플레이어만 건너뛴다')
      }
    }
  }
}
