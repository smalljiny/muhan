import type { RoomNode, ServerEvent } from 'shared'
import type { RoomViewSources } from '../../world/roomView.js'
import type { LiveCharacterRegistry } from '../../world/liveCharacterRegistry.js'
import type { MarkCharacterDirty } from '../../world/markCharacterDirty.js'
import type { RelocateDeps } from '../../world/tryMove.js'
import type { MarkObjectDirty } from '../../save/markObjectDirty.js'
import type { EntryLogger } from '../../world/entryLogger.js'
import type {
  RoomCreatureByIdResolver,
  RoomCreatureResolver,
  RoomPlayerByIdResolver,
  RoomPlayerResolver,
} from '../../world/roomTargetResolvers.js'
import type { CombatRegistry } from '../../combat/combatRegistry.js'
import type { CreatureLedgers } from '../../combat/creatureLedgers.js'
import type { CombatRng } from '../../combat/dice.js'
import type { FamilyWar } from '../../family/familyWar.js'
import type { DeathSeams } from '../assembleDeathSeams.js'
import type { TickAwardCollector } from '../tickAwardCollector.js'
import type { SendToRoom } from '../roomBroadcast.js'
import type { ReleaseStealth } from '../stealthRelease.js'
import type { PresenceBroadcaster } from '../presenceBroadcaster.js'
import type { ReleaseInvisibility } from '../invisibilityRelease.js'
import type { PvpAttackDeps } from '../pvpWiring.js'
import type { DropWeapon } from '../weaponDrop.js'
import type { GrowWeaponProficiency } from '../weaponGrowth.js'

/**
 * attack 핸들러 의존성 seam(전역 금지 — 인자 주입).
 *
 * 사망 seam 두 개(`fireCreatureDeath`·`firePlayerDeath`)는 시그니처를 다시 적지 않고 `DeathSeams`를
 * 확장해 받는다 — 사본을 두면 `ResolveContext`의 seam에 인자가 붙어도 타입 에러 없이 통과해(인자 적은
 * 함수는 인자 많은 함수 타입에 할당 가능) 새 인자를 조용히 무시하는 사본이 남는다.
 *
 * `liveRegistry`는 라이브 캐릭터 단일 출처로, 소비하는 메서드만 요구한다(최소 인터페이스). `list`는 정보 명령 누구·사용자검색이 접속자 전체를
 * 읽으려고 이 묶음에서 파생한 `InfoHandlerDeps`로 쓴다. `combatRegistry`는
 * 라이브 전투상태(hp·mp·쿨다운)의 단일 출처다. `resolveRoom`은 actor가 있는 방 노드 해석 seam이고,
 * `resolveRoomCreature`·`resolveRoomPlayer`는 방 스코프 대상 지목자다(질의 전처리·서수 규칙은 그들이 담당).
 * `resolveRoomCreatureById`는 `instanceId` 지목 경로의 몬스터 리졸버로, 이름 리졸버의 가시성 게이트에 더해
 * 숨은 몬스터(`MHIDDN`)를 거른다.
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
export interface AttackHandlerDeps extends DeathSeams, RoomViewSources {
  readonly liveRegistry: Pick<LiveCharacterRegistry, 'get' | 'register' | 'list'>
  readonly combatRegistry: Pick<CombatRegistry, 'get' | 'register'>
  readonly resolveRoom: (characterId: string) => RoomNode | undefined
  readonly resolveRoomCreature: RoomCreatureResolver
  readonly resolveRoomCreatureById: RoomCreatureByIdResolver
  readonly resolveRoomPlayer: RoomPlayerResolver
  readonly resolveRoomPlayerById: RoomPlayerByIdResolver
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
  readonly logger: Pick<EntryLogger, 'error' | 'debug'>
  /**
   * PvP 사망 통지 의존(pvp-gate-opening §3.7, D14) — 근접 공격이 사람을 죽였을 때 `notifyPlayerDeath`에만 쓴다.
   * 새 인스턴스가 아니라 이 묶음의 `liveRegistry`·`sendToCharacter`·`sendToRoom`과 기본 이동 묶음의 부활 방
   * 해석·리졸버·presence 방송 seam을 같은 참조로 싣는다(`createPvpAttackDeps`, #3). 사망 seam은 빠져 있고
   * 핸들러가 `firePvpDeath`를 처치자 id 클로저로 감싸 넘긴다. 시전·아이템 핸들러도 공격 주문 PvP 처치에서 쓴다.
   */
  readonly pvp: PvpAttackDeps
  /** 패거리 전쟁 상태 — 사람을 치는 판정이 지금 전쟁을 읽는다. 패거리 명령과 같은 인스턴스다(#3). 없으면 전쟁이 없다. */
  readonly familyWar?: FamilyWar
  /** 몬스터를 무기로 맞힌 타격의 숙련 성장 확정(`ws/weaponGrowth.ts`). 오프너 문맥에 그대로 싣는다. */
  readonly growWeaponProficiency?: GrowWeaponProficiency
  /** 공격자가 떨어뜨린 무기의 착용 해제(`ws/weaponDrop.ts`). 몬스터·사람 공격 문맥에 그대로 싣는다. */
  readonly dropWeapon?: DropWeapon
}

/** 주문이 월드를 바꿀 때 쓰는 묶음(축지법·저주해소) — wiring이 가진 기존 인스턴스의 참조만 싣는다(#3). */
export interface SpellWorldDeps {
  /** 방 재배치 방송·훅 — 이동 묶음의 `tryMoveDeps`와 같은 참조다. */
  readonly relocate: RelocateDeps
  /** 월드 그래프의 방 전부 — 부를 때마다 새로 순회한다. */
  readonly rooms: () => Iterable<RoomNode>
  /** 바뀐 물건 문서 저장 표시 — 아이템 명령 묶음의 `markObjectDirty`와 같은 참조다. */
  readonly markObjectDirty: MarkObjectDirty
}

/**
 * cast 핸들러 의존성 seam — attack 핸들러와 **같은 seam 집합**에 벽시계와 주문 월드 묶음을 더한다(스펙 §3.3 조립:
 * `castWiring`이 `attackDeps`의 사망 seam·원장·오프너 수집기·전투 레지스트리·방 송신기·리졸버를 그대로
 * 재사용한다). 공통 부분을 교차 타입으로 두어 두 핸들러의 seam 계약이 갈라지지 않게 한다. 각 seam의
 * 불변식(같은 인스턴스 공유·던지지 않는 송신기 등)은 `AttackHandlerDeps` JSDoc이 단일 출처다.
 */
export type CastHandlerDeps = AttackHandlerDeps & {
  /**
   * epoch 초 벽시계 — 일일 판정(완치 일일 제한, #232) 전용이다. 대기시간·플래그는 부팅 기준 단조 틱
   * `now`를 쓴다. 두 시계를 섞지 않는다(D8).
   */
  readonly wallClockSec: () => number
  /** 주문의 이동·방 목록·물건 저장 표시 묶음. */
  readonly spellWorld: SpellWorldDeps
}
