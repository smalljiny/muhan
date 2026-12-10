import type { Character, ClientCommand, CreatureInstance, RoomNode, ServerEvent } from 'shared'
import type { CommandHandler } from '../router.js'
import type { ActorContext } from '../actorContext.js'
import type { LiveCharacterRegistry } from '../../world/liveCharacterRegistry.js'
import type { MarkCharacterDirty } from '../../world/markCharacterDirty.js'
import type { EntryLogger } from '../../world/liveCharacterEntry.js'
import type {
  ResolveCharacterName,
  RoomCreatureByIdResolver,
  RoomCreatureResolver,
  RoomPlayerByIdResolver,
  RoomPlayerResolver,
} from '../../world/roomTargetResolvers.js'
import { projectRoomView } from '../../world/roomView.js'
import type { ResolveActorFlags } from '../../world/occupantVisibility.js'
import { F_ISSET, PBLIND } from '../../world/hexFlags.js'
import { composeCharacterFlags } from '../../character/flags.js'
import type { CombatRegistry } from '../../combat/combatRegistry.js'
import type { CreatureLedgers } from '../../combat/creatureLedgers.js'
import type { CombatRng } from '../../combat/dice.js'
import type { AttackDescriptor } from '../../combat/resolveAttack.js'
import { ATTACK_COOLDOWN_BLIND, ATTACK_COOLDOWN_INTERVAL } from '../../combat/constants.js'
import { assemblePlayerCombatState, toCarry } from '../../combat/assemblePlayerCombatState.js'
import { applyVitals } from '../../combat/applyVitals.js'
import { toCombatant } from '../../combat/combatant.js'
import { initiateAttack } from '../../combat/initiateAttack.js'
import type { DeathSeams } from '../assembleDeathSeams.js'
import type { TickAwardCollector } from '../tickAwardCollector.js'
import { PLAYER_TARGET_REJECT } from '../../combat/pvp.js'
import { characterStatsEvent } from '../characterStatsEvent.js'
import { notifyContributors } from '../notifyContributors.js'
import { BAD_PAYLOAD_MESSAGE, makeErrorEvent } from '../serverEvent.js'
import type { SendToRoom } from '../roomBroadcast.js'
import { broadcastToObservers } from '../observerBroadcast.js'
import { withOpenerAwards } from '../withOpenerAwards.js'
import { toRoomTargetSelector } from '../targetSelector.js'
import type { ReleaseStealth } from '../stealthRelease.js'
import type { PresenceBroadcaster } from '../presenceBroadcaster.js'
import { unveiledLead, withLead, type ReleaseInvisibility } from '../invisibilityRelease.js'

/**
 * attack 핸들러 의존성 seam(전역 금지 — 인자 주입).
 *
 * 사망 seam 두 개(`fireCreatureDeath`·`firePlayerDeath`)는 시그니처를 다시 적지 않고 `DeathSeams`를
 * 확장해 받는다 — 사본을 두면 `ResolveContext`의 seam에 인자가 붙어도 타입 에러 없이 통과해(인자 적은
 * 함수는 인자 많은 함수 타입에 할당 가능) 새 인자를 조용히 무시하는 사본이 남는다.
 *
 * `liveRegistry`는 라이브 캐릭터 단일 출처로, 소비하는 두 메서드만 요구한다(최소 인터페이스). `combatRegistry`는
 * 라이브 전투상태(hp·mp·쿨다운)의 단일 출처다. `resolveRoom`은 actor가 있는 방 노드 해석 seam이고,
 * `resolveRoomCreature`·`resolveRoomPlayer`는 방 스코프 대상 지목자다(질의 전처리·서수 규칙은 그들이 담당).
 * `resolveRoomCreatureById`는 `instanceId` 지목 경로의 몬스터 리졸버로, 이름 리졸버와 같은 가시성 게이트를 탄다.
 * `resolveRoomPlayerById`는 `characterId` 지목 경로의 사람 리졸버로, 근접 공격은 쓰지 않고 시전 핸들러
 * (`CastHandlerDeps` = 이 seam 집합)가 쓴다. wiring이 `resolveCharacterName`으로 1회 만든 인스턴스다(불변식 #3).
 * `resolveCharacterName`은 방 뷰 변환과 플레이어 해석이 **같은 인스턴스**를 공유해야 한다
 * (liveWorldWiring 불변식 #3). `now`는 현재 절대 틱 seam으로 `worldClock.currentTick()` 도메인이며,
 * 쿨다운 상수 단위(초)와 1Hz 틱이 일치한다. `rng`는 굴림 seam으로 프로덕션 연결이 `defaultCombatRng`를
 * 꽂는다(전투 모듈은 순수 함수로 남는다). `ledgers`는 몬스터별 데미지 원장 라우터로, 사망 seam에 준 것과
 * **같은 인스턴스**여야 보상이 0이 되지 않는다. `markCharacterDirty`는 write-behind 영속화 seam이다.
 *
 * `openerAwards`는 오프너 범위 경험치 수령자 수집기(`ws/tickAwardCollector.ts`의 **오프너 인스턴스**)로,
 * 사망 seam 관찰자가 tick 인스턴스와 함께 fan-out으로 기록하는 대상이다 — tick 인스턴스와 공유하면 안 된다
 * (`begin()`이 집합을 비우므로 두 범위가 같은 가변 집합에 결합한다). `sendToCharacter`는 기여자 통지 전송
 * seam으로, wiring의 presence 방송기·라운드 통지기와 **같은 참조**다. **throw하지 않아야 한다**(프로덕션은
 * `safeSend` 기반이라 전송 실패를 삼킨다) — 핸들러는 통지 루프를 격리하지 않으므로, throw하면 남은 기여자
 * 통지와 공격자 되쓰기가 끊긴다.
 *
 * `sendToRoom`은 관찰자 전송(`combat:observed`·사망 `world:room`) seam으로, wiring이 presence 방송기·라운드
 * 통지기에 준 것과 **같은 인스턴스**다(같은 `sendToCharacter` 참조로 1회 생성). 송신기는 수신자별 실패를
 * 삼키고 **던지지 않는다**. `logger`는 관찰자 전송 하위 단계(2a·2b)를 격리할 때 남기는 error 로거로, wiring의
 * 묶음 logger를 그대로 받는다. 핸들러는 이를 `safeLogError`로 감싸 로깅 실패도 삼킨다.
 */
export interface AttackHandlerDeps extends DeathSeams {
  readonly liveRegistry: Pick<LiveCharacterRegistry, 'get' | 'register'>
  readonly combatRegistry: Pick<CombatRegistry, 'get' | 'register'>
  readonly resolveRoom: (characterId: string) => RoomNode | undefined
  readonly resolveRoomCreature: RoomCreatureResolver
  readonly resolveRoomCreatureById: RoomCreatureByIdResolver
  readonly resolveRoomPlayer: RoomPlayerResolver
  readonly resolveRoomPlayerById: RoomPlayerByIdResolver
  readonly resolveCharacterName: ResolveCharacterName
  /** 방 뷰 점유자 은신·투명 판정용 캐릭터 flags 리졸버(PHIDDN·PINVIS·관찰자 PDINVI) — 본인 사망 방 뷰·관찰자 2b가 관찰자 기준으로 투영한다(#247). */
  readonly resolveActorFlags: ResolveActorFlags
  readonly now: () => number
  readonly rng: CombatRng
  readonly ledgers: CreatureLedgers
  readonly markCharacterDirty: MarkCharacterDirty
  readonly openerAwards: Pick<TickAwardCollector, 'begin' | 'end' | 'current'>
  readonly sendToCharacter: (characterId: string, event: ServerEvent) => void
  readonly sendToRoom: SendToRoom
  /**
   * 은신 해제 헬퍼(#247) — 대상 해석 통과 뒤 전투상태 조립 전에 공격자의 은신을 푼다. 다른 해제 지점과 같은
   * 참조다(#3). 시전 핸들러는 `createCastDeps` spread로 같은 참조를 받는다.
   */
  readonly releaseStealth: ReleaseStealth
  /**
   * 투명 해제 헬퍼(#229) — 은신 해제 바로 뒤에 공격자의 투명을 푼다(cause `'attack'`). 시전 핸들러는 같은 참조로
   * 공격 주문·디버프 4종의 해제를 한다. 다른 해제 지점과 같은 참조다(#3).
   */
  readonly releaseInvisibility: ReleaseInvisibility
  /**
   * presence 방송기(#229) — 근접 공격은 쓰지 않고, 시전 핸들러의 버프 경로가 은둔법 적용 뒤 대상의 `concealed`를
   * 투명을 못 보는 관찰자에게 보낼 때 쓴다. wiring의 진입·이동·은신 경로와 같은 인스턴스다(#3).
   */
  readonly presence: Pick<PresenceBroadcaster, 'broadcastVisibility'>
  readonly logger: Pick<EntryLogger, 'error'>
}

/**
 * 거부 사유의 사람용 한국어 message — 이 핸들러가 직접 짓는 거부 2종이다(무적·PvP 게이트 문구는
 * `combat/pvp.ts`가 담당하고 `initiateAttack`이 `reason`으로 돌려주므로 여기서 다시 짓지 않는다).
 *
 * `Record`가 누락을 컴파일에서 막는다(train·study 핸들러 선례).
 */
const REJECT_MESSAGES: Record<'cooldown' | 'player-target' | 'not-found', string> = {
  // 쿨다운 미도래(D13 — 대기열 없이 즉시 거부).
  //
  // ⚠ **의도된 divergence** — 오라클은 이 게이트에서 메시지 없이 조용히 드롭한다
  // (`command5.c:119` `if(t < i) return(0);`). telnet에서는 무응답이 곧 "아직 안 됐다"는 신호였지만,
  // 구조화 프로토콜에서는 클라이언트가 보낸 명령에 아무 응답도 오지 않는 것과 구분되지 않는다
  // (프레임 유실인지 규칙 거부인지 알 수 없다). 그래서 문구를 새로 짓고 error 이벤트로 답한다.
  cooldown: '아직 공격할 준비가 되지 않았습니다',
  // PvP 범위 밖(D5) — 사람이 지목되면 `checkPvpGate`에 닿기 전에 여기서 끊는다.
  'player-target': PLAYER_TARGET_REJECT,
  // 몬스터·플레이어 2단 탐색이 모두 빈손일 때(오라클 command5.c:71,76 순서). id 지목이 미해석일 때도 같다.
  'not-found': '그런 것이 여기에 없습니다',
}

type AttackCommand = Extract<ClientCommand, { type: 'combat:attack' }>

/** 대상 해석 결과 — 몬스터를 찾았거나, 거부 사유. */
type TargetResolution =
  | { readonly ok: true; readonly creature: CreatureInstance }
  | { readonly ok: false; readonly reason: 'player-target' | 'not-found' | 'bad-payload' }

/**
 * 공격 대상 해석(핸들러 7단계).
 *
 * - `instance` → `resolveRoomCreatureById`만 부른다. 미해석이면 `not-found` — id는 몬스터 지목이므로
 *   플레이어 해석으로 넘어가지 않는다(점유자 id를 보내도 `player-target`이 되지 않는다).
 * - `name` → 2단 — 몬스터 **먼저**, 못 찾으면 플레이어(오라클 command5.c:71,76 순서). `ordinal` 미지정은
 *   리졸버 기본값 1로 떨어진다(와이어 스키마가 하한 1을 강제).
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
    return creature === undefined ? { ok: false, reason: 'not-found' } : { ok: true, creature }
  }
  const creature = deps.resolveRoomCreature(room, selector.query, flags, selector.ordinal)
  if (creature !== undefined) return { ok: true, creature }
  // 공격자에게 투명한 사람은 후보가 아니다(스펙 §3.9 행 4) — 몬스터·사람 모두 없으면 not-found.
  const viewer = { characterId: attackerId, flags }
  const playerId = deps.resolveRoomPlayer(room, selector.query, viewer, selector.ordinal)
  return { ok: false, reason: playerId === undefined ? 'not-found' : 'player-target' }
}

/** 와이어 `combat:attacked.attacks` 원소 — 스키마에서 파생한다(형태를 손으로 다시 적지 않는다). */
type WireAttack = Extract<ServerEvent, { type: 'combat:attacked' }>['attacks'][number]

/**
 * `AttackDescriptor`(7필드) → 와이어 원소(6필드). `specialAttack`은 와이어 계약에 없다(D11 — #99 담당).
 *
 * 반환 타입을 명시하는 것이 load-bearing이다. 추론에 맡기면 이 함수가 무엇을 내보내는지 **여기서는**
 * 아무도 검사하지 않고, `serverEventSchema`가 strict라 필드가 하나 새는 순간 런타임에 프레임 전체가
 * 거부된다(예외 없이 이벤트가 사라지는 형태). 명시하면 그 드리프트가 이 줄에서 컴파일 에러가 된다.
 *
 * 다만 이 방어는 **required 필드**만 잡는다 — `AttackDescriptor`에 optional 필드가 붙으면 rest
 * 구조분해가 그것을 실어 보내도 타입은 통과한다. 그 갈래의 실질 방어는 `attack.test.ts`의
 * `Object.keys(attack).sort()` 완전 일치 단언이다.
 */
function toWireAttack(descriptor: AttackDescriptor): WireAttack {
  const { specialAttack: _specialAttack, ...wire } = descriptor
  return wire
}

/** 와이어 `combat:observed` — 스키마에서 파생한다. */
type ObservedEvent = Extract<ServerEvent, { type: 'combat:observed' }>

/** 게이트를 통과한 공격의 판정 결과(`initiateAttack` 성공 갈래). */
type AttackOutcome = Extract<ReturnType<typeof initiateAttack>, { ok: true }>['outcome']

/** 지목된 몬스터 중 와이어에 싣는 식별 필드. */
type AttackTarget = { readonly instanceId: string; readonly name: string }

/**
 * 반환 `combat:attacked`와 관찰자 `combat:observed`가 공유하는 판정 필드(스펙 §3.3). 두 이벤트를 이 함수
 * 하나로 지어 필드 드리프트를 구조로 막는다. 공격자 본인 정보인 top-level `fumble`은 여기 없다 — 반환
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
 * 무적 게이트에 막혀도 풀리고, 쿨다운·대상 미해석·사람 지목 거부는 풀지 않는다.
 * known divergence(사람 지목): 원본은 사람 대상도 `attack_crt`에 들어가 PvP 거부(:181~) **전에** :130에서
 * 은신을 푼다. 포트는 아래 D5 일괄 거부가 (7) 대상 해석 단계에서 먼저 끊으므로 은신이 유지된다. #248에서
 * PvP 게이트를 연결할 때 해제 위치를 그 게이트 앞으로 옮긴다. 해제는 관찰자 통지
 * (`combat:observed`)보다 앞이라 숨은 채로 공격자 이름이 방에 나가지 않는다. 이후 단계(조립·되쓰기)는 해제
 * 헬퍼가 돌려준 엔트리를 쓴다 — 옛 `live`로 되쓰면 hidden이 되살아난다.
 *
 * ## 투명 해제 (#229, 스펙 §3.8)
 * 오라클 `attack_crt`는 :130 `F_CLR(PHIDDN)` 바로 다음 :131에서 PINVIS를 풀고 본인·방에 해제 문구를 낸다. 포트도
 * (7b) 은신 해제 바로 뒤에 `releaseInvisibility(id, 'attack')`을 부른다 — 쿨다운·대상 미해석·사람 지목 거부는
 * 풀지 않고, 무적 게이트 거부는 푼다. 활성 투명이었으면 응답(성공·무적 거부) 첫 자리에 `world:unveiled`를 싣고,
 * 방 점유자 몫과 `revealed`는 헬퍼가 보낸다. 해제는 조립 앞이라 전투상태 flags에 PINVIS가 남지 않고, 관찰자
 * 통지(`combat:observed`)는 해제 뒤라 투명을 못 보던 관찰자도 받는다.
 *
 * ## ★ 공격 뒤 라이브 엔트리를 **다시 읽는다** (이 순서가 load-bearing이다)
 * `initiateAttack`은 대상이 죽으면 그 안에서 사망 seam을 실행하고, 그 seam은 기여자 경험치를 올린
 * **새 `LiveCharacter`를 `liveRegistry.register`한다**(`ws/assembleDeathSeams.ts` 헤더 경고). 따라서
 * 공격 시작 시점에 읽어 둔 `live` 참조로 hp·mp를 되쓰면 방금 오른 경험치가 조용히 사라진다 —
 * 예외도 로그도 없이 "몬스터를 잡았는데 경험치가 안 오른다"로만 드러난다. 되쓰기 직전에 레지스트리를
 * 다시 읽어 그 최신 문서에 hp·mp만 얹고, `character:stats`도 **그 문서에서** 변환한다.
 *
 * ## 사람 대상은 PvP 게이트에 닿기 전에 거부한다 (D5)
 * `checkPvpGate`가 읽는 `PCHAOS`·`PFAMIL`은 영속 필드(`chaos`·`family`)에서 `composeCharacterFlags`로
 * 합성되지만, 그 필드를 켜는 명령이 아직 없어 연결하면 동의 관문이 사실상 항상 거부된다. 그래서 켜는
 * 명령이 생길 때까지 D5 일괄 거부를 유지한다(#248). 사람이 지목되면 `initiateAttack`을 아예 부르지 않는다. 자기 자신 지목·짧은 질의
 * 게이트는 따로 두지 않는다 — 자기 지목은 이 플레이어 거부 분기로 떨어진다.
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
 *   - 성공 → `[combat:attacked, character:stats]`. 대상이 죽었으면 `world:room`을 세 번째로 덧붙인다
 *     (D14 — 이벤트 추가가 아니라 발생 지점 추가. 안 보내면 클라 방 목록에 죽은 몬스터가 남는다).
 *     셋 다 상태 이벤트라 correlationId를 싣지 않는다(progress:trained 선례).
 *   - 대상이 죽어 경험치를 받은 기여자 중 **공격자를 뺀** 각자에게는 반환이 아니라 `sendToCharacter`로
 *     `character:stats`를 1건씩 보낸다(스펙 §3.5·G5). 문서는 사망 seam이 등록한 레지스트리의 최신 문서이고,
 *     미등록 id는 건너뛴다. 처치 직후(공격자 되쓰기 앞) 보내므로 공격자 재조회 실패(internal)와 무관하다. 수령자 id는 `initiateAttack` 직전 `begin()`~`finally` `end()`로 연 오프너 범위
 *     수집기에서 `end()` 전에 복사한다. 공격자는 위 반환 이벤트로만 받는다(중복 전송 없음).
 *   - 게이트를 통과한 공격마다(빗맞음 포함, D4) 공격자를 뺀 방 점유자에게 `sendToRoom`으로 `combat:observed`를
 *     1건 보내고(공격자 이름 미해석이면 생략), 대상이 죽었으면 이어서 `world:room`을 보낸다(스펙 §3.4, D5·D6).
 *     기여자 통지 뒤·공격자 재조회 앞에서 하위 단계별로 격리해 보내므로(D10) 공격자 재조회 실패(internal)와
 *     무관하게 방은 처치 사실을 안다. 게이트 거부는 관찰자에게 `combat:observed`·`world:room`을 보내지 않는다 —
 *     단, 대상 해석 뒤의 무적 게이트 거부는 은신 해제가 이미 일어났으므로 숨어 있던 공격자의 `revealed`
 *     (`world:presence`)는 나간다.
 *   - 쿨다운·대상 미해석·사람 지목·무적 게이트 실패 → `error{rule_rejected, message}`(id 있으면 반향).
 *   - 지목 필드가 없거나 둘 다 있음(스키마 refine이 막아 라이브 도달 불가) → `error{bad_payload}`.
 *   - 라이브 미등록 actor·방 미해석·되쓰기 직전 재조회 실패 → `error{internal}`(연결 격리).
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
    const { creature } = resolved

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

    // (10) 공격 판정 일체를 오프너에 위임한다. 원장은 이 몬스터 전용이어야 한다 — 단일 원장을 쓰면
    //     다른 몬스터에 준 데미지가 합산돼 사망 보상이 부풀려진다(creatureLedgers.ts 헤더).
    //     `withOpenerAwards`가 오프너 범위 수집기를 이 호출에만 켜고, 사망 seam 관찰자가 기록한 수령자를
    //     `end()` 전에 복사한다(`finally`라 게이트 거부·예외에도 수집기가 켜진 채 남지 않는다).
    const { value: result, awardedIds } = withOpenerAwards(deps, () =>
      initiateAttack(toCombatant(state), toCombatant(creature), {
        rng: deps.rng,
        room,
        now,
        fireCreatureDeath: deps.fireCreatureDeath,
        firePlayerDeath: deps.firePlayerDeath,
        ledger: deps.ledgers.for(creature.instanceId),
      }),
    )
    if (!result.ok) {
      // 게이트 실패 — 문구는 게이트가 담당한다(여기서 다시 짓지 않는다). hp·경험치는 불변이고
      // 쿨다운은 (9)에서 **이미 소모됐다**(오라클 순서 — 위 참조).
      return withLead(lead, makeErrorEvent('rule_rejected', result.reason, command.id))
    }

    // 기여자 통지(G5) — 처치는 이미 확정됐고 기여자 경험치는 사망 seam이 등록했다. 공격자 되쓰기와 무관하므로
    // 아래 공격자 재조회 실패 갈래에 묶이지 않게 여기서 보낸다.
    notifyContributors(deps, awardedIds, actor.characterId, now)

    // 관찰자 전송(스펙 §3.4 2단계) — 공격 확정·몬스터 제거 뒤, 공격자 재조회 **앞**이다(D10). 공격자 쪽
    // 실패가 방의 상태 갱신을 막으면 죽은 몬스터 잔존 버그가 되살아난다. 이 호출은 던지지 않는다.
    broadcastToObservers(deps, room, actor.characterId, {
      observed: (name) =>
        buildObservedEvent({ characterId: actor.characterId, name }, creature, result.outcome),
      killed: result.outcome.died,
      logFields: { attackerId: actor.characterId, targetInstanceId: creature.instanceId },
    })

    // (11) 게이트가 계산한 증분을 더한다 — 오라클도 PvP 분기에서 `interval += 3`으로 뒤에 더한다
    //      (`command5.c:201`). 증분이 0이 아닌 경로는 `checkPvpGate`(+3) 하나뿐인데 D5가 사람 대상을
    //      그 앞에서 거부하므로 이 토픽에서는 항상 0이다. 그래도 항을 남긴다 — PvP가 연결되는 시점에
    //      이 자리가 이미 맞아 있어야 한다.
    state.nextAttackAt += result.cooldownIncrement

    // (12) ★ 되쓰기 직전 재조회 — 공격 도중 사망 seam이 엔트리를 교체했을 수 있다(위 헤더 참조).
    //      미등록은 이 토픽에 없는 상태이므로 조립 오류로 격리한다.
    const relive = deps.liveRegistry.get(actor.characterId)
    if (relive === undefined) {
      // 투명 해제는 이미 일어났다 — 해제 문구 선두를 유지한다(castDebuff와 같은 순서).
      return withLead(
        lead,
        makeErrorEvent('internal', '캐릭터 라이브 상태를 찾을 수 없습니다', command.id),
      )
    }
    // 최신 문서에 hp·mp만 얹는다. `{ ...relive }`로 나머지(인벤토리)를 그대로 옮긴다 — 새 엔트리를
    // 통째로 지으면 진입에서 1회 로드한 인벤이 조용히 사라지고 되돌릴 경로가 없다.
    // 하한 0 클램프의 근거는 `combat/applyVitals.ts`가 단독 담당한다(되쓰기 지점이 둘이다).
    const character: Character = applyVitals(relive.character, state)
    deps.liveRegistry.register({ ...relive, character })
    deps.markCharacterDirty(actor.characterId, character)

    const { outcome } = result
    const events: ServerEvent[] = [
      // 투명 해제 문구는 공격 결과보다 먼저다(오라클 출력 순서).
      ...lead,
      // 판정 필드는 관찰자 통지와 같은 함수로 짓고, 공격자 본인 정보인 `fumble`만 덧붙인다.
      { type: 'combat:attacked', ...judgementFields(creature, outcome), fumble: outcome.fumble },
      // 되쓰기 후 문서에서 변환한다 — 공격 시작 스냅샷을 쓰면 사망 보상 경험치가 한 박자 늦는다.
      characterStatsEvent(character, now),
    ]
    if (outcome.died) {
      // 사망 seam이 이미 방 creatures[]에서 제거한 뒤라, 이 변환에는 죽은 개체가 없다(D14).
      //
      // 이 방 뷰는 공격자 소켓에만 간다(핸들러 반환은 요청 소켓으로 나간다). 같은 방 다른 점유자는
      // 위 관찰자 전송 2b 단계에서 `sendToRoom`으로 받는다 — 공격자는 여기서만 받으므로 중복 전송이 없다.
      events.push({
        type: 'world:room',
        ...projectRoomView(room, deps.resolveCharacterName, {
          observerId: actor.characterId,
          resolveActorFlags: deps.resolveActorFlags,
        }),
      })
    }
    return events
  }
}
