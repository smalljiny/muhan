import type { Character, ServerEvent } from 'shared'
import { applyVitals } from '../combat/applyVitals.js'
import type { EntryLogger } from '../world/liveCharacterEntry.js'
import type { LiveCharacterRegistry } from '../world/liveCharacterRegistry.js'
import type { MarkCharacterDirty } from '../world/markCharacterDirty.js'
import { characterStatsEvent } from './characterStatsEvent.js'
import { isolateCall, safeLogError } from './isolate.js'
import { refreshCombatState, type RefreshCombatStateDeps } from './refreshCombatState.js'
import { clearTimedExpiries, pendingTimedExpiries, timedExpiryEvent } from './timedSkillExpiry.js'

/**
 * 잠력격발 만료 정리 루틴(스펙 §3.5 "처리 단계", D6·D7·D20·D21) — 플레이어 한 명의 **정리 전 만료값**
 * (`upDmg.until != null && now > until`)을 정리하고 본인에게 알린다. 1Hz 만료 슬롯과 잠력격발 명령
 * 핸들러(판정 전 "만료 우선")가 공유하는 **유일한 정리 경로**다.
 *
 * 잠력격발과 자기 강화 기술 다섯을 함께 정리한다(class-self-buff-skills D9) — 같은 틱에 만료된 효과들을 최종
 * 문서 하나·재조립 1회로 정리하고, 원본 `update_ply`(player.c:360-418) 순서(활보법 → 기공집결 → 잠력격발 →
 * 살기충전 → 참선 → 신원법)로 효과마다 만료 이벤트를 보낸 뒤 `character:stats` 1개를 보낸다. 대상 수집·정리·
 * 이벤트 매핑은 `timedSkillExpiry.ts`의 순수 함수가 맡는다.
 *
 * 오라클 `update_ply`(player.c:380-390)의 만료 분기 — `t > LT(LT_UPDMG)`이면 "당신의 기가 빠져나갑니다."를
 * 출력하고 PUPDMG·pdice·hpmax·mpmax를 되돌린다. hpcur·mpcur는 건드리지 않는다(D6). 포트는 PUPDMG·주사위·
 * 최대치를 `upDmg`에서 투영하므로 `until`을 null로 쓰는 것이 곧 해제이고, 그 값이 "처리함" 표시를 겸한다(D7).
 *
 * ## 단계 — 최종 문서 하나를 모든 단계에 쓴다(D20)
 *   (a) 최종 문서 생성. 기준 문서는 전투상태가 등록돼 있으면 `applyVitals(live.character, 등록 상태)`(세션 중
 *       hp·mp의 진실은 전투상태), 없으면 `live.character`. 여기에 만료된 효과(`upDmg`·`selfBuffs[skill]`)마다
 *       `{ until: null, readyAt: 유지 }`를 얹는다. hp·mp는 기준 문서 값 그대로이고 유효 최대치로 클램프하지
 *       않는다(D6).
 *   (b) 전투상태가 있으면 최종 문서를 담은 라이브 값으로 `refreshCombatState` — 만료 비트가 꺼진 flags로 재조립·등록.
 *   (c) 최종 문서로 라이브 `register` — **만료 확정** 시점. 이후 라이브 `until`이 null이라 다시 처리하지 않는다.
 *   (d) 같은 문서로 `markCharacterDirty`.
 *   (e) 본인에게 효과마다 `combat:upDmgExpired` 또는 `skill:selfBuffExpired{skill}`(원본 순서).
 *   (f) 본인에게 `characterStatsEvent(최종 문서, now)` — 줄어든 최대치.
 *
 * ## 실패 경계
 * - (b)가 던지면 (c) 이후를 하지 않고 로그를 남긴 뒤 `'failed'`. 라이브 `until`이 정리 전 값으로 남아 다음
 *   호출이 처음부터 다시 처리한다. 전투상태 등록은 조립이 끝난 뒤에만 일어나므로 실패 시 둘 다 불변이다.
 *   같은 캐릭터가 연속으로 실패하면 1Hz 슬롯이 매 틱 같은 error를 남기게 되므로, 캐릭터별 연속 실패 수를
 *   세어 첫 실패와 이후 60회마다 1번만 로그한다(`step: 'rebuild'`, `consecutiveFailures`). 재시도 자체는
 *   억제하지 않는다. 카운트는 `'failed'`가 아닌 결과(확정·대상 아님·라이브 미등록)에서 지운다.
 * - (c)는 Map 교체라 실패를 가정하지 않는다.
 * - (d)는 던지지 않는다는 기존 계약에 기대되, 던지면 로그를 남기고 (e)·(f)를 이어 간다(만료는 이미 확정).
 * - (e)·(f)는 health-pulse의 `isolate`처럼 각각 격리한다. 재전송하지 않는다.
 * - 플레이어 단위 격리는 슬롯 처리기(호출자)의 몫이다.
 */

/** 정리 결과 — `none`: 대상 아님, `expired`: 확정(c)까지 끝남, `failed`: (b) 실패로 아무것도 확정하지 않음. */
export type UpDmgExpiryOutcome = 'none' | 'expired' | 'failed'

/** 플레이어 한 명의 정리 전 만료값을 `now` 기준으로 정리한다. 던지지 않는다. */
export type UpDmgExpire = (characterId: string, now: number) => UpDmgExpiryOutcome

export interface UpDmgExpiryDeps extends RefreshCombatStateDeps {
  readonly liveRegistry: Pick<LiveCharacterRegistry, 'get' | 'register'>
  readonly markCharacterDirty: MarkCharacterDirty
  readonly sendToCharacter: (characterId: string, event: ServerEvent) => void
  readonly logger: EntryLogger
}

/** 재조립 연속 실패 로그 간격 — 첫 실패와 이후 이 횟수마다 1번만 error 로그를 남긴다(1Hz 기준 약 1분). */
const REBUILD_FAILURE_LOG_EVERY = 60

/**
 * 만료 정리 루틴을 만든다. 슬롯과 명령 핸들러가 같은 인스턴스를 공유한다(D21).
 *
 * 유일한 내부 상태는 재조립 연속 실패 수(`rebuildFailures`, 로그 억제용)다. 실패 중인 캐릭터만 담으므로
 * 크기가 작고, 결과가 `'failed'`가 아니면 지운다. 퇴장한 캐릭터는 본인 호출이 다시 오지 않으므로 매 호출
 * 첫머리에 라이브 미등록 키를 쓸어 낸다 — 엔트리가 남아 메모리가 새거나 재진입 뒤 카운트가 이어지지 않게 한다.
 */
export function createUpDmgExpiry(deps: UpDmgExpiryDeps): UpDmgExpire {
  const logError = safeLogError(deps.logger)
  const rebuildFailures = new Map<string, number>()

  /** 라이브에서 빠진 캐릭터의 카운트를 지운다. 실패 중인 캐릭터만 순회하므로 비용이 작다. */
  const sweepDeparted = (): void => {
    for (const id of rebuildFailures.keys()) {
      if (deps.liveRegistry.get(id) === undefined) rebuildFailures.delete(id)
    }
  }

  /** 재조립 실패를 센다. 첫 실패와 이후 `REBUILD_FAILURE_LOG_EVERY`회마다 1번만 로그한다. */
  const recordRebuildFailure = (characterId: string, err: unknown): void => {
    const count = (rebuildFailures.get(characterId) ?? 0) + 1
    rebuildFailures.set(characterId, count)
    if ((count - 1) % REBUILD_FAILURE_LOG_EVERY !== 0) return
    logError(
      { err, characterId, step: 'rebuild', consecutiveFailures: count },
      '시한 기술 만료: 전투상태 재조립 실패 — 다음 호출에서 다시 처리한다',
    )
  }

  const expireOne: UpDmgExpire = (characterId, now) => {
    const live = deps.liveRegistry.get(characterId)
    if (live === undefined) return 'none'
    const keys = pendingTimedExpiries(live.character, now)
    if (keys.length === 0) return 'none'

    // (a) 최종 문서 — 대상 효과만 `{ until: null, readyAt: 유지 }`.
    const registered = deps.combatRegistry.get(characterId)
    const base = registered === undefined ? live.character : applyVitals(live.character, registered)
    const final: Character = clearTimedExpiries(base, keys)
    const finalLive = { ...live, character: final }

    // (b) 재조립 — 실패하면 아무것도 확정하지 않는다(로그는 연속 실패 억제 규칙을 따른다).
    if (registered !== undefined) {
      try {
        refreshCombatState(deps, finalLive, now)
      } catch (err) {
        recordRebuildFailure(characterId, err)
        return 'failed'
      }
    }

    // (c) 만료 확정.
    deps.liveRegistry.register(finalLive)
    // (d) 마킹 — 실패해도 통지는 이어 간다.
    isolateCall(logError, { characterId, step: 'mark' }, '시한 기술 만료: 마킹 실패', () => {
      deps.markCharacterDirty(characterId, final)
    })
    // (e) 효과마다 원본 순서로, (f)와 함께 각각 격리.
    for (const key of keys) {
      isolateCall(
        logError,
        { characterId, step: 'expired', effect: key },
        '시한 기술 만료: 만료 이벤트 송신 실패',
        () => {
          deps.sendToCharacter(characterId, timedExpiryEvent(key))
        },
      )
    }
    isolateCall(logError, { characterId, step: 'stats' }, '시한 기술 만료: 스탯 송신 실패', () => {
      deps.sendToCharacter(characterId, characterStatsEvent(final, now))
    })
    return 'expired'
  }

  const expire: UpDmgExpire = (characterId, now) => {
    if (rebuildFailures.size > 0) sweepDeparted()
    const outcome = expireOne(characterId, now)
    if (outcome !== 'failed') rebuildFailures.delete(characterId)
    return outcome
  }

  return expire
}
