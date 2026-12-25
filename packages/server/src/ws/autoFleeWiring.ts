import { StatIndex, resolveEffectiveHpMax, type RoomNode, type ServerEvent } from 'shared'
import type { AutoFleeSeam } from '../combat/combatTick.js'
import type { FleePlayer } from '../combat/flee.js'
import type { PlayerCombatState } from '../combat/playerState.js'
import type { LiveCharacterRegistry } from '../world/liveCharacterRegistry.js'
import { runFlee, type FleeHandlerDeps } from './handlers/flee.js'
import { isolateCall, safeLogError, type IsolateLogger } from './isolate.js'

/**
 * 자동 도주 연결(#198) — combatTick의 자동 도주 seam(`AutoFleeSeam`)에 판정 입력(`profile`)과 실행
 * (`execute`)을 조립한다. `tickHandlerWiring.ts` `assembleAndBindCombatTick`이 1회 만들어 `autoFlee`로 주입한다.
 * liveWorldWiring.ts가 800줄 상한에 가까워 조립 본문을 이 파일로 분리했다.
 *
 * ## 판정 입력과 시계 (PD2)
 * `flags`는 `resolveActorFlags`(선공 `currentFlags`·presence 방송기와 같은 참조, #3)로 라이브 문서를 합성한
 * 값이고, `hpMax`는 `profile`의 `now` 인자로 본 유효 최대치(`resolveEffectiveHpMax`, 잠력격발 +100 반영)다.
 * combatTick이 넘기는 `now`는 `bundle.now()`이고 `resolveActorFlags`가 안에서 읽는 것도 같은 `bundle.now()`라
 * 한 틱 안에서 두 값이 같다 — 출처를 하나로 합치지 않는다. `hpCurrent`는 표적 전투상태의 라운드 끝 값이다.
 *
 * ## 실패 격리 (PD3, D7)
 * 두 메서드 모두 던지지 않는다(`AutoFleeSeam` 계약). `profile`이 던지면 로그 1건을 남기고 undefined(판정 없음)다.
 * `execute`는 `runFlee`(도망 명령과 같은 실행 코어, 같은 `fleeDeps` 인스턴스 #3)를 try/catch로 감싸 예외를 로그
 * 1건으로 삼킨다. `events`면 본인에게 순서대로 보내되 송신을 건별로 격리한다 — 상태 변경(재배치·마킹)은
 * 실행 코어 안에서 이미 끝났으므로 송신 실패는 통지 누락으로만 나타난다. `internal`은 로그만 남기고 사용자에게
 * 보내지 않는다(본인이 보낸 명령이 아니다). `not-fighting`은 아무것도 하지 않는다(몬스터 적 목록에 표적이
 * 있으니 정상 경로에서는 오지 않는다).
 *
 * ## 같은 틱 동작 (스펙 §3.4 known-behavior)
 * 실행은 creatureTick 슬롯 안에서 일어난다. 재배치는 방 점유자 집합만 바꾸므로 같은 틱의 뒤 몬스터는
 * `room.occupants`에서 도망자를 찾지 못해 공격하지 않는다(오라클 `find_crt`도 같다).
 *   (a) 출발 방 비활성화 — 도망자가 유일한 점유자였으면 `onRoomLeft`가 방을 비활성화하고 creatureTick은 그 방의
 *       남은 몬스터를 `isActive` 검사에서 멈춘다. 원본도 재순회 때 플레이어 없는 방의 몬스터를 `del_active`한다.
 *   (b) 도착 방 몬스터 — 도착 방이 이미 활성이고 `activeRooms()` 스냅샷에서 뒤 순번이면 같은 틱에 행동할 수
 *       있다. 새로 활성화된 도착 방은 스냅샷 밖이라 다음 틱부터다.
 * 원본과 다른 점(§3.8): 원본은 도망 뒤 `cp = first_active`로 활성 목록을 처음부터 다시 돌아, 새로 활성화된
 * 도착 방 몬스터도 같은 패스에 행동할 수 있다. 포트는 creatureTick 순회 구조를 바꾸지 않는다.
 */

/** createAutoFlee 의존성 — 모두 `createLiveWorldWiring`이 1회 만든 인스턴스다(#3). */
export interface AutoFleeDeps {
  /** 도망 명령과 같은 실행 코어 의존(`liveWorldWiring`의 `fleeDeps` 같은 인스턴스). */
  readonly fleeDeps: FleeHandlerDeps
  /** 판정 입력의 라이브 문서 출처. */
  readonly liveRegistry: Pick<LiveCharacterRegistry, 'get'>
  /** tick 시각 P-flag 합성(선공 `currentFlags`와 같은 참조). */
  readonly resolveActorFlags: (characterId: string) => string
  /** 본인 송신기(라운드 통지기와 같은 참조). */
  readonly sendToCharacter: (characterId: string, event: ServerEvent) => void
  /** 실패 로그. */
  readonly logger: IsolateLogger
}

/** 자동 도주 seam을 만든다 — 규칙은 파일 머리 주석을 본다. */
export function createAutoFlee(deps: AutoFleeDeps): AutoFleeSeam {
  const logError = safeLogError(deps.logger)

  const buildProfile = (target: PlayerCombatState, now: number): FleePlayer | undefined => {
    const live = deps.liveRegistry.get(target.characterId)
    if (live === undefined) return undefined
    const { character } = live
    return {
      flags: deps.resolveActorFlags(target.characterId),
      hpCurrent: target.hpCurrent,
      hpMax: resolveEffectiveHpMax(character, now),
      constitution: character.stats[StatIndex.constitution],
      class: character.class,
      wimpyValue: character.wimpy?.threshold ?? 0,
    }
  }

  const sendAll = (characterId: string, events: readonly ServerEvent[]): void => {
    for (const event of events) {
      isolateCall(
        logError,
        { characterId, eventType: event.type },
        '자동 도주 이벤트 송신 실패 — 다음 이벤트는 계속 보낸다',
        () => deps.sendToCharacter(characterId, event),
      )
    }
  }

  return {
    profile(target, now) {
      try {
        return buildProfile(target, now)
      } catch (err) {
        logError(
          { err, characterId: target.characterId },
          '자동 도주 판정 입력 조립 실패 — 판정하지 않는다',
        )
        return undefined
      }
    },
    execute(characterId: string, room: RoomNode, now: number): void {
      // room은 로그 필드로만 쓰고 runFlee에 넘기지 않는다 — 출발 방은 runFlee가 라이브 문서 currentRoom으로
      // 다시 해석하는 것이 단일 출처다(PD3).
      const fields = { characterId, roomId: room.roomId }
      try {
        const run = runFlee(deps.fleeDeps, characterId, now)
        if (run.kind === 'events') sendAll(characterId, run.events)
        else if (run.kind === 'internal') {
          logError(
            { ...fields, message: run.message },
            '자동 도주 실행 조립 오류 — 통지하지 않는다',
          )
        }
      } catch (err) {
        logError({ err, ...fields }, '자동 도주 실행 실패 — 이 도주만 건너뛴다')
      }
    },
  }
}
