import {
  withJosa,
  type ClientCommand,
  type CreatureInstance,
  type RoomNode,
  type ServerEvent,
} from 'shared'
import type { CommandHandler } from '../commandHandler.js'
import type { ActorContext } from '../actorContext.js'
import type { LiveCharacter } from '../../world/liveCharacterRegistry.js'
import { projectRoomView } from '../../world/roomView.js'
import { F_ISSET, PBLIND } from '../../world/hexFlags.js'
import { composeCharacterFlags } from '../../character/flags.js'
import { ATTACK_COOLDOWN_BLIND, ATTACK_COOLDOWN_INTERVAL } from '../../combat/constants.js'
import { assemblePlayerCombatState, toCarry } from '../../combat/assemblePlayerCombatState.js'
import type { PlayerCombatState } from '../../combat/playerState.js'
import { toCombatant } from '../../combat/combatant.js'
import { initiateAttack } from '../../combat/initiateAttack.js'
import { isPlayerCharmRefused, removePlayerCharm } from '../../combat/charmList.js'
import { computeHpBar } from '../../info/enemyStatus.js'
import { characterStatsEvent } from '../characterStatsEvent.js'
import { killQuestEventsFor } from '../killQuestEvents.js'
import { notifyContributors } from '../notifyContributors.js'
import { BAD_PAYLOAD_MESSAGE, makeErrorEvent } from '../serverEvent.js'
import { broadcastToObservers } from '../observerBroadcast.js'
import { withOpenerAwards } from '../withOpenerAwards.js'
import { toRoomTargetSelector } from '../targetSelector.js'
import { unveiledLead, withLead } from '../invisibilityRelease.js'
import { weaponDropEvents } from '../weaponDropNotice.js'
import { eucKrByteLength } from '../../world/eucKrByteLength.js'
import type { AttackHandlerDeps } from './combatHandlerDeps.js'
import { executePlayerAttack } from './attackPlayer.js'
import {
  attackerMissing,
  logAttackResult,
  logRejected,
  toWireAttack,
  writeBackAttacker,
  TARGET_STATE_MISSING_MESSAGE,
  type AttackCommand,
  type AttackOutcome,
  type PlayerTarget,
  type RegisteredAttack,
} from './attackCommon.js'

/**
 * 거부 사유의 사람용 한국어 message — 이 핸들러가 직접 짓는 거부 2종이다(무적·PvP 게이트 문구는
 * `combat/pvp.ts`가 담당하고 `initiateAttack`이 `reason`으로 돌려주므로 여기서 다시 짓지 않는다).
 *
 * `Record`가 누락을 컴파일에서 막는다(train·study 핸들러 선례).
 */
const REJECT_MESSAGES: Record<'cooldown' | 'not-found', string> = {
  // 쿨다운 미도래(D13 — 대기열 없이 즉시 거부).
  //
  // ⚠ **의도된 divergence** — 오라클은 이 게이트에서 메시지 없이 조용히 드롭한다
  // (`command5.c:119` `if(t < i) return(0);`). telnet에서는 무응답이 곧 "아직 안 됐다"는 신호였지만,
  // 구조화 프로토콜에서는 클라이언트가 보낸 명령에 아무 응답도 오지 않는 것과 구분되지 않는다
  // (프레임 유실인지 규칙 거부인지 알 수 없다). 그래서 문구를 새로 짓고 error 이벤트로 답한다.
  cooldown: '아직 공격할 준비가 되지 않았습니다',
  // 몬스터·플레이어 2단 탐색이 모두 빈손일 때(오라클 command5.c:71,76 순서). id 지목이 미해석일 때도 같다.
  // 사람이 해석돼도 자기 자신이거나 질의가 2바이트 미만이면 같은 문구다(command5.c:79, pvp-gate-opening D3).
  'not-found': '그런 것이 여기에 없습니다',
}

/**
 * 플레이어 매혹 거부 문구(D13) — 원본 command5.c:123 "당신은 %S%j 너무 좋아해서 그럴수 없습니다."(`%j` "3" =
 * 을/를). 조사는 이름의 받침으로 고른다.
 */
function charmRefusedMessage(victimName: string): string {
  return `당신은 ${withJosa(victimName, '을/를')} 너무 좋아해서 그럴수 없습니다.`
}

/** 대상 해석 결과 — 몬스터를 찾았거나, 사람을 찾았거나, 거부 사유(pvp-gate-opening §3.1). */
type TargetResolution =
  | { readonly ok: true; readonly kind: 'creature'; readonly creature: CreatureInstance }
  | { readonly ok: true; readonly kind: 'player'; readonly victimId: string }
  | { readonly ok: false; readonly reason: 'not-found' | 'bad-payload' }

/**
 * 공격 대상 해석(핸들러 7단계).
 *
 * - `instance` → `resolveRoomCreatureById`만 부른다. 미해석이면 `not-found` — id는 몬스터 지목이므로
 *   플레이어 해석으로 넘어가지 않는다(점유자 id를 보내도 사람 공격이 되지 않는다).
 * - `name` → 2단 — 몬스터 **먼저**, 못 찾으면 플레이어(오라클 command5.c:71,76 순서). `ordinal` 미지정은
 *   리졸버 기본값 1로 떨어진다(와이어 스키마가 하한 1을 강제).
 * - 사람이 해석돼도 자기 자신이거나 질의의 EUC-KR 바이트 길이가 2 미만이면 `not-found`다(command5.c:79
 *   `crt_ptr == ply_ptr || strlen(cmnd->str[1]) < 2`, D3). 한글 한 글자(2바이트)는 통과한다. 이 판정은
 *   은신 해제·쿨다운 소모 앞이다(원본 `attack`이 `attack_crt` 진입 전에 끊는다).
 * - selector 미해석(지목 필드 없음·둘 다 있음) → `bad-payload`. 스키마 refine이 막아 라이브 도달 불가다.
 */
function resolveAttackTarget(
  deps: AttackHandlerDeps,
  room: RoomNode,
  command: AttackCommand,
  attackerId: string,
  flags: string,
): TargetResolution {
  const selector = toRoomTargetSelector(command)
  if (selector === undefined) return { ok: false, reason: 'bad-payload' }
  if (selector.kind === 'instance') {
    const creature = deps.resolveRoomCreatureById(room, selector.instanceId, flags)
    return creature === undefined
      ? { ok: false, reason: 'not-found' }
      : { ok: true, kind: 'creature', creature }
  }
  const creature = deps.resolveRoomCreature(room, selector.query, flags, selector.ordinal)
  if (creature !== undefined) return { ok: true, kind: 'creature', creature }
  // 공격자에게 투명한 사람은 후보가 아니다(스펙 §3.9 행 4) — 몬스터·사람 모두 없으면 not-found.
  const viewer = { characterId: attackerId, flags }
  const playerId = deps.resolveRoomPlayer(room, selector.query, viewer, selector.ordinal)
  if (playerId === undefined || playerId === attackerId || eucKrByteLength(selector.query) < 2) {
    return { ok: false, reason: 'not-found' }
  }
  return { ok: true, kind: 'player', victimId: playerId }
}

/** 와이어 `combat:observed` — 스키마에서 파생한다. */
type ObservedEvent = Extract<ServerEvent, { type: 'combat:observed' }>

/** 지목된 몬스터 중 와이어에 싣는 식별 필드. */
type AttackTarget = { readonly instanceId: string; readonly name: string }

/**
 * 반환 `combat:attacked`와 관찰자 `combat:observed`가 공유하는 판정 필드(스펙 §3.3). 두 이벤트를 이 함수
 * 하나로 지어 필드 드리프트를 구조로 막는다. 공격자 본인 정보인 top-level `fumble`과 `targetHealth`는 여기 없다 — 반환
 * 이벤트만 덧붙인다. 대상이 죽었어도 그 시점 값을 싣는다 — 조회용 키가 아니라 "방금 지목했던 그 개체"의
 * 식별자다.
 */
function judgementFields(
  creature: AttackTarget,
  outcome: AttackOutcome,
): Omit<ObservedEvent, 'type' | 'attacker'> {
  return {
    targetInstanceId: creature.instanceId,
    targetName: creature.name,
    hit: outcome.hit,
    damage: outcome.damage,
    critical: outcome.critical,
    died: outcome.died,
    attacks: outcome.messageInputs.attacks.map(toWireAttack),
  }
}

/**
 * 관찰자 통지 생성(스펙 §3.3) — 반환 `combat:attacked`와 같은 판정 필드를 싣되 공격자 본인 정보인
 * top-level `fumble`과 correlationId는 싣지 않는다. 공격자 이름 해석·미해석 생략은 공용 관찰자 전송
 * (`ws/observerBroadcast.ts`)이 담당하고, 이 함수는 해석된 이름을 받는다.
 */
function buildObservedEvent(
  attacker: { readonly characterId: string; readonly name: string },
  creature: AttackTarget,
  outcome: AttackOutcome,
): ObservedEvent {
  return { type: 'combat:observed', attacker, ...judgementFields(creature, outcome) }
}

/**
 * `combat:attack{target, ordinal?, id?}` 또는 `combat:attack{instanceId, id?}` 명령을 실 전투 개시로 연결하는 핸들러 팩토리.
 *
 * 게임 규칙 판정(무적 게이트·명중·피해·크리/불발·사망 실행·적대 등록)은 전부 `combat/initiateAttack`이,
 * 대상 지목(가시성 게이트·서수)은 `world/roomTargetResolvers`가, 보상 분배·방 제거는 사망 seam이
 * 담당한다 — 핸들러는 라이브 상태 조회·flags 합성·쿨다운 강제·결과 사상·되쓰기만 한다.
 *
 * ## 관찰자 flags는 **1회만** 합성한다
 * `composeCharacterFlags(live.character, now)`의 결과를 대상 리졸버·전투상태 조립기·쿨다운 실명 판정
 * 세 곳에 같은 스냅샷으로 넘긴다. 두 번 합성하면 두 `now()` 사이에 타이머 효과가 만료돼 가시성 판정과
 * 실명 판정이 서로 다른 시점을 보게 된다(study 핸들러 선례). `now()`도 1회만 부른다. 예외는 은신 해제가
 * 엔트리를 바꾼 경우 하나다 — 같은 `now`로 해제된 문서를 다시 합성해 PHIDDN만 빠진 스냅샷을 쓴다.
 *
 * ## 은신 해제 (#247, 스펙 §3.3)
 * 오라클 `attack_crt`는 쿨다운(command5.c:119)·대상 해석 뒤 `F_CLR(PHIDDN)`(:130)을 하고, 그다음 타이머를
 * 세팅(:138)한 뒤 무적 게이트(:147)를 본다. 포트도 (7) 대상 해석 통과 뒤·(8) 전투상태 조립 앞에서 푼다 —
 * 무적 게이트에 막혀도 풀리고, 쿨다운·대상 미해석·자기·짧은 질의 거부는 풀지 않는다.
 * 사람 대상도 원본처럼 PvP 게이트(:175~) **앞**에서 푼다(pvp-gate-opening D4) — 안전지대·선악 거부에도 은신이
 * 풀린다. 피해자 조회 실패(internal)는 해제 앞에서 끊긴다. 해제는 관찰자 통지
 * (`combat:observed`·`combat:pvpObserved`)보다 앞이라 숨은 채로 공격자 이름이 방에 나가지 않는다.
 * 이후 단계(조립·되쓰기)는 해제 헬퍼가 돌려준 엔트리를 쓴다 — 옛 `live`로 되쓰면 hidden이 되살아난다.
 *
 * ## 투명 해제 (#229, 스펙 §3.8)
 * 오라클 `attack_crt`는 :130 `F_CLR(PHIDDN)` 바로 다음 :131에서 PINVIS를 풀고 본인·방에 해제 문구를 낸다. 포트도
 * (7b) 은신 해제 바로 뒤에 `releaseInvisibility(id, 'attack')`을 부른다 — 쿨다운·대상 미해석·자기·짧은 질의
 * 거부는 풀지 않고, 무적 게이트·PvP 게이트 거부는 푼다. 활성 투명이었으면 응답(성공·게이트 거부) 첫 자리에
 * `world:unveiled`를 싣고, 방 점유자 몫과 `revealed`는 헬퍼가 보낸다. 해제는 조립 앞이라 전투상태 flags에 PINVIS가 남지 않고, 관찰자
 * 통지(`combat:observed`)는 해제 뒤라 투명을 못 보던 관찰자도 받는다.
 *
 * ## ★ 공격 뒤 라이브 엔트리를 **다시 읽는다** (이 순서가 load-bearing이다)
 * `initiateAttack`은 대상이 죽으면 그 안에서 사망 seam을 실행하고, 그 seam은 기여자 경험치를 올린
 * **새 `LiveCharacter`를 `liveRegistry.register`한다**(`ws/assembleDeathSeams.ts` 헤더 경고). 따라서
 * 공격 시작 시점에 읽어 둔 `live` 참조로 hp·mp를 되쓰면 방금 오른 경험치가 조용히 사라진다 —
 * 예외도 로그도 없이 "몬스터를 잡았는데 경험치가 안 오른다"로만 드러난다. 되쓰기 직전에 레지스트리를
 * 다시 읽어 그 최신 문서에 hp·mp만 얹고, `character:stats`도 **그 문서에서** 변환한다.
 *
 * ## 사람 대상 (pvp-gate-opening §3.1, #248)
 * 원본 순서대로 자기·짧은 질의 거부(7) → 피해자 라이브·전투상태 조회(7', 읽기만) → 플레이어 매혹 거부(7'',
 * command5.c:121-125) → 피해자 매혹 목록에서 공격자 제거(7a, :126-127) → 은신·투명 해제와 기본 쿨다운 소모(7b~9)
 * → `attackPlayer.ts`의 피해자 재조립·`checkPvpGate`(안전지대·선악·패거리)·타격·통지·되쓰기(9'~12)를 실행한다.
 * `checkPvpGate`가 읽는 `PCHAOS`·`PFAMIL`은 영속 필드(`chaos`·`family`)에서 `composeCharacterFlags`로 합성된다.
 * 이 파일에는 대상 종류 분기만 두고 공통 단계(prepare·register·되쓰기)를
 * 사람 대상 갈래와 공유한다.
 *
 * ## 영속화 빈도 판정 (save-policy 대조)
 * `markCharacterDirty`는 `Map<"collection:id">`에 **last-write-wins**로 스냅샷을 기록하고, 주기 flush
 * 기본값은 120초다(`docs/specs/save-policy.md` — "한 flush 주기 내 HP가 10번 바뀌어도 upsert 1회").
 * 쿨다운 1초 전투에서 초당 1회 마킹은 한 주기에 최대 120회지만 같은 키라 upsert 1회로 접힌다 —
 * **흡수된다. 마킹 호출 지점을 성공 경로 1회로 두고 조정하지 않는다.** 같은 문서의 호출 계약("라이브
 * 참조가 아니라 그 시점 스냅샷을 넘긴다")도 지킨다 — 이 핸들러는 병합해 만든 **새 문서**를 넘긴다
 * (study 핸들러와 같은 쪽). 관측 사실 하나를 남긴다: 기존 `ws/handlers/move.ts`는 `live.character`
 * 라이브 참조를 넘긴다. 이 토픽은 그 관례를 따르지 않는다.
 *
 * 반환:
 *   - 활성 투명을 풀었으면 성공·무적 게이트 거부 응답 맨 앞에 `world:unveiled`가 붙는다(#229).
 *   - 성공 → `[combat:attacked, character:stats]`. 대상이 죽었으면 `world:room`을 마지막에 덧붙인다
 *     (D14 — 이벤트 추가가 아니라 발생 지점 추가. 안 보내면 클라 방 목록에 죽은 몬스터가 남는다).
 *     상태 이벤트라 correlationId를 싣지 않는다(progress:trained 선례).
 *   - 무기를 떨어뜨렸으면 몬스터·사람 공격 모두 공격 결과와 `character:stats` 사이에 `inventory:updated`,
 *     `combat:weaponDropped`를 싣는다.
 *   - 공격자가 처치 임무를 받았으면 `character:stats` 바로 뒤, `world:room` 앞에 임무 이벤트를 싣는다. 다른
 *     사람이 받았으면 그 사람의 기여자 통지가 싣는다(monster-kill-quests 스펙 §3.4). 공격자 재조회가 실패해
 *     `error{internal}`로 끝나면 스탯과 함께 임무 이벤트도 빠진다(지금 조립에서는 닿지 않는다).
 *   - 대상이 죽어 경험치를 받은 기여자 중 **공격자를 뺀** 각자에게는 반환이 아니라 `sendToCharacter`로
 *     `character:stats`를 1건씩(임무를 받았으면 임무 이벤트를 이어) 보낸다(스펙 §3.5·G5). 문서는 사망 seam이 등록한 레지스트리의 최신 문서이고,
 *     미등록 id는 건너뛴다. 처치 직후(공격자 되쓰기 앞) 보내므로 공격자 재조회 실패(internal)와 무관하다. 수령자 id는 `initiateAttack` 직전 `begin()`~`finally` `end()`로 연 오프너 범위
 *     수집기에서 `end()` 전에 복사한다. 공격자는 위 반환 이벤트로만 받는다(중복 전송 없음).
 *   - 게이트를 통과한 공격마다(빗맞음 포함, D4) 공격자를 뺀 방 점유자에게 `sendToRoom`으로 `combat:observed`를
 *     1건 보내고(공격자 이름 미해석이면 생략), 대상이 죽었으면 이어서 `world:room`을 보낸다(스펙 §3.4, D5·D6).
 *     기여자 통지 뒤·공격자 재조회 앞에서 하위 단계별로 격리해 보내므로(D10) 공격자 재조회 실패(internal)와
 *     무관하게 방은 처치 사실을 안다. 게이트 거부는 관찰자에게 `combat:observed`·`world:room`을 보내지 않는다 —
 *     단, 대상 해석 뒤의 무적 게이트 거부는 은신 해제가 이미 일어났으므로 숨어 있던 공격자의 `revealed`
 *     (`world:presence`)는 나간다.
 *   - 사람 대상은 `attackPlayer.ts` 헤더의 반환 규칙을 따른다(생존 `[(world:unveiled), combat:pvpAttacked,
 *     character:stats]`, 사망 갈래는 전부 push하고 반환 없음).
 *   - 쿨다운·대상 미해석(자기·짧은 질의 포함)·무적 게이트·PvP 게이트 실패 → `error{rule_rejected, message}`
 *     (id 있으면 반향).
 *   - 지목 필드가 없거나 둘 다 있음(스키마 refine이 막아 라이브 도달 불가) → `error{bad_payload}`.
 *   - 라이브 미등록 actor·방 미해석·피해자 상태 미등록·되쓰기 직전 재조회 실패 → `error{internal}`(연결 격리).
 */
export function createAttackHandler(deps: AttackHandlerDeps): CommandHandler {
  return (
    command: ClientCommand,
    actor: ActorContext,
  ): ServerEvent | readonly ServerEvent[] | undefined => {
    // (1) defensive narrow — router는 combat:attack type에만 이 핸들러를 연결하므로 false 갈래는
    //     구조적으로 도달 불가한 방어선이다. 형제 핸들러(train·study)와 같은 관용구로 undefined를
    //     돌려준다 — `normalizeHandlerEvents`가 빈 배열로 정규화한다.
    if (command.type !== 'combat:attack') return undefined

    const prepared = prepareAttack(deps, command, actor)
    if ('type' in prepared) {
      if (prepared.type === 'error') {
        logRejected(deps, actor.characterId, prepared.code, prepared.message)
      }
      return prepared
    }
    const attack = registerAttack(deps, prepared)
    const { target } = prepared
    // 대상 종류 분기만 여기 둔다 — 사람 대상의 (9')~(12)는 `attackPlayer.ts`가 실행한다(스펙 §3.1).
    return target.kind === 'creature'
      ? executeAttack(deps, attack, target.creature)
      : executePlayerAttack(deps, attack, target)
  }
}

/** 확정된 공격 대상 — 몬스터 또는 사람. */
type PreparedTarget =
  { readonly kind: 'creature'; readonly creature: CreatureInstance } | PlayerTarget

/** 대상까지 확정된 공격 — 아직 은신·투명 해제와 전투상태 등록 전이다. */
interface PreparedAttack {
  readonly actor: ActorContext
  readonly command: AttackCommand
  readonly now: number
  readonly room: RoomNode
  readonly target: PreparedTarget
  readonly registered: PlayerCombatState | undefined
  readonly live: LiveCharacter
  readonly flags: string
  /** 사람 대상이면 (7')에서 읽은 피해자 등록 전투상태 — (7a) 매혹 목록 정리가 다시 조회하지 않고 쓴다. */
  readonly victimState?: PlayerCombatState
}

/** (2)~(7'') 사전 검사와 대상 해석(부작용 없음). 거부·조립 오류면 응답할 error 이벤트를 돌려준다. */
function prepareAttack(
  deps: AttackHandlerDeps,
  command: AttackCommand,
  actor: ActorContext,
): ServerEvent | PreparedAttack {
  // (2) 시각을 1회만 읽는다 — 쿨다운 비교·flags 만료·전투 컨텍스트가 같은 시점을 봐야 한다.
  const now = deps.now()

  // (3) 라이브 캐릭터 단일 출처 조회. 미등록 actor는 공격 불가 — internal로 격리한다.
  const live = deps.liveRegistry.get(actor.characterId)
  if (live === undefined) {
    return makeErrorEvent('internal', '캐릭터 라이브 상태를 찾을 수 없습니다', command.id)
  }

  // (4) 관찰자 P-flag를 1회 합성해 리졸버·조립기·실명 판정에 같은 스냅샷을 넘긴다(위 헤더 참조).
  const flags = composeCharacterFlags(live.character, now)

  // (5) 방 노드 해석. 세션 액터는 항상 방 안에 있으므로 미해석은 조립 오류다.
  const room = deps.resolveRoom(actor.characterId)
  if (room === undefined) {
    return makeErrorEvent('internal', '현재 방을 찾을 수 없습니다', command.id)
  }

  // (6) 쿨다운 게이트 — 등록 상태가 있고 아직 도래하지 않았으면 거부한다(D13). 미등록(첫 공격·
  //     세션 진입 직후)은 게이트가 없다. 이 갈래는 `initiateAttack`을 부르지 않는다.
  const registered = deps.combatRegistry.get(actor.characterId)
  if (registered !== undefined && now < registered.nextAttackAt) {
    return makeErrorEvent('rule_rejected', REJECT_MESSAGES.cooldown, command.id)
  }

  // (7) 대상 해석 — 이 단계만 지목 방식에 따라 갈라진다(D3). 앞의 게이트와 뒤의 판정은 공통이다.
  const resolved = resolveAttackTarget(deps, room, command, actor.characterId, flags)
  if (!resolved.ok) {
    return resolved.reason === 'bad-payload'
      ? makeErrorEvent('bad_payload', BAD_PAYLOAD_MESSAGE, command.id)
      : makeErrorEvent('rule_rejected', REJECT_MESSAGES[resolved.reason], command.id)
  }
  const base = { actor, command, now, room, registered, live, flags }
  if (resolved.kind === 'creature') {
    return { ...base, target: { kind: 'creature', creature: resolved.creature } }
  }
  return preparePlayerTarget(deps, base, resolved.victimId)
}

/** 사람 대상의 (7')~(7'') — 피해자 조회와 플레이어 매혹 거부(부작용 없음). */
function preparePlayerTarget(
  deps: AttackHandlerDeps,
  base: Omit<PreparedAttack, 'target' | 'victimState'>,
  victimId: string,
): ServerEvent | PreparedAttack {
  const { command, now, registered } = base
  // (7') 피해자 조회 — 읽기만 한다. 라이브·전투상태는 진입 래퍼가 짝으로 등록하므로 하나라도 없으면 불변식
  //      위반이다. 은신·쿨다운을 건드리기 전에 끊는다(부작용 없음, D6).
  const victim = deps.liveRegistry.get(victimId)
  const victimState = deps.combatRegistry.get(victimId)
  if (victim === undefined || victimState === undefined) {
    return makeErrorEvent('internal', TARGET_STATE_MISSING_MESSAGE, command.id)
  }
  // (7'') 플레이어 매혹 거부(D13, command5.c:121-125) — 공격자가 매혹 중이고 피해자가 공격자를 매혹했으면 은신
  //       해제(:130)·쿨다운 소모 앞에서 끊는다. 미등록 공격자(첫 공격)는 매혹 상태가 없어 거부되지 않는다.
  if (registered !== undefined && isPlayerCharmRefused(registered, victimState, now)) {
    const message = charmRefusedMessage(victim.character.name)
    return makeErrorEvent('rule_rejected', message, command.id)
  }
  const target: PlayerTarget = { kind: 'player', victimId, victim }
  return { ...base, target, victimState }
}

/** (7a)~(9) 매혹 목록 정리 → 은신·투명 해제 → 전투상태 등록 → 기본 쿨다운 소모. */
function registerAttack(deps: AttackHandlerDeps, target: PreparedAttack): RegisteredAttack {
  const { actor, live, flags, now, registered, victimState } = target
  // (7a) 거부되지 않은 사람 공격은 피해자 매혹 목록에서 공격자를 지운다(D13, command5.c:126-127 `del_charm_crt`).
  //      은신 해제(:130)·PvP 게이트(:176) 앞이라 게이트에 거부돼도 지워진다. 등록 상태 필드 재대입만 한다.
  if (victimState !== undefined) {
    victimState.charmedPlayers = removePlayerCharm(victimState.charmedPlayers, actor.characterId)
  }
  // (7b) 은신 해제(#247, command5.c:130) — 대상 해석 뒤·타이머 세팅 앞. undefined(미연결 등)면 명령을 끊지
  //      않고 조회한 엔트리로 폴백한다. 해제로 엔트리가 바뀌었으면 같은 `now`로 flags를 다시 합성해
  //      전투상태에 PHIDDN이 남지 않게 한다(바뀌지 않았으면 기존 스냅샷 그대로 — 합성 1회 유지).
  const stealthReleased = deps.releaseStealth(actor.characterId) ?? live
  // (7c) 투명 해제(#229, command5.c:131) — 은신 해제 바로 뒤. 활성 투명이었으면 응답 첫 자리에 `world:unveiled`를
  //      싣는다(방 점유자 몫은 헬퍼가 보냈다). 엔트리가 바뀌었으면 아래 재합성이 PINVIS도 함께 뺀다.
  const unveil = deps.releaseInvisibility(actor.characterId, 'attack')
  const current = unveil.live ?? stealthReleased
  const lead = unveiledLead(
    { characterId: actor.characterId, name: current.character.name },
    'attack',
    unveil.unveiled,
  )
  const combatFlags = current === live ? flags : composeCharacterFlags(current.character, now)

  // (8) 전투상태 재조립 + 교체 등록(D4) — 레벨업·장비 변경이 다음 공격에 자동 반영되고,
  //     진행 중 전투의 hp·mp·쿨다운만 등록 상태에서 이어받는다(carry). 미등록이면 carry 없이
  //     캐릭터 문서 값으로 시작한다.
  const carry = registered === undefined ? undefined : toCarry(registered)
  const state = assemblePlayerCombatState(current, combatFlags, carry)
  deps.combatRegistry.register(state)

  // (9) 쿨다운 베이스를 **오프너 앞에서** 소모한다 — 오라클 순서다(`command5.c:138`이 타이머를
  //     세팅하고 `:147` MUNKIL 게이트가 그 뒤에 온다). 즉 게이트에 막힌 공격도 1초(실명 6초)를
  //     먹는다. 뒤로 미루면 무적 몬스터 대상 공격이 공짜가 되어 이 명령의 유일한 유량 제한이
  //     사라진다 — 명령마다 장비 페어링·스탯 변환이 돌고 MMGONL/MENONL 경로는 적대 등록까지 간다.
  //     등록된 상태 객체를 in-place로 갱신한다(라이브 가변 필드 carve-out — combatTick:173 관용).
  const base = F_ISSET(combatFlags, PBLIND) ? ATTACK_COOLDOWN_BLIND : ATTACK_COOLDOWN_INTERVAL
  state.nextAttackAt = now + base

  return {
    actor,
    command: target.command,
    room: target.room,
    now,
    state,
    lead,
    attacker: { name: current.character.name, familyId: current.character.family?.id ?? 0 },
  }
}

/** (10)~(11) 오프너 실행 → 기여자·관찰자 통지 → 쿨다운 증분. */
function executeAttack(
  deps: AttackHandlerDeps,
  attack: RegisteredAttack,
  creature: CreatureInstance,
): ServerEvent | readonly ServerEvent[] {
  const { state, actor, command, room, now, lead } = attack
  // (10) 공격 판정 일체를 오프너에 위임한다. 원장은 이 몬스터 전용이어야 한다 — 단일 원장을 쓰면
  //     다른 몬스터에 준 데미지가 합산돼 사망 보상이 부풀려진다(creatureLedgers.ts 헤더).
  //     `withOpenerAwards`가 오프너 범위 수집기를 이 호출에만 켜고, 사망 seam 관찰자가 기록한 수령자를
  //     `end()` 전에 복사한다(`finally`라 게이트 거부·예외에도 수집기가 켜진 채 남지 않는다).
  const { value: result, ...awards } = withOpenerAwards(deps, () =>
    initiateAttack(toCombatant(state), toCombatant(creature), {
      rng: deps.rng,
      room,
      now,
      fireCreatureDeath: deps.fireCreatureDeath,
      firePlayerDeath: deps.firePlayerDeath,
      ledger: deps.ledgers.for(creature.instanceId),
      growWeaponProficiency: deps.growWeaponProficiency,
      dropWeapon: deps.dropWeapon,
    }),
  )
  if (!result.ok) {
    // 게이트 실패 — 문구는 게이트가 담당한다(여기서 다시 짓지 않는다). hp·경험치는 불변이고
    // 쿨다운은 (9)에서 **이미 소모됐다**(오라클 순서 — 위 참조).
    logRejected(deps, actor.characterId, 'rule_rejected', result.reason)
    return withLead(lead, makeErrorEvent('rule_rejected', result.reason, command.id))
  }

  logAttackResult(
    deps,
    attack,
    { id: creature.instanceId, name: creature.name, hp: creature.hpcur },
    result.outcome,
  )

  // 기여자 통지(G5) — 처치는 이미 확정됐고 기여자 경험치는 사망 seam이 등록했다. 공격자 되쓰기와 무관하므로
  // 아래 공격자 재조회 실패 갈래에 묶이지 않게 여기서 보낸다.
  notifyContributors(deps, awards, actor.characterId, now)

  // 관찰자 전송(스펙 §3.4 2단계) — 공격 확정·몬스터 제거 뒤, 공격자 재조회 **앞**이다(D10). 공격자 쪽
  // 실패가 방의 상태 갱신을 막으면 죽은 몬스터 잔존 버그가 되살아난다. 이 호출은 던지지 않는다.
  broadcastToObservers(deps, room, actor.characterId, {
    observed: (name) =>
      buildObservedEvent({ characterId: actor.characterId, name }, creature, result.outcome),
    killed: result.outcome.died,
    logFields: { attackerId: actor.characterId, targetInstanceId: creature.instanceId },
  })

  // (11) 게이트가 계산한 증분을 더한다 — 오라클도 PvP 분기에서 `interval += 3`으로 뒤에 더한다
  //      (`command5.c:201`). 몬스터 대상의 무적 게이트 증분은 0이라 이 갈래에서는 값이 바뀌지 않는다.
  //      +3이 실제로 더해지는 사람 대상 갈래는 `attackPlayer.ts`가 같은 규칙으로 더한다.
  state.nextAttackAt += result.cooldownIncrement

  const questEvents = killQuestEventsFor(awards.quests, actor.characterId)
  return finishAttack(deps, attack, creature, { outcome: result.outcome, questEvents })
}

/** 오프너의 결과 — 판정과 공격자 본인이 받은 처치 임무 이벤트. */
interface OpenerResult {
  readonly outcome: AttackOutcome
  readonly questEvents: readonly ServerEvent[]
}

/** (12) 공격자 재조회 → 되쓰기·마킹 → 응답. */
function finishAttack(
  deps: AttackHandlerDeps,
  attack: RegisteredAttack,
  creature: CreatureInstance,
  { outcome, questEvents }: OpenerResult,
): ServerEvent | readonly ServerEvent[] {
  const { actor, room, now, lead } = attack
  // 미등록은 이 토픽에 없는 상태이므로 조립 오류로 격리한다.
  const character = writeBackAttacker(deps, attack)
  if (character === undefined) return attackerMissing(attack)

  const events: ServerEvent[] = [
    // 투명 해제 문구는 공격 결과보다 먼저다(오라클 출력 순서).
    ...lead,
    // 판정 필드는 관찰자 통지와 같은 함수로 짓고, 공격자 본인 정보인 `fumble`과 체력 막대만 덧붙인다.
    // 몬스터의 사망 처리는 `hpcur`를 바꾸지 않으므로 여기서 읽어도 마지막 타격 직후의 값이다.
    {
      type: 'combat:attacked',
      ...judgementFields(creature, outcome),
      fumble: outcome.fumble,
      targetHealth: outcome.hit ? computeHpBar(creature.hpcur, creature.hpmax) : null,
    },
    ...weaponDropEvents(outcome),
    // 되쓰기 후 문서에서 변환한다 — 공격 시작 스냅샷을 쓰면 사망 보상 경험치가 한 박자 늦는다.
    characterStatsEvent(character, now),
    // 처치 임무 결과는 스탯 바로 뒤, 방 뷰 앞이다(monster-kill-quests 스펙 §3.4).
    ...questEvents,
  ]
  if (outcome.died) {
    // 사망 seam이 이미 방 creatures[]에서 제거한 뒤라, 이 변환에는 죽은 개체가 없다(D14).
    //
    // 이 방 뷰는 공격자 소켓에만 간다(핸들러 반환은 요청 소켓으로 나간다). 같은 방 다른 점유자는
    // 위 관찰자 전송 2b 단계에서 `sendToRoom`으로 받는다 — 공격자는 여기서만 받으므로 중복 전송이 없다.
    events.push({
      type: 'world:room',
      ...projectRoomView(room, deps, actor.characterId),
    })
  }
  return events
}
