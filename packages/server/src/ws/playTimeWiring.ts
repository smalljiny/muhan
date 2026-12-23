import { addPlayedSeconds, type Character } from 'shared'
import { applyVitals } from '../combat/applyVitals.js'
import type { CombatRegistry } from '../combat/combatRegistry.js'
import type { LiveCharacterRegistry } from '../world/liveCharacterRegistry.js'
import type { MarkCharacterDirty } from '../world/markCharacterDirty.js'
import { isolateCall, safeLogError, type IsolateLogger } from './isolate.js'

/**
 * 누적 접속 시간 원장(vote-booth-ballot 스펙 §3.2.2, D4·D5) — 원본 `update_ply`의 `interval += t - ltime;
 * ltime = t`(player.c:348-358)를 옮긴다. 원장은 캐릭터마다 마지막 누적 기준 시각(벽시계 ms)만 갖고, 누적값은
 * 라이브 캐릭터의 `playedSeconds`가 진실이다.
 *
 * - 처음 보는 플레이어는 기준점만 세운다 — 접속하지 않은 시간은 세지 않는다(`init_ply`, player.c:121-126).
 * - 월드 틱이 아니라 벽시계로 잰다. 틱은 이벤트 루프 지연만큼 늦게 쌓여 하루 단위 나이에 오차가 남는다.
 * - 처리기(`tick`)와 세션 종료(`settle`)는 **같은 원장 인스턴스**를 써야 한다. 갈리면 정산이 찾을 기준점이
 *   없어 마지막 누적 뒤 남은 초가 빠진다.
 */

/** 플레이어별 누적 주기(초) — 원본 `update_users` 20초(update.c:49-50). */
export const PLAY_TIME_ACCRUAL_INTERVAL_SEC = 20
/** 한 번에 더하는 상한(초) — 벽시계 점프·프로세스 정지 뒤 큰 값이 한 번에 붙는 것을 막는다(D4). */
export const PLAY_TIME_STEP_MAX_SEC = 300

export interface PlayTimeLedger {
  /** 처리기 1Hz 호출 — 도래한 플레이어를 누적한다. 던지지 않는다. */
  readonly tick: () => void
  /**
   * 세션 종료 정산(원본 `uninit_ply`, player.c:325) — 기준점이 있으면 남은 초를 더한 새 문서를 돌려주고 기준점을
   * 지운다. 20초 미만도 더한다. 기준점이 없거나 더할 초가 0이면 받은 문서를 그대로 돌려준다(키를 만들지
   * 않는다). 0초여도 기준점은 지운다.
   */
  readonly settle: (characterId: string, character: Character) => Character
}

export interface PlayTimeLedgerDeps {
  readonly liveRegistry: Pick<LiveCharacterRegistry, 'get' | 'register' | 'list'>
  readonly combatRegistry: Pick<CombatRegistry, 'get'>
  readonly markCharacterDirty: MarkCharacterDirty
  /** 벽시계(epoch ms). */
  readonly wallNowMs: () => number
  readonly logger: IsolateLogger
}

/** 기준점부터 지금까지 더할 초와 다음 기준점. 역행은 0초·재기준, 상한을 넘으면 상한·재기준이다. */
function measure(anchorMs: number, nowMs: number): { seconds: number; nextAnchorMs: number } {
  const wholeSec = Math.floor((nowMs - anchorMs) / 1000)
  if (wholeSec < 0) return { seconds: 0, nextAnchorMs: nowMs }
  if (wholeSec > PLAY_TIME_STEP_MAX_SEC) {
    return { seconds: PLAY_TIME_STEP_MAX_SEC, nextAnchorMs: nowMs }
  }
  // 1초 미만으로 남는 ms는 기준점에 남겨 다음 누적으로 넘긴다.
  return { seconds: wholeSec, nextAnchorMs: anchorMs + wholeSec * 1000 }
}

function withPlayedSeconds(character: Character, seconds: number): Character {
  return { ...character, playedSeconds: addPlayedSeconds(character.playedSeconds, seconds) }
}

export function createPlayTimeLedger(deps: PlayTimeLedgerDeps): PlayTimeLedger {
  const anchors = new Map<string, number>()
  const logError = safeLogError(deps.logger)

  /** 이탈한 플레이어의 기준점을 지우고 라이브 플레이어 id를 돌려준다. */
  function pruneAnchors(): ReadonlySet<string> {
    const liveIds = new Set(deps.liveRegistry.list().map((live) => live.character._id))
    for (const id of anchors.keys()) {
      if (!liveIds.has(id)) anchors.delete(id)
    }
    return liveIds
  }

  /** 플레이어 한 명의 도래 판정과 누적. */
  function accrue(id: string, nowMs: number): void {
    const anchorMs = anchors.get(id)
    if (anchorMs === undefined) {
      anchors.set(id, nowMs)
      return
    }
    const elapsedMs = nowMs - anchorMs
    if (elapsedMs >= 0 && elapsedMs < PLAY_TIME_ACCRUAL_INTERVAL_SEC * 1000) return

    // 기준점을 확정 전에 옮긴다 — 확정이 계속 실패해도 같은 로그가 매초 반복되지 않는다(health-pulse와 같다).
    const { seconds, nextAnchorMs } = measure(anchorMs, nowMs)
    anchors.set(id, nextAnchorMs)
    if (seconds === 0) return

    const live = deps.liveRegistry.get(id)
    if (live === undefined) return
    // 세션 중 hp·mp의 진실은 전투상태다 — 되쓰지 않으면 낡은 문서 hp가 저장된다.
    const combat = deps.combatRegistry.get(id)
    const current = combat === undefined ? live.character : applyVitals(live.character, combat)
    const character = withPlayedSeconds(current, seconds)
    deps.liveRegistry.register({ ...live, character })
    deps.markCharacterDirty(id, character)
  }

  return {
    tick() {
      isolateCall(logError, {}, '접속 시간 누적: 순회 실패 — 이번 tick을 건너뛴다', () => {
        const nowMs = deps.wallNowMs()
        for (const id of pruneAnchors()) {
          isolateCall(
            logError,
            { characterId: id },
            '접속 시간 누적 실패 — 이 플레이어만 건너뛴다',
            () => accrue(id, nowMs),
          )
        }
      })
    },
    settle(characterId, character) {
      const anchorMs = anchors.get(characterId)
      if (anchorMs === undefined) return character
      anchors.delete(characterId)
      const { seconds } = measure(anchorMs, deps.wallNowMs())
      return seconds === 0 ? character : withPlayedSeconds(character, seconds)
    },
  }
}
