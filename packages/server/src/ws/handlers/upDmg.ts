import {
  StatIndex,
  UP_DMG_EFFECT_SEC,
  UP_DMG_FAIL_COOLDOWN_SEC,
  UP_DMG_SUCCESS_COOLDOWN_SEC,
  bonusOf,
  isUpDmgActive,
  resolveEffectiveHpMax,
  resolveEffectiveMpMax,
  type Character,
  type ClientCommand,
  type RoomNode,
  type ServerEvent,
} from 'shared'
import type { CommandHandler } from '../router.js'
import type { ActorContext } from '../actorContext.js'
import type { LiveCharacter, LiveCharacterRegistry } from '../../world/liveCharacterRegistry.js'
import type { MarkCharacterDirty } from '../../world/markCharacterDirty.js'
import type { EntryLogger } from '../../world/liveCharacterEntry.js'
import type { ResolveCharacterName } from '../../world/roomTargetResolvers.js'
import {
  UP_DMG_CLASS_REJECT,
  UP_DMG_IN_USE_REJECT,
  canUseUpDmg,
  upDmgSucceeds,
  upDmgWaitMessage,
  type UpDmgRng,
} from '../../combat/upDmg.js'
import { characterStatsEvent } from '../characterStatsEvent.js'
import { isolateCall, safeLogError } from '../isolate.js'
import { refreshCombatState, type RefreshCombatStateDeps } from '../refreshCombatState.js'
import type { SendToRoom } from '../roomBroadcast.js'
import { makeErrorEvent } from '../serverEvent.js'
import type { UpDmgExpire } from '../upDmgExpiry.js'

/**
 * combat:upDmg 핸들러 의존성 seam(전역 금지 — 인자 주입). 조립은 `ws/upDmgWiring.ts`가 맡고, 레지스트리·
 * 마킹·송신기·이름 리졸버·시계는 다른 명령 deps와 **같은 인스턴스**다(#3).
 *
 * - `liveRegistry`: 라이브 캐릭터 단일 출처. 결과 문서는 새 객체로 `register`한다(불변 갱신).
 * - `combatRegistry`: 성공 시 `refreshCombatState`로 PUPDMG를 반영해 재조립한다.
 * - `resolveRoom`: by-character 방 리졸버 — 관찰자 통지 대상 방.
 * - `now`: 현재 절대 틱(묶음 단일 `bundle.now`). 핸들러가 명령당 1회만 읽는다.
 * - `upDmgRng`: `mrand(1,100)` 굴림 seam. 판정 단계에서만 1회 부른다(거부 경로 0회).
 * - `upDmgExpiry`: 만료 슬롯과 **같은 참조**의 만료 정리 루틴(`LiveWorldWiring.upDmgExpiry`, D21).
 * - `resolveCharacterName`·`sendToRoom`: 관찰자 `combat:upDmgObserved` 전송.
 * - `logger`: 관찰자 전송 격리 로그.
 */
export interface UpDmgHandlerDeps extends RefreshCombatStateDeps {
  readonly liveRegistry: Pick<LiveCharacterRegistry, 'get' | 'register'>
  readonly resolveRoom: (characterId: string) => RoomNode | undefined
  readonly now: () => number
  readonly markCharacterDirty: MarkCharacterDirty
  readonly upDmgRng: UpDmgRng
  readonly upDmgExpiry: UpDmgExpire
  readonly resolveCharacterName: ResolveCharacterName
  readonly sendToRoom: SendToRoom
  readonly logger: Pick<EntryLogger, 'error'>
}

const LIVE_MISSING = '캐릭터 라이브 상태를 찾을 수 없습니다'
const ROOM_MISSING = '현재 방을 찾을 수 없습니다'
const EXPIRY_FAILED = '잠력격발 만료 정리에 실패했습니다'

/** 관찰자 통지 — 본인을 뺀 방 점유자에게 `combat:upDmgObserved`. 이름 미해석이면 생략, 던지지 않는다. */
function notifyObservers(
  deps: UpDmgHandlerDeps,
  room: RoomNode,
  actorId: string,
  succeeded: boolean,
): void {
  const fields = { actorId, roomId: room.roomId, step: 'upDmgObserved' }
  isolateCall(safeLogError(deps.logger), fields, '잠력격발 관찰자 통지 전송 실패', () => {
    const name = deps.resolveCharacterName(actorId)
    if (name === undefined || name === '') return
    deps.sendToRoom(
      room,
      { type: 'combat:upDmgObserved', actor: { characterId: actorId, name }, succeeded },
      new Set([actorId]),
    )
  })
}

/** 클래스 → 사용 중 → 대기 검사(D8). 거부면 문구, 통과면 undefined. */
function rejectReason(character: Character, now: number): string | undefined {
  if (!canUseUpDmg(character.class)) return UP_DMG_CLASS_REJECT
  if (isUpDmgActive(character, now)) return UP_DMG_IN_USE_REJECT
  const upDmg = character.upDmg
  if (upDmg != null && now < upDmg.readyAt) return upDmgWaitMessage(upDmg.readyAt - now)
  return undefined
}

/**
 * 성공 확정(D5) — 재조립을 확정 앞에 둔다. 재조립이 던지면 register·마킹을 하지 않고 그대로 전파한다
 * (라우터가 `internal`로 격리한다). 재조립 전에는 기존 등록 상태를 변이하지 않고, 재조립이 돌려준 **새**
 * 전투상태의 hp·mp만 새 문서 값으로 맞춘다(세션 중 hp·mp의 진실은 전투상태라 `toCarry`가 덮어쓰지 않게).
 */
function commitSuccess(deps: UpDmgHandlerDeps, live: LiveCharacter, now: number): Character {
  const activated: Character = {
    ...live.character,
    upDmg: { until: now + UP_DMG_EFFECT_SEC, readyAt: now + UP_DMG_SUCCESS_COOLDOWN_SEC },
  }
  const healed: Character = {
    ...activated,
    hpCurrent: resolveEffectiveHpMax(activated, now),
    mpCurrent: resolveEffectiveMpMax(activated, now),
  }
  const nextLive: LiveCharacter = { ...live, character: healed }
  const state = refreshCombatState(deps, nextLive, now)
  if (state !== undefined) {
    state.hpCurrent = healed.hpCurrent
    state.mpCurrent = healed.mpCurrent
  }
  deps.liveRegistry.register(nextLive)
  deps.markCharacterDirty(healed._id, healed)
  return healed
}

/** 실패 확정(D8) — 대기만 240초 남긴다. 스탯·PUPDMG가 바뀌지 않아 재조립하지 않는다. */
function commitFailure(deps: UpDmgHandlerDeps, live: LiveCharacter, now: number): void {
  const updated: Character = {
    ...live.character,
    upDmg: { until: null, readyAt: now + UP_DMG_FAIL_COOLDOWN_SEC },
  }
  deps.liveRegistry.register({ ...live, character: updated })
  deps.markCharacterDirty(updated._id, updated)
}

/**
 * `combat:upDmg` 명령을 오라클 up_dmg()(잠력격발, `command9.c:196-258`)로 연결하는 핸들러 팩토리.
 *
 * ## 처리 순서(스펙 §3.4)
 *   1. 시각 1회 → 라이브·방 해석(없으면 `error{internal}`) → **만료 우선**(D21): 같은 `now`로 공유 만료 정리
 *      루틴을 부른다. 루틴이 대상 판정(정리 전 만료값)을 소유하므로 대상이 아니면 `'none'`으로 끝난다.
 *      `'failed'`면 판정 없이 `error{internal}`(문서·대기 불변, 다음 슬롯이 재시도). 정리가 확정됐으면 그
 *      정리는 이후 판정과 무관하게 남고, 판정은 루틴이 등록한 문서를 다시 읽어 한다.
 *   2. 클래스(`command9.c:211-214`) — `class < INVINCIBLE`이면 거부.
 *   3. 사용 중(`:216-219`) — `isUpDmgActive`면 거부.
 *   4. 대기(`:221-228`) — `now < readyAt`이면 `%d분 %02d초 기다리세요.`(D9).
 *   5. 2~4 거부는 정리 이후 문서를 바꾸지 않고 굴리지 않는다(D8 — 대기 미소모). 응답은 `error` 1개.
 *   6. 굴림(`:230-232`) — `min(85, trunc((level+3)/4)*20 + bonus[dex])`, dex는 기본 스탯
 *      `bonusOf(stats[dexterity])`(D10).
 *   7. 성공(`:233-243`) — `upDmg = {now+120, now+1200}`, hp·mp를 유효 최대치까지. 재조립 → register → 마킹 →
 *      송신(D5). 반환 `[combat:upDmgResult{true}, character:stats]`.
 *   8. 실패(`:244-249`, `t - 960` = 240초 대기) — `upDmg = {null, now+240}` → register → 마킹. 반환 `[combat:upDmgResult{false}]`.
 *   9. 7·8 모두 같은 방 관찰자에게 `combat:upDmgObserved`(격리 — 실패해도 본인 응답은 나간다).
 *  10. 은신은 풀지 않는다(D12 — 원본에 `F_CLR(PHIDDN)`이 없다). 마나·전투·침묵 검사도 없다.
 */
export function createUpDmgHandler(deps: UpDmgHandlerDeps): CommandHandler {
  return (
    command: ClientCommand,
    actor: ActorContext,
  ): ServerEvent | readonly ServerEvent[] | undefined => {
    // defensive narrow — 라우터는 combat:upDmg에만 이 핸들러를 연결한다.
    if (command.type !== 'combat:upDmg') return undefined

    // (1) 시각 1회 → 라이브 → 방 → 만료 우선.
    const now = deps.now()
    const characterId = actor.characterId
    if (deps.liveRegistry.get(characterId) === undefined)
      return makeErrorEvent('internal', LIVE_MISSING, command.id)
    const room = deps.resolveRoom(characterId)
    if (room === undefined) return makeErrorEvent('internal', ROOM_MISSING, command.id)
    if (deps.upDmgExpiry(characterId, now) === 'failed')
      return makeErrorEvent('internal', EXPIRY_FAILED, command.id)
    const live = deps.liveRegistry.get(characterId)
    if (live === undefined) return makeErrorEvent('internal', LIVE_MISSING, command.id)

    // (2)~(5) 거부 — 문서 불변, 굴림 0회.
    const { character } = live
    const reason = rejectReason(character, now)
    if (reason !== undefined) return makeErrorEvent('rule_rejected', reason, command.id)

    // (6) 굴림.
    const succeeded = upDmgSucceeds(
      { level: character.level, dexBonus: bonusOf(character.stats[StatIndex.dexterity]) },
      deps.upDmgRng(),
    )

    // (7)·(8) 확정 → (9) 관찰자 통지.
    if (succeeded) {
      const healed = commitSuccess(deps, live, now)
      notifyObservers(deps, room, characterId, true)
      return [{ type: 'combat:upDmgResult', succeeded: true }, characterStatsEvent(healed, now)]
    }
    commitFailure(deps, live, now)
    notifyObservers(deps, room, characterId, false)
    return [{ type: 'combat:upDmgResult', succeeded: false }]
  }
}
