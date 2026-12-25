import {
  SELF_BUFF_RULES,
  selfBuffDuration,
  selfBuffEffectOff,
  type Character,
  type ClientCommand,
  type RoomNode,
  type SelfBuffSkill,
  type ServerEvent,
} from 'shared'
import type { CommandHandler } from '../commandHandler.js'
import type { ActorContext } from '../actorContext.js'
import type { LiveCharacter } from '../../world/liveCharacterRegistry.js'
import { applyVitals } from '../../combat/applyVitals.js'
import { judgeSelfBuff } from '../../combat/selfBuff.js'
import { findWieldedPair } from '../../items/equipStats.js'
import { pairObjects } from '../../items/objectPairing.js'
import { characterStatsEvent } from '../characterStatsEvent.js'
import { isolateCall, safeLogError, type SafeLogError } from '../isolate.js'
import { commitLiveCharacter } from '../commitLiveCharacter.js'
import { commitRefreshedCharacter } from '../commitRefreshedCharacter.js'
import { actorObservedFor } from '../observerBroadcast.js'
import { makeErrorEvent } from '../serverEvent.js'
import type { SelfBuffHandlerDeps } from '../selfBuffDeps.js'

const LIVE_MISSING = '캐릭터 라이브 상태를 찾을 수 없습니다'
const ROOM_MISSING = '현재 방을 찾을 수 없습니다'
const EXPIRY_FAILED = '자기 강화 기술 만료 정리에 실패했습니다'

/**
 * 관찰자 통지 — 본인을 뺀 방 점유자에게 `skill:selfBuffObserved`. 이름 미해석이면 생략, 던지지 않는다.
 * 투명 행위자는 감지 못하는 관찰자에게 보내지 않는다(`actorObservedFor`, 잠력격발 #259 선례).
 */
function notifyObservers(
  deps: SelfBuffHandlerDeps,
  logError: SafeLogError,
  room: RoomNode,
  actorId: string,
  skill: SelfBuffSkill,
  succeeded: boolean,
): void {
  const fields = { actorId, roomId: room.roomId, step: 'selfBuffObserved' }
  isolateCall(logError, fields, '자기 강화 기술 관찰자 통지 전송 실패', () => {
    const name = deps.resolveCharacterName(actorId)
    if (name === undefined || name === '') return
    const observed: ServerEvent = {
      type: 'skill:selfBuffObserved',
      skill,
      actor: { characterId: actorId, name },
      succeeded,
    }
    deps.sendToRoom(
      room,
      actorObservedFor(deps.resolveActorFlags, observed, actorId),
      new Set([actorId]),
    )
  })
}

/**
 * 성공 확정(§3.3-9) — 기준 문서는 등록 전투상태가 있으면 `applyVitals(live.character, 등록 상태)`, 없으면
 * `live.character`다(연마 선례 — 재조립이 문서 hp·mp를 전투상태에 덮으므로 낡은 문서 값이 들어가지 않게 한다).
 * 효과·쿨다운을 얹어 `commitRefreshedCharacter`(재조립 → hp·mp 동기 → register → 마킹)로 확정한다. 재조립이
 * 던지면 register·마킹 없이 전파한다(라우터가 `internal`로 격리).
 */
function commitSuccess(
  deps: SelfBuffHandlerDeps,
  live: LiveCharacter,
  skill: SelfBuffSkill,
  now: number,
): Character {
  const registered = deps.combatRegistry.get(live.character._id)
  const base = registered === undefined ? live.character : applyVitals(live.character, registered)
  const activated: Character = {
    ...base,
    selfBuffs: {
      ...base.selfBuffs,
      [skill]: {
        until: now + selfBuffDuration(skill, base.level),
        readyAt: now + SELF_BUFF_RULES[skill].cooldownSec,
      },
    },
  }
  commitRefreshedCharacter(deps, live, activated, now)
  return activated
}

/**
 * 실패 확정(§3.3-10, OQ5) — 실패 대기만 남긴다(`until: null`). 효과·비트가 바뀌지 않아 재조립하지 않는다.
 * 기준 문서는 `live.character`이고 등록 전투상태의 hp·mp를 얹지 않는다 — 잠력격발 실패(`upDmg.ts`
 * `commitFailure`)·은신과 같은 **의도된 동작**이다(현재치 되쓰기는 라운드 통지·health-pulse·세션 종료·만료
 * 정리의 몫).
 */
function commitFailure(
  deps: SelfBuffHandlerDeps,
  live: LiveCharacter,
  skill: SelfBuffSkill,
  now: number,
): void {
  const updated: Character = {
    ...live.character,
    selfBuffs: {
      ...live.character.selfBuffs,
      [skill]: selfBuffEffectOff({ readyAt: now + SELF_BUFF_RULES[skill].failWaitSec }),
    },
  }
  commitLiveCharacter(deps, live, updated)
}

/**
 * `skill:selfBuff` 명령을 오라클 자기 강화 기술 다섯 개(`command9.c:89-429`)로 연결하는 핸들러 팩토리.
 *
 * ## 처리 순서(스펙 §3.3)
 *   1. 시각 1회 → 라이브·방 해석(없으면 `error{internal}`).
 *   2. **만료 우선** — 공유 만료 정리 루틴을 같은 `now`로 부른다. `'failed'`면 판정 없이 `error{internal}`.
 *      판정은 루틴이 등록한 문서를 다시 읽어 한다.
 *   3~6. `judgeSelfBuff` — 클래스 → 사용 중 → (살기충전) 무기 → 대기. 무기는 WIELD 슬롯 착용
 *      (`findWieldedPair(pairObjects(inventory))`, 전투 조립과 같은 함수).
 *   7. 거부는 문서를 바꾸지 않고 굴리지 않는다. 응답은 `error{rule_rejected, 원문}` 1개.
 *   8. 굴림 — `rng() <= chance`면 성공(성공률은 유효 능력치, D7).
 *   9. 성공 — 효과·쿨다운 확정 + 재조립. 반환 `[skill:selfBuffResult{true}, character:stats]`.
 *  10. 실패 — 실패 대기(10 또는 110초)만 확정, 재조립 없음. 반환 `[skill:selfBuffResult{false}]`.
 *  11. 9·10 모두 관찰 통지(격리 — 실패해도 본인 응답은 나간다).
 *
 * 마나·실명·전투·침묵 검사와 은신 해제는 없다(원본과 같다). 전투 중에도 쓸 수 있다.
 */
export function createSelfBuffHandler(deps: SelfBuffHandlerDeps): CommandHandler {
  // 관찰자 통지 격리 로거 — 팩토리에서 1회 만든다.
  const logError = safeLogError(deps.logger)
  return (
    command: ClientCommand,
    actor: ActorContext,
  ): ServerEvent | readonly ServerEvent[] | undefined => {
    // defensive narrow — 라우터는 skill:selfBuff에만 이 핸들러를 연결한다.
    if (command.type !== 'skill:selfBuff') return undefined

    // (1)·(2) 시각 1회 → 라이브 → 방 → 만료 우선.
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

    // (3)~(7) 판정 — 거부면 문서 불변, 굴림 0회.
    const { skill } = command
    const judgement = judgeSelfBuff({
      skill,
      character: live.character,
      hasWeapon: findWieldedPair(pairObjects(live.inventory)) !== undefined,
      now,
    })
    if (judgement.kind === 'rejected')
      return makeErrorEvent('rule_rejected', judgement.message, command.id)

    // (8) 굴림 → (9)·(10) 확정 → (11) 관찰자 통지.
    if (deps.selfBuffRng() <= judgement.chance) {
      const activated = commitSuccess(deps, live, skill, now)
      notifyObservers(deps, logError, room, characterId, skill, true)
      return [
        { type: 'skill:selfBuffResult', skill, succeeded: true },
        characterStatsEvent(activated, now),
      ]
    }
    commitFailure(deps, live, skill, now)
    notifyObservers(deps, logError, room, characterId, skill, false)
    return [{ type: 'skill:selfBuffResult', skill, succeeded: false }]
  }
}
