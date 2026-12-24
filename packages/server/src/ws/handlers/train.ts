import { effectiveStatsAt, type ClientCommand, type RoomNode, type ServerEvent } from 'shared'
import type { CommandHandler } from '../commandHandler.js'
import type { ActorContext } from '../actorContext.js'
import { composeCharacterFlags } from '../../character/flags.js'
import { applyVitals } from '../../combat/applyVitals.js'
import type { LiveCharacterRegistry } from '../../world/liveCharacterRegistry.js'
import type { MarkCharacterDirty } from '../../world/markCharacterDirty.js'
import { train, type TrainResult } from '../../progression/train.js'
import { characterStatsEvent } from '../characterStatsEvent.js'
import { commitRefreshedCharacter } from '../commitRefreshedCharacter.js'
import type { RefreshCombatStateDeps } from '../refreshCombatState.js'
import { makeErrorEvent } from '../serverEvent.js'
import {
  levelUpNotice,
  prestigeNotice,
  type ChatNoticeEvent,
  type WorldAnnouncer,
} from '../worldNotice.js'

/**
 * train 핸들러 의존성 seam(전역 금지 — 인자 주입).
 *
 * `liveRegistry`는 라이브 캐릭터 단일 출처다. 핸들러가 소비하는 두 메서드 `get`·`register`만
 * 요구한다(최소 인터페이스) — `register`는 train()이 반환한 새 Character로 엔트리를 교체하는 데 쓴다.
 * `resolveRoom`은 발화자(characterId) 현재 방 리졸버로, 훈련방 flag 판정 입력을 준다(방 위치 단일
 * 출처는 `character.currentRoom`이므로 by-character 리졸버를 쓴다 — D-A1).
 * `combatRegistry`는 등록 전투상태 조회(입력 hp·mp)와 결과 문서 재조립(`refreshCombatState`)에 쓴다.
 * `markCharacterDirty`는 write-behind 영속화 seam으로, 핸들러가 결과 문서 확정 때 1회 소비한다(train()은 마킹하지 않는다).
 * `now`는 현재 절대 틱 seam(`worldClock.currentTick()` 도메인)이다. 명령 첫머리에서 **1회만** 읽어 플래그 합성·
 * train()의 잠력격발 해제 판정·`character:stats` 유효 최대치 판정에 같은 값을 쓴다.
 * `announce`(선택)는 레벨 상승·초인 승급 전 서버 공지 송신기다(D15) — 수련자 본인을 빼고 보낸다.
 */
export interface TrainHandlerDeps extends RefreshCombatStateDeps {
  readonly liveRegistry: Pick<LiveCharacterRegistry, 'get' | 'register'>
  readonly resolveRoom: (characterId: string) => RoomNode | undefined
  readonly markCharacterDirty: MarkCharacterDirty
  readonly now: () => number
  readonly announce?: WorldAnnouncer
}

/** train() 거부 사유의 사람용 한국어 message. 6개 사유 전부를 빠짐없이 사상한다(Record로 강제). */
const REJECT_MESSAGES: Record<Extract<TrainResult, { ok: false }>['reason'], string> = {
  'not-training-room': '이곳에서는 연마할 수 없습니다',
  'class-mismatch': '이곳은 당신의 수련장이 아닙니다',
  'caretaker-forbidden': '초인은 더 연마할 수 없습니다',
  // 오라클 문구 그대로(command7.c:553).
  blind: '당신은 눈이 멀어 수련할 수 없습니다!',
  'insufficient-exp': '경험이 부족합니다',
  'insufficient-gold': '연마 비용이 부족합니다',
}

/**
 * `progress:train{id?}` 명령을 실 연마(레벨업)로 연결하는 핸들러 팩토리.
 *
 * 게임 규칙 판정(초인·실명 거부, 잠력격발 해제, 훈련방·클래스 일치·exp·gold 게이트, prestige 승급, 배치
 * 상승)은 전부 `progression/train`이 담당한다 — 핸들러는 라이브 상태 조회·방 해석·입력 조립(전투상태 hp·mp,
 * 플래그 합성)·결과 확정·사상만 한다.
 *
 * ## 입력과 플래그 합성(#249 D13)
 * 시각은 명령당 1회 읽는다. 등록 전투상태가 있으면 `applyVitals(live.character, 등록 상태)`, 없으면
 * `live.character`가 train() 입력이다(세션 중 hp·mp의 진실은 전투상태라 `resync` 클램프·해제 대입이 실제
 * 현재치 위에서 계산돼야 한다). 같은 시각으로 입력 문서에서 `composeCharacterFlags`를 합성해 PBLIND 판정
 * 입력으로 넘긴다 — 합성은 연결 계층(ws/) 계약이라 train()이 직접 하지 않는다.
 *
 * ## 권한 정책(OQ3) — 기본 allow
 * `progress:train`은 permissionPort에 명령별 정책을 두지 않는다(현 어댑터는 항상 allow하는
 * permissive stub이고, 클래스·레벨·방 플래그 기반 실 RBAC는 E5의 실 어댑터가 담당한다). 연마 판정은
 * 이미 train()이 단독 담당한다 — 초인 거부 → 실명 거부 → 잠력격발 해제 → 3게이트(location→exp→gold) 순서다.
 * 그래서 권한 레이어에 중복 게이트를 두지 않는다 — 같은 판정이 두 레이어에 흩어지면 분기하고, 거부 코드도
 * rule_rejected/forbidden으로 갈린다.
 *
 * ## 라이브 엔트리 교체
 * train()은 새 Character를 반환하고 `LiveCharacter.character`는 readonly라, 성공 시와 해제 동반 거부
 * (`released`) 시 `liveRegistry.register`로 엔트리를 통째로 교체한다(같은 _id 키를 덮어쓴다 — 확정은
 * `commitRefreshedCharacter`). 해제 없는 거부는 교체하지 않는다. 이는 턴 밖으로
 * LiveCharacter 참조를 보유하는 코드가 0건이라는 불변식 위에 선다(현재 모든 소비자가 매 호출마다
 * `liveRegistry.get`으로 재조회한다).
 *
 * 회귀 신호의 범위에 주의한다: train.test.ts의 교체 회귀 테스트는 **디스패치 경로 위의 캐시**만
 * 잡는다(같은 명령을 2회 디스패치해 두 번째가 새 객체를 보는지 확인). 후속 토픽이 `ConnectionContext`나
 * 세션 바인딩에 LiveCharacter를 들고 있다가 **다른 명령**에서 읽으면 그 테스트는 그대로 통과한다.
 * 그런 캐시를 도입하려면 이 불변식을 먼저 다시 판단하라.
 *
 * ## 스탯 통지는 `character:stats`로 통일한다 (D10)
 * 연마는 레벨·경험치·hp·mp를 한꺼번에 바꾸므로 `progress:trained`에 스탯 필드를 더 얹고 싶어지지만,
 * 그러면 같은 값이 명령마다 다른 이벤트 형태로 나가 클라이언트가 명령별 파서를 갖게 된다. 대신
 * 공격·연마가 공유하는 스냅샷 이벤트를 **덧붙인다** — `progress:trained`의 기존 필드는 한 글자도
 * 바꾸지 않는다(D15). 변환 규칙의 단일 출처는 `ws/characterStatsEvent.ts`이고 여기서 재구현하지 않는다.
 *
 * 변환 입력은 `train()`이 **확정한 문서**(`result.character`)다. 명령 시작 시점의 `live.character`를
 * 넘기면 방금 오른 레벨과 그 레벨에서 파생되는 `hpMax`·`mpMax`가 한 박자 늦게 나간다.
 *
 * ## 레벨 상승·초인 공지 (D15, OQ1)
 * 성공 확정 뒤 `prestige === 'caretaker'`면 초인 승급 공지, 아니면 `levelsGained >= 1`이면 레벨 상승 공지를 만들고
 * 그 밖(무적 전환 — 레벨이 1에서 끝난다)은 공지하지 않는다. `announce`가 있으면 수련자를 뺀 접속자에게 보내고 같은
 * 공지를 응답 배열 끝에 붙인다. 원본은 `broadcast_all`로 공지를 "축하합니다!" 결과 문구보다 먼저 내지만
 * (command7.c:631-632·652-658), 핸들러 안에서 본인에게 직접 보내면 공지가 반환 응답(수련 결과)보다 먼저 도착하므로
 * 응답 끝에 붙여 결과 뒤에 오게 한다. `announce`가 없으면 응답은 두 이벤트 그대로다.
 *
 * 반환:
 *   - 성공 → `[progress:trained, character:stats]`(둘 다 상태 이벤트라 correlationId 없음 — world:room 선례),
 *     공지가 있으면 끝에 `chat:notice`.
 *   - 해제 동반 거부(`released`) → `[character:stats, error{rule_rejected}]` — 해제는 거부돼도 확정된다.
 *   - 그 밖의 게임 규칙 거부 → `error{rule_rejected, message}` **1개**(id 있으면 correlationId 반향 — D-D).
 *     상태가 안 바뀌었으므로 스탯 스냅샷을 붙이지 않는다.
 *   - 라이브 미등록 actor·방 미해석 → `error{internal}`(연결 격리 — 게임 규칙 거부와 구분).
 *   - 재조립 실패 → 던진다(라우터가 `error{internal}`로 격리, 문서·전투상태·저장 대기열 불변).
 */
export function createTrainHandler(deps: TrainHandlerDeps): CommandHandler {
  return (
    command: ClientCommand,
    actor: ActorContext,
  ): ServerEvent | readonly ServerEvent[] | undefined => {
    // (1) defensive narrow — router는 progress:train type에만 이 핸들러를 연결하므로 false 갈래는
    //     구조적으로 도달 불가한 방어선이다.
    if (command.type !== 'progress:train') return undefined

    // 명령당 시각 1회 — 플래그 합성·해제 판정·스탯 통지가 같은 값을 쓴다.
    const now = deps.now()

    // (2) 라이브 캐릭터 단일 출처 조회. 미등록 actor는 연마 불가 — internal로 격리한다.
    const live = deps.liveRegistry.get(actor.characterId)
    if (live === undefined) {
      return makeErrorEvent('internal', '캐릭터 라이브 상태를 찾을 수 없습니다', command.id)
    }

    // (3) 현재 방 해석(by-character — currentRoom 단일 출처 경유). 그래프 미해석은 조립 오류다.
    const room = deps.resolveRoom(actor.characterId)
    if (room === undefined) {
      return makeErrorEvent('internal', '현재 방을 찾을 수 없습니다', command.id)
    }

    // (4) 입력 조립 → 플래그 합성 → 판정. 입력은 등록 전투상태 hp·mp를 얹은 문서(없으면 라이브 문서)이고,
    //     같은 `now`로 그 문서에서 플래그를 합성해 PBLIND 판정에 넘긴다. train()은 결과 문서만 돌려주고
    //     마킹하지 않는다 — 확정(재조립 → register → 마킹)은 commitRefreshedCharacter가 한다.
    const registered = deps.combatRegistry.get(actor.characterId)
    const input =
      registered === undefined ? live.character : applyVitals(live.character, registered)
    const result = train(input, room, composeCharacterFlags(input, now), now)

    // (5) 거부 — 게임 규칙 거부(D-D). 해제가 없던 거부는 문서·전투상태를 건드리지 않는다. 해제 동반 거부는
    //     해제 문서를 확정한 뒤 스탯 스냅샷과 거부를 함께 보낸다.
    if (!result.ok) {
      const rejected = makeErrorEvent('rule_rejected', REJECT_MESSAGES[result.reason], command.id)
      if (result.released === undefined) return rejected
      commitRefreshedCharacter(deps, live, result.released, now)
      return [characterStatsEvent(result.released, now), rejected]
    }

    // (6) 성공 — 결과 문서를 확정(재조립 → register → 마킹)한 뒤 성장 결과를 통지한다.
    //     `{ ...live }`로 나머지 필드(인벤토리)를 그대로 옮긴다 — 새 객체를 통째로 만들면 진입에서
    //     1회 로드한 인벤이 조용히 사라지고, 이 토픽 범위에는 그것을 되돌릴 경로가 없다.
    //     stats는 유효값 5-튜플(`Character['stats']` 타입 그대로)이다 — 뒤이은 character:stats와 같은 값이다
    //     (class-self-buff-skills D4). map/spread는 5-튜플을 number[]로 넓혀 와이어 계약을 깬다.
    commitRefreshedCharacter(deps, live, result.character, now)
    const response: ServerEvent[] = [
      {
        type: 'progress:trained',
        level: result.character.level,
        levelsGained: result.levelsGained,
        experience: result.character.experience,
        gold: result.character.gold,
        hpCurrent: result.character.hpCurrent,
        mpCurrent: result.character.mpCurrent,
        stats: effectiveStatsAt(result.character, now),
        prestige: result.prestige,
      },
      // 연마가 확정한 문서에서 변환한다(위 헤더 참조) — 라이브 엔트리에 실은 것과 같은 객체다.
      characterStatsEvent(result.character, now),
    ]
    // (7) 레벨·초인 공지(D15) — 다른 접속자에게 보내고 본인 응답 끝에 같은 공지를 싣는다.
    const notice = trainNotice(result)
    if (notice !== undefined && deps.announce !== undefined) {
      deps.announce(notice, actor.characterId)
      response.push(notice)
    }
    return response
  }
}

/** 수련 성공 결과의 공지 — 초인 승급 우선, 그다음 1단계 이상 상승, 그 밖(무적 전환)은 없다(OQ1). */
function trainNotice(result: Extract<TrainResult, { ok: true }>): ChatNoticeEvent | undefined {
  const { name, level } = result.character
  if (result.prestige === 'caretaker') return prestigeNotice(name)
  if (result.levelsGained >= 1) return levelUpNotice(name, level, result.levelsGained)
  return undefined
}
