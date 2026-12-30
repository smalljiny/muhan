import type { RoomNode, ServerEvent } from 'shared'
import { applyVitals } from '../combat/applyVitals.js'
import type { CombatRegistry } from '../combat/combatRegistry.js'
import type { CombatRoundReport } from '../combat/index.js'
import type { FamilyWar } from '../family/familyWar.js'
import type { KillQuestResult } from '../quest/killQuest.js'
import type { EntryLogger } from '../world/entryLogger.js'
import type { LiveCharacter, LiveCharacterRegistry } from '../world/liveCharacterRegistry.js'
import type { MarkCharacterDirty } from '../world/markCharacterDirty.js'
import { createRoomViewProjector, type RoomViewSources } from '../world/roomView.js'
import { characterStatsEvent } from './characterStatsEvent.js'
import { computeRoundAudience, projectCombatRound } from './combatRoundProjection.js'
import { sendDeathInventory, sendDeathRoomView } from './deathDropNotice.js'
import { settleWarDefeat } from './familyWarDeath.js'
import { killQuestEventsFor } from './killQuestEvents.js'
import { sendRevivalNotice } from './revivalNotice.js'
import { safeLogDebug, safeLogError, type SafeLogError } from './isolate.js'
import { broadcastToObservers } from './observerBroadcast.js'
import type { PresenceBroadcaster } from './presenceBroadcaster.js'
import type { SendToRoom } from './roomBroadcast.js'
import { weaponDropEvents } from './weaponDropNotice.js'
import { sendDeathNotice } from './worldNotice.js'

/**
 * 라운드 통지기 (스펙 §3.4) — combatTick의 `onRoundResolved` 보고서 하나를 받아 되쓰기와 전송을 한다.
 *
 * ## 전송은 통지기만 한다 (D10)
 * 사망 seam(`assembleDeathSeams`)은 상태만 바꾸고 아무것도 보내지 않는다. 시전 치사는 라운드 도중에
 * 사망 seam을 실행하므로 seam이 직접 보내면 순서가 뒤집힌다. 그래서 presence를 포함한 모든 전송을
 * 라운드가 끝난 뒤 여기서 다음 순서로 몰아서 한다:
 *   0. 표적이 받은 몬스터 근접 특수공격 상태 부여(`grantStatuses`, 전송 없음 — `ws/statusGrant.ts`).
 *      스펙 §3.4 순서. 두 단계 모두 최신 엔트리를 재조회하므로 서로 덮어쓰지 않는다. 앞에 두면 되쓰기의
 *      마킹이 상태를 포함한 최종 스냅샷이 된다.
 *   1. 생존한 상태 변경자 되쓰기(전송 없음)
 *   1'. 경험치 흡수가 발동했으면 싸운 방에서 표적을 뺀 점유자에게 `combat:drainObserved`(원본이 피해보다 먼저 알린다)
 *   2. 라운드 수신자 각자에게 수신자별 투영 `combat:round`. 반격에서 무기를 떨어뜨린 사람에게는 그 바로 뒤에
 *      `inventory:updated` → `combat:weaponDropped`를 보낸다. 세 전송은 각각 격리한다.
 *   3. 상태 변경자 ∪ 흡수로 경험치를 잃은 표적 ∪ 경험치 수령자에게 `character:stats` 1건씩(최신 라이브 문서에서 변환).
 *      처치 임무를 받은 사람에게는 그 바로 뒤에 임무 이벤트를 보낸다. 수집기 범위가 몬스터마다 열려 처치마다 한
 *      번이고, 꺼내면 비워지는 것은 추가 방어다. 스탯과 따로 격리해, 스탯 전송이 던져도 보낸다.
 *   4. 몬스터가 죽었으면 그 방 점유자 전원에게 그 방의 `world:room`(사망 seam이 이미 몬스터를 뺐다).
 *      수신자마다 그 관찰자 기준으로 숨은 점유자를 뺀 뷰다(#247).
 *      수신자는 `sendToRoom` 호출 시점의 점유자 스냅샷이다 — 라운드 비참여 점유자도 받는다(#186).
 *   5. 사망자마다: 대련장(RSUVIV)이 아니면 라이브 접속자 전원에게 사망 공지(처치자 = 보고서 몬스터, D14) →
 *      전쟁 중인 두목이면 대련장에서도 종전과 패전 공지(`ws/familyWarDeath.ts`) → 출발 방(`report.room`) ≠ 부활 방(라이브 문서 `currentRoom`)이면 출발 방 `exited` →
 *      부활 방 `entered` presence → 본인에게 부활 방 `world:room`. 같은 방이면 본인 `world:room`만.
 *      이어서 본인에게 최신 라이브 소지품으로 `inventory:snapshot{reason:'death'}` → 사망한 방(출발 방) 점유자 중
 *      사망자를 뺀 전원에게 그 방의 관찰자별 `world:room`(#226 — 장비 낙하 바닥 변화, `ws/deathDropNotice.ts`).
 *      출발 방 = 부활 방이어도 다른 점유자는 받는다(`docs/specs/combat.md` 라운드 통지기 5단계). 세 전송(이동 알림·스냅샷·방 뷰)은 각각 격리한다.
 *      사망자 라이브 엔트리가 없으면 이동 알림·스냅샷만 건너뛰고 방 뷰는 보낸다(방 노드만으로 투영한다).
 *      몬스터도 같은 라운드에 죽으면 4단계와 같은 방 뷰가 두 번 갈 수 있다 — 스냅샷 이벤트라 무해하다.
 * 집합 계산은 `combatRoundProjection`의 순수 함수가, presence 이벤트 생성·점유자 순회는 기존
 * presence 방송기가 맡는다(OQ1 — `exited`는 와이어에서 항상 `announce:false`).
 *
 * ## ★ 되쓰기 직전 라이브 엔트리를 다시 읽는다 (attack.ts 관례)
 * 같은 tick 호출 안에서 사망 seam이 기여자 경험치를 올린 **새 `LiveCharacter`**를 등록했을 수 있다
 * (`ws/handlers/attack.ts` "★ 공격 뒤 라이브 엔트리를 다시 읽는다"와 같은 이유). 그래서 매번 레지스트리
 * 에서 최신 문서를 읽어 `applyVitals`로 hp·mp만 얹는다. 사망자는 사망 seam이 이미 되썼으므로 건너뛴다.
 *
 * ## 영속화 빈도 (OQ3)
 * 라운드마다 `markCharacterDirty`를 부르지만 `"collection:id"` 키 last-write-wins라 flush 주기(120초)당
 * upsert 1회로 접힌다(attack.ts "영속화 빈도 판정" 절과 같다). 연속 전투도 같은 키라 조정하지 않는다.
 *
 * ## 예외 계약 — 절대 던지지 않는다
 * combatTick의 `onRoundResolved`는 throw 금지 계약이다. 수신자 단위(전송·되쓰기·이동 알림)로 실패를
 * 격리해 `logger.error`만 남기고 나머지를 계속하며(presence 방송기 관례), 그 밖의 예외도 최후 방어선
 * 에서 삼킨다. 로깅 자체의 실패도 새지 않게 한다.
 */

/** 통지기 logger seam — presence 방송기와 같은 `EntryLogger['error']`(라이브 월드 묶음 logger와 호환). */
type CombatRoundNotifierLogger = Pick<EntryLogger, 'error' | 'debug'>

export interface CombatRoundNotifierDeps extends RoomViewSources {
  /** 라이브 캐릭터 단일 출처 — 되쓰기·스탯 변환·이동 알림마다 다시 읽는다. `list`가 없으면 사망 공지 생략(OQ4). */
  readonly liveRegistry: Pick<LiveCharacterRegistry, 'get' | 'register'> &
    Partial<Pick<LiveCharacterRegistry, 'list'>>
  /** 라이브 전투상태 — 라운드 끝 hp·mp(상태 변경자 판정·되쓰기 값)의 출처. */
  readonly combatRegistry: Pick<CombatRegistry, 'get'>
  readonly markCharacterDirty: MarkCharacterDirty
  /** 한 캐릭터에게 이벤트 전송. presence 방송기에 준 것과 같은 함수여야 한다. */
  readonly sendToCharacter: (characterId: string, event: ServerEvent) => void
  /** 방 번호 → 라이브 방 노드(부활 방 해석). */
  readonly resolveRoomById: (roomId: number) => RoomNode | undefined
  /** 방 송신기 — presence 방송기에 준 것과 **같은 인스턴스**(4단계 방 뷰를 방 점유자 전원에게 보낸다). */
  readonly sendToRoom: SendToRoom
  /** 기존 presence 방송기(진입 코어·이동 seam과 같은 인스턴스). */
  readonly presence: PresenceBroadcaster
  /** 이번 tick 호출의 경험치 수령자(tick 범위 수집기의 `current`). */
  readonly awardedPlayerIds: () => ReadonlySet<string>
  /** 아직 알리지 않은 처치 임무 결과를 꺼내고 비운다(tick 범위 수집기의 `takeQuests`). */
  readonly takeKillQuests: () => readonly KillQuestResult[]
  /** 0단계 특수공격 상태 부여(`createStatusGrant`). 표적 단위로 격리해 호출한다. */
  readonly grantStatuses: (report: CombatRoundReport) => void
  /** 패거리 전쟁 상태 — 두목이 죽으면 전쟁을 끝낸다. 없으면 전쟁이 없다. */
  readonly familyWar?: Pick<FamilyWar, 'current' | 'change'>
  /**
   * 현재 절대 틱 — combatTick과 같은 묶음 시계. 라운드 1건당 1회 읽어 3단계 `character:stats`의 유효 최대치
   * (활성 잠력격발 +100) 판정 시점으로 쓴다.
   */
  readonly now: () => number
  readonly logger: CombatRoundNotifierLogger
}

/** 라운드 1건 처리 동안 단계 헬퍼가 공유하는 문맥. */
interface RoundContext {
  readonly deps: CombatRoundNotifierDeps
  readonly logError: SafeLogError
  /** 이번 라운드에서 "라이브 엔트리 없음"을 이미 남긴 id — 같은 원인을 단계마다 반복해 남기지 않는다. */
  readonly missingLogged: Set<string>
  /** 라운드 처리 시점 틱(`deps.now()` 1회) — 수신자마다 같은 시점으로 스탯을 변환한다. */
  readonly now: number
}

/** 수신자 단위 격리 — 한 사람의 실패가 나머지 수신자·단계를 끊지 않는다. */
function isolate(ctx: RoundContext, characterId: string, step: string, work: () => void): void {
  try {
    work()
  } catch (err) {
    ctx.logError({ err, characterId, step }, `라운드 통지 실패(${step}) — 이 수신자만 건너뛴다`)
  }
}

/** 최신 라이브 엔트리. 없으면 라운드당 1회만 흔적을 남기고 undefined. */
function readLive(ctx: RoundContext, characterId: string, step: string): LiveCharacter | undefined {
  const live = ctx.deps.liveRegistry.get(characterId)
  if (live === undefined && !ctx.missingLogged.has(characterId)) {
    ctx.missingLogged.add(characterId)
    ctx.logError({ characterId, step }, '라운드 통지 대상 라이브 엔트리 없음')
  }
  return live
}

/** (1) 최신 라이브 엔트리 재조회 → hp·mp만 얹어 재등록 + 영속 마킹(인벤토리 등 나머지는 그대로). */
function writeBack(ctx: RoundContext, characterId: string): void {
  const { deps } = ctx
  const live = readLive(ctx, characterId, 'write-back')
  if (live === undefined) return
  const state = deps.combatRegistry.get(characterId)
  if (state === undefined) {
    ctx.logError({ characterId, step: 'write-back' }, '되쓰기 대상 전투상태 없음')
    return
  }
  const character = applyVitals(live.character, state)
  deps.liveRegistry.register({ ...live, character })
  deps.markCharacterDirty(characterId, character)
}

/**
 * (1') 방의 다른 사람에게 흡수 사실만 알린다. 표적이 행위자 자리에 들어가 본인 제외·이름 해석·투명 필터·예외
 * 격리를 관찰자 전송이 그대로 맡는다.
 */
function sendDrainObserved(ctx: RoundContext, report: CombatRoundReport): void {
  const { instanceId, name: creatureName } = report.creature
  broadcastToObservers(ctx.deps, report.room, report.targetId, {
    observed: (targetName) =>
      creatureName === ''
        ? undefined
        : {
            type: 'combat:drainObserved',
            creature: { instanceId, name: creatureName },
            target: { characterId: report.targetId, name: targetName },
          },
    killed: false,
    logFields: { creatureInstanceId: instanceId, characterId: report.targetId },
  })
}

/** (2) 이번 라운드 반격에서 무기를 떨어뜨린 사람이면 본인에게 알린다. */
function sendWeaponDrop(ctx: RoundContext, report: CombatRoundReport, characterId: string): void {
  const counter = report.counters.find((entry) => entry.characterId === characterId)
  if (counter === undefined) return
  for (const event of weaponDropEvents(counter.outcome, { refresh: true })) {
    isolate(ctx, characterId, 'weapon-drop', () => ctx.deps.sendToCharacter(characterId, event))
  }
}

/** (3) 되쓰기 뒤 최신 문서에서 변환한다 — 사망자는 부활 후 값이 나간다. */
function sendStats(ctx: RoundContext, characterId: string): void {
  const live = readLive(ctx, characterId, 'stats')
  if (live !== undefined) {
    ctx.deps.sendToCharacter(characterId, characterStatsEvent(live.character, ctx.now))
  }
}

/**
 * (4) 몬스터가 죽었으면 그 방 뷰를 방 점유자 전원에게 보낸다(exclude 없음). 뷰는 수신자별 빌더로 투영한다
 * (#247). 수신자별 뷰 생성·전송 실패는 방 송신기가 그 수신자만 건너뛰며 남기고 던지지 않는다 — 5단계 사망자
 * 이동 알림이 반드시 실행된다.
 */
function sendRoomViews(ctx: RoundContext, room: RoomNode): void {
  // 관찰자 `observerId` 기준 방 뷰 — 숨은(PHIDDN)·관찰자가 감지하지 못하는 투명(PINVIS) 점유자는 관찰자 본인이 아니면 빠진다. 투영기는 전송 1회에
  // 하나라 점유자 은신 판정·이름을 관찰자끼리 재사용한다.
  const project = createRoomViewProjector(room, ctx.deps)
  ctx.deps.sendToRoom(room, (observerId): ServerEvent => ({
    type: 'world:room',
    ...project(observerId),
  }))
}

/**
 * (5) 사망자 이동 알림. 출발 방은 보고서의 방, 도착 방은 다시 읽은 라이브 문서의 `currentRoom`이다.
 * 전송은 `sendRevivalNotice`에 위임한다.
 */
function revivalStep(ctx: RoundContext, characterId: string, from: RoomNode): void {
  const { deps } = ctx
  const live = readLive(ctx, characterId, 'revival')
  if (live === undefined) return
  sendRevivalNotice(
    {
      resolveRoomById: deps.resolveRoomById,
      resolveCharacterName: deps.resolveCharacterName,
      resolveActorFlags: deps.resolveActorFlags,
      resolveSightTraits: deps.resolveSightTraits,
      resolveKnownRoom: deps.resolveKnownRoom,
      currentHour: deps.currentHour,
      presence: deps.presence,
      sendToCharacter: deps.sendToCharacter,
      logError: ctx.logError,
    },
    characterId,
    live.character,
    from,
  )
}

/** (5 앞) 사망 공지 — 사망자 이름은 다시 읽은 라이브 문서에서, 처치자는 보고서 몬스터다. */
function deathNoticeStep(ctx: RoundContext, characterId: string, report: CombatRoundReport): void {
  const live = readLive(ctx, characterId, 'death-notice')
  if (live === undefined) return
  sendDeathNotice(
    { ...ctx.deps, logError: ctx.logError },
    {
      deadName: live.character.name,
      room: report.room,
      killer: { kind: 'creature', name: report.creature.name },
    },
  )
}

/** (5 앞) 전쟁 중인 두목이 죽었으면 전쟁을 끝내고 알린다. */
function warDefeatStep(ctx: RoundContext, characterId: string): void {
  const live = readLive(ctx, characterId, 'war-defeat')
  if (live !== undefined) settleWarDefeat({ ...ctx.deps, logError: ctx.logError }, live.character)
}

/** (5') 사망자 본인 death 스냅샷 — 다시 읽은 최신 라이브 소지품. 엔트리가 없으면 dedupe 로그만 남긴다. */
function deathInventoryStep(ctx: RoundContext, characterId: string): void {
  const live = readLive(ctx, characterId, 'death-inventory')
  if (live === undefined) return
  sendDeathInventory(ctx.deps, characterId, live)
}

/**
 * 라운드 1건의 진단 필드 — `creatureHp`·`targetHp`는 라운드가 끝난 시점 값이다. 표적이 죽은 라운드의
 * `targetHp`는 부활한 뒤의 체력이므로 `playerDeaths`와 함께 읽는다.
 */
function roundLogFields(ctx: RoundContext, report: CombatRoundReport): Record<string, unknown> {
  const { creature, incoming } = report
  return {
    roomId: report.room.roomId,
    creatureInstanceId: creature.instanceId,
    creatureName: creature.name,
    creatureHp: creature.hpcur,
    targetId: report.targetId,
    incoming:
      incoming.kind === 'melee'
        ? { kind: 'melee', hit: incoming.outcome.hit, damage: incoming.outcome.damage }
        : incoming,
    targetHpBefore: report.statsBefore.get(report.targetId)?.hpCurrent,
    targetHp: ctx.deps.combatRegistry.get(report.targetId)?.hpCurrent,
    counters: report.counters.map(({ characterId, outcome }) => ({
      characterId,
      hit: outcome.hit,
      damage: outcome.damage,
    })),
    monsterDied: report.monsterDied,
    playerDeaths: report.playerDeaths,
  }
}

/** §3.4 0~5단계를 순서대로 실행한다. 단계 안에서는 수신자 단위로 격리한다. */
function notifyRound(ctx: RoundContext, report: CombatRoundReport): void {
  const { deps } = ctx
  isolate(ctx, report.targetId, 'status', () => deps.grantStatuses(report))
  const audience = computeRoundAudience(
    report,
    (id) => deps.combatRegistry.get(id),
    deps.awardedPlayerIds(),
  )
  for (const id of audience.survivorsToWriteBack) {
    isolate(ctx, id, 'write-back', () => writeBack(ctx, id))
  }
  if (report.expDrained !== null) sendDrainObserved(ctx, report)
  for (const id of audience.roundRecipients) {
    isolate(ctx, id, 'round', () => deps.sendToCharacter(id, projectCombatRound(report, id)))
    isolate(ctx, id, 'weapon-drop', () => sendWeaponDrop(ctx, report, id))
  }
  // 임무 결과를 받은 사람은 경험치 수령자이기도 해서 늘 스탯 수신자에 든다.
  const quests = deps.takeKillQuests()
  for (const id of audience.statsRecipients) {
    isolate(ctx, id, 'stats', () => sendStats(ctx, id))
    for (const event of killQuestEventsFor(quests, id)) {
      isolate(ctx, id, 'quest', () => deps.sendToCharacter(id, event))
    }
  }
  if (report.monsterDied) sendRoomViews(ctx, report.room)
  for (const id of report.playerDeaths) {
    isolate(ctx, id, 'death-notice', () => deathNoticeStep(ctx, id, report))
    isolate(ctx, id, 'war-defeat', () => warDefeatStep(ctx, id))
    isolate(ctx, id, 'revival', () => revivalStep(ctx, id, report.room))
    isolate(ctx, id, 'death-inventory', () => deathInventoryStep(ctx, id))
    isolate(ctx, id, 'death-room-view', () => sendDeathRoomView(deps, report.room, id))
  }
}

/** 라운드 통지기를 만든다. 반환 함수는 combatTick `onRoundResolved`에 꽂으며 절대 던지지 않는다. */
export function createCombatRoundNotifier(
  deps: CombatRoundNotifierDeps,
): (report: CombatRoundReport) => void {
  const logError = safeLogError(deps.logger)
  const logDebug = safeLogDebug(deps.logger)
  return (report) => {
    try {
      const ctx = { deps, logError, missingLogged: new Set<string>(), now: deps.now() }
      logDebug(() => roundLogFields(ctx, report), '전투 라운드')
      notifyRound(ctx, report)
    } catch (err) {
      // 최후 방어선 — 집합 계산·수집분 조회 등 수신자 단위 격리 밖에서 난 예외.
      logError(
        { err, creatureInstanceId: report.creature.instanceId, roomId: report.room.roomId },
        '라운드 통지 실패',
      )
    }
  }
}
