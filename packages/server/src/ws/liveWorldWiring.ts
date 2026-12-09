import type { Character, ObjectInstance, RoomNode, ServerEvent } from 'shared'
import {
  createLiveCharacterEntry,
  type EntryLogger,
  type LiveCharacterEntry,
} from '../world/liveCharacterEntry.js'
import type { LiveCharacter, LiveCharacterRegistry } from '../world/liveCharacterRegistry.js'
import type { InstanceIdAllocator, SpawnTemplateIndex } from '../world/spawn.js'
import type { CreatureRng } from '../world/creatureFactory.js'
import { composeCharacterFlags } from '../character/flags.js'
import { shiftCharacterTimers } from '../character/timerShift.js'
import { assemblePlayerCombatState, toCarry } from '../combat/assemblePlayerCombatState.js'
import { createCombatRegistry, type CombatRegistry } from '../combat/combatRegistry.js'
import { createCreatureLedgers, type CreatureLedgers } from '../combat/creatureLedgers.js'
import { defaultCombatRng } from '../combat/dice.js'
import { createCombatTick } from '../combat/combatTick.js'
import { crtSpell } from '../magic/crtSpell.js'
import type { OnCombatTick, OnCreatureRemoved } from '../world/creatureTick.js'
import type { HealthPulseHandler } from '../world/healthPulseBinding.js'
import type { OnRoomChanged } from '../world/roomChangedBinding.js'
import { F_ISSET, PHIDDN } from '../world/hexFlags.js'
import type { IsOccupantHidden } from '../world/roomView.js'
import {
  CHARACTERS_COLLECTION,
  createMarkCharacterDirty,
  type MarkCharacterDirty,
} from '../world/markCharacterDirty.js'
import {
  createRoomPlayerByIdResolver,
  createRoomPlayerResolver,
  resolveRoomCreature,
  resolveRoomCreatureById,
  type RoomCreatureResolver,
  type RoomPlayerByIdResolver,
  type RoomPlayerResolver,
} from '../world/roomTargetResolvers.js'
import { type MoveActor, type TryMoveDeps } from '../world/tryMove.js'
import { ObjectId } from 'mongodb'
import { createMarkObjectDeleted, type RawMarkDirty } from '../save/markObjectDeleted.js'
import { createMarkObjectDirty } from '../save/markObjectDirty.js'
import type { MoveHandlerDeps } from './handlers/move.js'
import type { TrainHandlerDeps } from './handlers/train.js'
import type { StudyHandlerDeps } from './handlers/study.js'
import { safeLogError } from './isolate.js'
import { createPresenceBroadcaster } from './presenceBroadcaster.js'
import { createStealthRelease, type ReleaseStealth } from './stealthRelease.js'
import { createRoomBroadcast } from './roomBroadcast.js'
import { createRoomChangedNotifier } from './roomChangedNotifier.js'
import {
  createCreatureRemovedHandler,
  createReleaseEnmityCleanup,
} from './enmityLifecycleWiring.js'
import { reportInventoryIntegrity } from './inventoryIntegrityLog.js'
import { createLiveSessionLifecycleAdapter } from './liveSessionLifecycleAdapter.js'
import { assembleDeathSeams, type DeathSeams } from './assembleDeathSeams.js'
import { createTickAwardCollector, type TickAwardCollector } from './tickAwardCollector.js'
import { createCombatRoundNotifier, type CombatRoundNotifierDeps } from './combatRoundNotifier.js'
import { createAggroNotifier } from './aggroNotifier.js'
import { createStatusGrant } from './statusGrant.js'
import { createHealthPulseHandler, type HealthPulseWiringDeps } from './healthPulseWiring.js'
import type { AttackHandlerDeps } from './handlers/attack.js'
import type { CastHandlerDeps } from './handlers/cast.js'
import type { FleeHandlerDeps } from './handlers/flee.js'
import type { HideHandlerDeps } from './handlers/hide.js'
import { createHideCooldowns } from './hideCooldowns.js'
import { createStealthRng } from '../world/worldRng.js'
import { createCastDeps } from './castWiring.js'
import { createFleeDeps } from './fleeWiring.js'
import type { GetHandlerDeps } from './handlers/get.js'
import type { InventoryHandlerDeps } from './handlers/inventory.js'
import type { LiveWorldBinding } from './liveWorldBinding.js'
import type { SessionLifecyclePort } from './sessionLifecyclePort.js'

/**
 * 라이브 월드 조립 팩토리(Story 7) — index.ts가 넘기는 라이브 월드 의존 묶음을 진입 seam(liveWorldBinding)·
 * 이동 seam(moveDeps)·연마 seam(trainDeps)·학습 seam(studyDeps)·세션 수명 어댑터(lifecyclePort)·
 * 방 리졸버(resolveRoom)로 파생한다.
 *
 * index.ts boot는 커버리지 제외 연결 코드라, 이 파생 로직을 테스트 가능한 순수 팩토리로 추출하고 index.ts는
 * 묶음 조립·전달만 남긴다(worldRuntime.ts 관례 미러). 팩토리는 소켓·safeSend를 직접 만지지 않아
 * fake 없이 단위 테스트된다 — 소켓 역참조는 `createSendToCharacter` 하나에 격리하고, 팩토리는 그 결과인
 * `sendToCharacter`(characterId → 이벤트 전송)만 선택 인자(`LiveWorldTransport`)로 받는다.
 *
 * presence 방송기(`createPresenceBroadcaster`)는 1회 생성해 진입 코어(진입 `entered`·종료 `exited`)와
 * 이동 seam(`moved-out`·`moved-in`)에 같은 참조를 넣는다 — 경로마다 방송기를 따로 만들면 이름·플래그
 * 해석이나 전송 대상이 경로별로 갈릴 수 있다.
 *
 * 단일 공유 불변식(#3): entry(진입 코어)·liveRegistry는 hydrate/place(liveWorldBinding)·이동(moveDeps)·
 * 종료 정리(lifecyclePort.release)·발화자 방 해석(resolveRoom)이 **동일 인스턴스**를 배후에 둬야 상태가
 * 분기하지 않는다. 팩토리가 entry를 1회 생성해 네 소비자에 같은 참조를 전달한다. 같은 이유로 점유자 이름
 * 리졸버(resolveCharacterName)도 1회 생성해 진입·이동 두 world:room 생산자가 같은 참조를 공유한다. 점유자 은신
 * 판정(isOccupantHidden, #247)도 1회 생성해 모든 world:room 생산자(진입·이동·도망·공격·시전·줍기·관찰자 2b·방 변화
 * 통지·라운드 통지·부활 알림)가 같은 참조를 공유한다 — 생산자마다 판정이 갈리면 숨은 사람이 일부 경로로 샌다.
 * 방 송신기(sendToRoom)도 전송 함수(sendToCharacter) 참조로 1회 생성해 presence 방송기·라운드 통지기·공격
 * 핸들러에 넣는다 — 방 단위 전송이 경로마다 다른 송신기를 쓰면 수신자 스냅샷·격리 규칙이 갈릴 수 있다.
 * 방 스코프 플레이어 리졸버(resolveRoomPlayer)와 id 리졸버(resolveRoomPlayerById)는 그 이름 리졸버를 **재사용해**
 * 각각 1회 생성한다 — 지목 경로가 표시 경로와 다른 클로저를 배후에 두면 "보이는 이름"과 "지목되는 이름"(또는
 * id 지목의 후보 자격)이 갈린다.
 *
 * 몬스터 전투 tick(combatTick)도 같은 불변식 아래 1회 조립한다. 공격 핸들러(attackDeps)와 **같은 인스턴스**를
 * 공유하는 대상은 전투 레지스트리(combatRegistry)·몬스터별 원장 라우터(ledgers)·사망 seam(deathSeams)·
 * 굴림 seam(defaultCombatRng)·시계(bundle.now)다. 라운드 통지기는 presence 방송기·이름 리졸버·방 리졸버·
 * markCharacterDirty·전송 함수를 진입·이동 경로와 같은 참조로 받는다. 원장이 갈리면 반격 피해가 오프너
 * 처치 보상에서 빠지고, 레지스트리가 갈리면 반격으로 깎인 hp가 공격 핸들러·세션 종료에 보이지 않는다.
 * 비사망 소멸(wander-out) 핸들러도 같은 원장 라우터를 쓴다 — 갈리면 배회로 사라진 몬스터의 원장이 공유
 * 라우터에 남아 누수가 된다. 세션 종결 적대 정리(`entry.release`, G2c)도 같은 라우터를 쓴다 — 갈리면 떠난
 * 캐릭터의 원장 항목이 남아 다음 처치 보상에 섞인다.
 * 방 표시 변화(wander-out·scavenge·random 배회 진입) 통지기도 같은 방 송신기·이름 리졸버로 1회 만든다 — 갈리면
 * 틱 경로의 방 뷰만 다른 점유자 이름·격리 규칙을 탄다.
 *
 * 플레이어 health-pulse(재생·DoT) 처리기도 1회 조립한다. 공격 핸들러·전투 tick과 **같은 인스턴스**를 공유하는
 * 대상은 라이브·전투 레지스트리·사망 seam(firePlayerDeath)·굴림 seam(defaultCombatRng)·시계(bundle.now)이고,
 * 부활 이동 알림은 presence 방송기·이름 리졸버·방 리졸버·전송 함수·markCharacterDirty를 진입·이동 경로와 같은
 * 참조로 받는다. 전투상태 레지스트리가 갈리면 pulse 재생이 전투 tick이 읽는 hp에 보이지 않고, 사망 seam이
 * 갈리면 DoT 사망만 다른 부활 규칙을 탄다.
 *
 * `registerWebsocket` 조립 경로에서 진입 바인딩은 이 팩토리의 `liveWorldBinding` 하나다.
 */

/** logger seam — save/logger·worldClock 관례 미러(console 금지). EntryLogger를 그대로 재사용한다. */
export type LiveWorldLogger = EntryLogger

/**
 * 라이브 월드 의존 묶음 — index.ts boot가 조립해 buildApp/registerWebsocket에 주입한다. 팩토리는 이
 * 원재료에서 진입·이동·수명 seam을 파생한다(전역 조회 금지 — 인자 주입).
 */
export interface LiveWorldWiringBundle {
  /** 기준 방 그래프(roomId → 방 노드). resolveRoom·tryMove·liveWorldBinding이 공유한다. */
  readonly worldGraph: Map<number, RoomNode>
  /** 라이브 캐릭터 레지스트리(단일 인스턴스). entry·moveDeps·lifecyclePort·resolveRoom이 공유한다. */
  readonly liveRegistry: LiveCharacterRegistry
  /**
   * 캐릭터 문서·인벤토리 로더 — hydrate가 소비한다. 두 조회가 한 진입에서 함께 일어나므로 seam도
   * 하나로 묶는다(`CharacterRepository`가 두 메서드를 모두 갖는다 — boot는 인스턴스를 그대로 싣는다).
   */
  readonly characterRepo: {
    findById(id: string): Promise<Character | null>
    hydrateInventory(id: string): Promise<ObjectInstance[]>
  }
  /**
   * 몬스터 스폰 템플릿 인덱스(몬스터 번호 → 템플릿). 사망 seam의 MSUMMO 소환·MPERMT 리스폰 타이머 리셋이
   * 소비한다(`CreatureDeathDeps.templates`).
   *
   * boot는 `worldRuntime.templates`를 **그대로** 싣는다. 사망 seam이 자기 인덱스를 따로 로드하면
   * 같은 몬스터 번호가 두 객체로 갈라져 perm 슬롯 이름 매칭(slot.misc → template.name)이 스폰 경로와
   * 다른 사본을 보게 된다 — creatures.json은 부팅 고정 콘텐츠라 사본을 둘 이유가 없다.
   */
  readonly spawnTemplates: SpawnTemplateIndex
  /**
   * 방별 monotonic instanceId 발급기(D7). 사망 seam의 MSUMMO 소환이 소비한다(`CreatureDeathDeps.alloc`).
   *
   * boot는 `worldRuntime.alloc`을 **그대로** 싣는다 — perm 리스폰·random 스폰·invasion 3경로가 이미
   * 공유하는 그 인스턴스여야 소환 몬스터 instanceId가 충돌하지 않는다. 별도 발급기를 만들면 방별
   * 카운터가 `room.creatures.length`에서 다시 시작해(`createInstanceIdAllocator`의 lazy fallback)
   * 살아 있는 몬스터와 같은 `${roomId}:c${idx}`를 발급하고, 그때부터 지목·원장·제거가 엉뚱한 개체를
   * 가리킨다. 예외도 로그도 남지 않는 종류의 사고다.
   */
  readonly alloc: InstanceIdAllocator
  /**
   * MSUMMO 소환 금화 랜덤화 seam. 사망 seam의 소환이 소비한다(`CreatureDeathDeps.rng`).
   *
   * boot는 worldRuntime에 넘긴 것과 **같은 인스턴스**를 싣는다 — 오라클 summon_crt(creature.c:881)는
   * perm·random 스폰과 같은 게이트로 금화를 랜덤화한다. 미지정 시 identity(템플릿 금화 그대로).
   */
  readonly creatureRng?: CreatureRng
  /** 변경 엔티티 side registry 기록 — 이동 write-behind·종료 정리가 소비한다(실 flush는 저장 스케줄러). */
  readonly markDirty: (collection: string, id: string, snapshot: unknown) => void
  /**
   * 꼬리 이동 마킹 seam(`SaveEngine.markDirtyRelocating`) — 같은 키가 tracker에 대기 중이면 꼬리로
   * 옮겨 다시 마킹한다. objects 툼스톤 seam(`markObjectDeleted`)이 소비한다.
   *
   * markDirty의 선택 4번째 인자가 아니라 **별도의 필수 필드**인 이유: 3인자 위임 람다
   * `(c, i, s) => saveEngine.markDirty(c, i, s)`는 선택 인자를 조용히 버린 채 타입 검사를 통과한다.
   * 필수 필드면 부팅·하네스 조립에서 빠뜨린 것이 컴파일 오류가 된다.
   */
  readonly markDirtyRelocating: RawMarkDirty
  /**
   * 미영속 스냅샷 조회 seam(`SaveEngine.peekPending`). 원시 `(collection, id)` 형태로 싣고, 팩토리가
   * `'characters'`로 **1회 좁혀** 진입 코어에 준다(markDirty → markCharacterDirty 관례 미러).
   *
   * save 계층은 collection 무지라 반환이 `unknown`이다 — 좁힘 지점이 아니라 **소비 지점**(hydrate)이
   * 자기 스키마로 런타임 검증한다.
   */
  readonly peekPending: (collection: string, id: string) => unknown
  /**
   * objects 라우트 미영속 스냅샷 조회 seam(`SaveEngine.peekPendingObjects`) — 진입 코어의 재적재가
   * 저장소 인벤 위에 upsert·툼스톤을 겹치는 데 쓴다(D15). 원시 `peekPending`으로 좁힐 수 없는 이유는
   * 그것이 단건(id) 조회라 "이 캐릭터 소유로 새로 생긴 문서"를 열거하지 못하기 때문이다.
   *
   * **필수 필드다**. 누락하면 release 뒤 flush 전 재진입에서 줍기가 사라지고 소모된 비법서가 되살아나는
   * 조용한 실패가 나므로 부팅·하네스 조립에서 빠뜨린 것을 컴파일 오류로 만든다. 반환은 검증 전 원시
   * 스냅샷이며 소비 지점(hydrate)이 검증한다.
   */
  readonly peekPendingObjects: () => ReadonlyArray<unknown>
  /** 현재 게임시각(0~23) — 이동 시간 게이트가 소비한다(gameTime.currentHour 주입). */
  readonly currentHour: () => number
  /**
   * 현재 절대 틱 — 캐릭터 P-flag 합성(`composeCharacterFlags`)의 시점 기준이다.
   * boot가 `() => worldClock.currentTick()`을 싣는다. 훅 `now`(onRoomEntered의 activate/respawn)와
   * **같은 tick 도메인**이어야 만료 판정이 갈리지 않으므로 별도 시계를 만들지 않는다.
   */
  readonly now: () => number
  /** 방 진입 훅(활성화 + perm 리스폰) — entry.place·tryMove join 경로가 공유한다. */
  readonly onRoomEntered: (room: RoomNode, actor: MoveActor) => void
  /** 방 퇴장 훅(빈 방 비활성화) — entry.release·tryMove leave 경로가 공유한다. */
  readonly onRoomLeft: (room: RoomNode, actor: MoveActor) => void
  /** 진입 로거(orphan currentRoom 폴백 경고 등). */
  readonly logger: LiveWorldLogger
  /**
   * 몬스터 전투 tick 지연 바인딩 슬롯의 `bind`(선택). 팩토리가 조립한 전투 tick 핸들러를 1회 꽂는다.
   *
   * boot가 `createCombatTickBinding()`으로 슬롯을 **1회** 만들어 `onCombatTick`은 worldRuntime에,
   * `bind`는 여기에 싣는다. 슬롯은 두 번째 `bind`에 throw하므로 같은 묶음으로 wiring을 두 번 만들지
   * 말 것. 없으면(단위 테스트·부분 조립) 핸들러를 만들지만 아무 데도 꽂지 않는다 — 몬스터가 반격하지 않는다.
   */
  readonly bindCombatTick?: (handler: OnCombatTick) => void
  /**
   * 플레이어 health-pulse 지연 바인딩 슬롯의 `bind`(선택). 팩토리가 조립한 처리기를 1회 꽂는다 — 슬롯 생성·
   * 등록·2회 바인딩 금지 계약은 `world/healthPulseBinding.ts` 헤더. 없으면 처리기를 꽂지 않는다(재생·DoT 없음).
   */
  readonly bindHealthPulse?: (handler: HealthPulseHandler) => void
  /**
   * 비사망 소멸 지연 바인딩 슬롯의 `bind`(선택). 팩토리가 공유 원장 라우터로 조립한 원장 폐기 핸들러를 1회
   * 꽂는다 — 슬롯 생성·2회 바인딩 금지 계약은 `world/creatureRemovedBinding.ts` 헤더. 없으면 핸들러를 꽂지
   * 않는다(배회로 사라진 몬스터의 원장이 남는다).
   */
  readonly bindCreatureRemoved?: (handler: OnCreatureRemoved) => void
  /**
   * 방 표시 변화 지연 바인딩 슬롯의 `bind`(선택). 팩토리가 공유 방 송신기·이름 리졸버로 조립한 `world:room`
   * 재전송 핸들러(`ws/roomChangedNotifier.ts`)를 1회 꽂는다 — 슬롯 생성·2회 바인딩 금지 계약은
   * `world/roomChangedBinding.ts` 헤더. 없으면 핸들러를 꽂지 않는다(wander-out·random 스폰 뒤 같은 방
   * 플레이어 화면이 다음 이동 전까지 갱신되지 않는다).
   */
  readonly bindRoomChanged?: (handler: OnRoomChanged) => void
}

/**
 * 팩토리의 전송 인자 — registerWebsocket이 `createSendToCharacter`로 만든 함수를 넘긴다.
 * 주지 않으면(단위 테스트·재접속 회귀 하네스 등) presence 방송기는 아무것도 보내지 않는다.
 */
export interface LiveWorldTransport {
  /** 한 캐릭터에게 서버 이벤트 전송. 바인딩·소켓이 없으면 조용히 건너뛴다. */
  readonly sendToCharacter: (characterId: string, event: ServerEvent) => void
}

/** 전송 인자가 없을 때의 sendToCharacter — 아무것도 보내지 않는다. */
const sendNothing = (_characterId: string, _event: ServerEvent): void => {}

/** 팩토리 산출물 — registerWebsocket이 소비할 파생 seam 묶음. */
export interface LiveWorldWiring {
  /** 세션 진입 seam(hydrate/place/roomSummary 파생용 진입 코어 + roomId 리졸버). */
  readonly liveWorldBinding: LiveWorldBinding
  /** world:move 연결용 이동 의존(라이브 레지스트리·tryMove seam·markCharacterDirty). */
  readonly moveDeps: MoveHandlerDeps
  /** progress:train 연결용 연마 의존 — 기존 seam(레지스트리·by-character 방 리졸버·markCharacterDirty) 조합이라 묶음은 변하지 않는다. */
  readonly trainDeps: TrainHandlerDeps
  /** progress:study 연결용 학습 의존 — 신규 원재료는 `now`뿐, 나머지는 기존 seam(레지스트리·markDirty 파생). */
  readonly studyDeps: StudyHandlerDeps
  /**
   * combat:attack 연결용 공격 의존. 이 팩토리가 사망 seam·원장·전투 레지스트리를 **1회씩** 조립해
   * 싣고, 나머지 seam(방·대상 리졸버·이름 리졸버·markCharacterDirty)은 위에서 만든 인스턴스를
   * 그대로 재사용한다(#3).
   */
  readonly attackDeps: AttackHandlerDeps
  /** progress:cast 연결용 시전 의존 — `attackDeps`의 seam 인스턴스를 그대로 공유한다(castWiring, #3). */
  readonly castDeps: CastHandlerDeps
  /** combat:flee 연결용 도망 의존 — 이동·공격 의존의 seam 인스턴스를 그대로 싣는다(fleeWiring, #3). */
  readonly fleeDeps: FleeHandlerDeps
  /**
   * world:hide 연결용 숨어 의존(#247). 대기 저장소·굴림 seam만 새로 1회 만들고 나머지(레지스트리·마킹·
   * by-character 방 리졸버·이름 리졸버·방 송신기·presence 방송기·시계·logger)는 기존 인스턴스다(#3).
   */
  readonly hideDeps: HideHandlerDeps
  /**
   * item:get 연결용 줍기 의존. 신규 원재료 없이 위에서 만든 인스턴스(레지스트리·by-character 방 리졸버·
   * markCharacterDirty·이름 리졸버·방 송신기·시계·logger)를 그대로 재사용해 1회 조립한다(#3).
   */
  readonly getDeps: GetHandlerDeps
  /**
   * inventory:list 연결용 소지품 조회 의존. 신규 원재료 없이 묶음 레지스트리·시계를 그대로 싣는다 —
   * 조회는 상태를 바꾸지 않아 마킹·송신 seam이 필요 없다.
   */
  readonly inventoryDeps: InventoryHandlerDeps
  /**
   * 라이브 전투상태 레지스트리(단일 인스턴스). 진입(place 시 등록)·공격 핸들러(조회·교체 등록)·
   * 세션 종료(되쓰기 후 제거)가 같은 참조를 본다. 세 소비자가 갈리면 hp가 갈래마다 다르게 보인다.
   */
  readonly combatRegistry: CombatRegistry
  /** 세션 종료 수명 어댑터(전투상태 되쓰기 → markCharacterDirty → release(적대 정리 → 점유 해제 → 전투상태 제거)). liveWorldBinding.entry.release와 같은 인스턴스를 배후에 둔다. */
  readonly lifecyclePort: SessionLifecyclePort
  /**
   * characters 전체 문서 스냅샷 seam(bundle.markDirty를 1회 감싼 단일 인스턴스). moveDeps·lifecyclePort가
   * 같은 인스턴스를 공유하며, 후속 라이브 호출처(train 등)도 이것을 소비한다.
   */
  readonly markCharacterDirty: MarkCharacterDirty
  /** 발화자(characterId) 현재 방 리졸버 — 방 채널 어댑터가 fan-out 대상 방을 얻는 데 쓴다. */
  readonly resolveRoom: (characterId: string) => RoomNode | undefined
  /**
   * 은신 해제 헬퍼(#247, 단일 인스턴스) — 활성 은신이면 hidden을 풀어 교체 등록·마킹하고 같은 방 관찰자에게
   * `revealed`를 보낸다. 해제 지점 명령 deps가 같은 참조를 싣는다(#3).
   */
  readonly releaseStealth: ReleaseStealth
  /**
   * 방 스코프 크리처 리졸버(이름·별칭 접두 + 서수 + `find_crt` 가시성 게이트). 의존이 없는 순수 함수라
   * 모듈 함수를 그대로 싣는다 — 관찰자 flags는 호출 인자이지 연결 원재료가 아니다(#121이 합성해 넘긴다).
   */
  readonly resolveRoomCreature: RoomCreatureResolver
  /**
   * 방 스코프 플레이어 리졸버(점유자 표시 이름 접두 + 서수 → characterId). 아래 이름 리졸버
   * (`resolveCharacterName`)를 **재사용해 1회 생성**한다(#3) — 새로 만들면 지목 경로가 두 world:room
   * 생산자와 다른 리졸버를 배후에 두게 되어 이름 규칙이 갈릴 수 있다.
   */
  readonly resolveRoomPlayer: RoomPlayerResolver
  /**
   * 방 스코프 플레이어 id 리졸버(`characterId` 완전 일치 → 이름이 해석되는 점유자만). 플레이어 리졸버와 같은
   * 이름 리졸버를 **재사용해 1회 생성**하고 `attackDeps`(→ `castDeps`)에 같은 참조로 싣는다(#3).
   */
  readonly resolveRoomPlayerById: RoomPlayerByIdResolver
}

/**
 * 라이브 월드 의존 묶음을 파생 seam으로 조립한다(소켓 미접촉 — 전송은 `transport.sendToCharacter`로만).
 *
 * entry를 1회 생성해 liveWorldBinding·lifecyclePort가 공유하고(#3), roomId 리졸버(worldGraph.get)를
 * liveWorldBinding·tryMove가 공유한다. presence 방송기도 1회 생성해 진입 코어의 broadcastJoin/broadcastLeave와
 * tryMoveDeps의 broadcastLeave/broadcastJoin에 같은 참조로 넣는다. `transport`가 없으면 방송기는 아무것도
 * 보내지 않는다.
 */
export function createLiveWorldWiring(
  bundle: LiveWorldWiringBundle,
  transport?: LiveWorldTransport,
): LiveWorldWiring {
  const resolveRoomById = (roomId: number): RoomNode | undefined => bundle.worldGraph.get(roomId)

  // characters 스냅샷 seam — 1회 생성해 moveDeps·lifecyclePort가 같은 인스턴스를 공유한다(계약 단일화).
  // 묶음의 단일 `now`를 넘겨 스냅샷마다 lastSeenTick을 찍는다(#3, D4 — 별도 시계를 만들지 않는다).
  const markCharacterDirty = createMarkCharacterDirty(bundle.markDirty, bundle.now)

  // objects 라우트 툼스톤 마킹 seam — 같은 이유로 **1회** 생성한다(#3). 삭제 호출처가 늘어도
  // (버림·소모품 등) 같은 인스턴스를 나눠 쓴다. 꼬리 이동 seam(`markDirtyRelocating`)으로 조립해
  // tracker 대기 중인 같은 키 upsert 뒤로 툼스톤을 옮긴다(학습 저장 순서, study.ts 헤더 참조).
  // 노출 기준: 산출물 노출의 효용은 "여러 파생 seam이 같은 인스턴스를 쓴다"를 테스트가 단언하는 것뿐이다.
  // 내부 소비자가 studyDeps 하나라 단언 대상이 없어 노출하지 않는다(두 번째 소비자가 생기면 노출한다).
  const markObjectDeleted = createMarkObjectDeleted(bundle.markDirtyRelocating)

  // characters pending 조회 seam — 원시 `peekPending`을 'characters'로 **1회** 좁힌다(#3, markCharacterDirty 미러).
  // 좁힘이 여러 곳에 흩어지면 컬렉션 리터럴 오타가 조용한 "pending 없음"이 되어 #124가 되살아난다.
  const peekPendingCharacter = (id: string): unknown =>
    bundle.peekPending(CHARACTERS_COLLECTION, id)

  // 라이브 전투상태 레지스트리 — **1회** 생성해 진입(place)·공격 핸들러·세션 종료가 공유한다(#3).
  const combatRegistry = createCombatRegistry()

  // 점유자 이름 리졸버 — **1회 생성**해 진입 seam(liveWorldBinding)·이동 seam(moveDeps)·presence 방송기가
  // 같은 참조를 공유한다(#3). 두 번 만들면 발생 경로마다 서로 다른 클로저를 쓰게 되어 나중에 해석 규칙이
  // 갈릴 수 있다. 방송기가 진입 코어보다 먼저 만들어져야 하므로 그 앞에 선언한다.
  const resolveCharacterName = (characterId: string): string | undefined =>
    bundle.liveRegistry.get(characterId)?.character.name

  // 이동자 플래그 — 라이브 레지스트리 문서로 P-flag를 합성한다(전투상태 조립과 같은 tick seam). 미등록이면
  // 빈 hex(억제 없음)다. 방송기는 이 값으로 PHIDDN·PDMINV 억제(announce)를 판정한다.
  const resolveActorFlags = (characterId: string): string => {
    const live = bundle.liveRegistry.get(characterId)
    return live === undefined ? '' : composeCharacterFlags(live.character, bundle.now())
  }

  // 점유자 은신 판정(#247) — 위 플래그 합성의 PHIDDN이다. **1회** 생성해 모든 world:room 생산자 deps에 같은
  // 참조를 싣는다(#3). 만료된 `hidden`은 PHIDDN을 내지 않으므로 다음 스냅샷부터 자동으로 다시 보인다.
  const isOccupantHidden: IsOccupantHidden = (id) => F_ISSET(resolveActorFlags(id), PHIDDN)

  // 전송 함수 — **1회** 계산해 presence 방송기와 라운드 통지기가 같은 참조를 쓴다(#3). 전송 인자가 없으면
  // 둘 다 아무것도 보내지 않는다.
  const sendToCharacter = transport?.sendToCharacter ?? sendNothing

  // 방 송신기 — 위 전송 함수 참조로 **1회** 생성해 presence 방송기·라운드 통지기·공격 핸들러가 쓴다(#3). 방 점유자 전원 전송이
  // 필요한 소비자는 모두 이 인스턴스를 받아 같은 전송 함수·격리 규칙을 공유한다.
  const sendToRoom = createRoomBroadcast({ sendToCharacter, logger: bundle.logger })

  // presence 방송기 — **1회** 생성해 진입 코어(entered·exited)와 이동 seam(moved-out·moved-in)이 같은
  // 참조를 쓴다. 방송기는 예외를 밖으로 던지지 않으므로 점유 상태 갱신 경로를 끊지 않는다.
  const presence = createPresenceBroadcaster({
    resolveCharacterName,
    resolveActorFlags,
    sendToRoom,
    logger: bundle.logger,
  })

  // 방 표시 변화 통지기 — 위 방 송신기·이름 리졸버 인스턴스로 만들어 꽂는다(#3). 통지기는 던지지 않는다.
  bundle.bindRoomChanged?.(
    createRoomChangedNotifier({
      sendToRoom,
      resolveCharacterName,
      isOccupantHidden,
      logger: bundle.logger,
    }),
  )

  // 진입 코어 — 단일 인스턴스로 생성해 liveWorldBinding·lifecyclePort가 공유한다(#3).
  const entryCore = createLiveCharacterEntry({
    characterRepo: bundle.characterRepo,
    liveRegistry: bundle.liveRegistry,
    resolveRoom: resolveRoomById,
    onRoomEntered: bundle.onRoomEntered,
    onRoomLeft: bundle.onRoomLeft,
    broadcastJoin: presence.broadcastJoin,
    broadcastLeave: presence.broadcastLeave,
    peekPendingCharacter,
    peekPendingObjects: bundle.peekPendingObjects,
    // 오프라인 타이머 보정(#250) — 단일 시계(bundle.now)와 이동 규칙을 연결 계층에서 주입한다(D11 순환 회피).
    now: bundle.now,
    shiftTimers: shiftCharacterTimers,
    logger: bundle.logger,
  })

  // 몬스터별 데미지 원장 라우터 — **1회** 생성해 공격 누적(attackDeps.ledgers)과 사망 분배
  // (fireCreatureDeath 내부)가 같은 참조를 쓴다. 두 인스턴스로 갈리면 사망 시점에 읽는 원장이 비어
  // 기여자 게이트(`ledger.get(id) > 0`)가 전부 탈락하고 보상이 조용히 0이 된다(assembleDeathSeams 헤더).
  // 진입 래퍼(`entry.release`의 G2c 정리)도 같은 인스턴스를 쓰므로 그 선언보다 앞에서 만든다.
  const ledgers = createCreatureLedgers()

  // 비사망 소멸 핸들러 — 위 원장 라우터 인스턴스로 만들어 꽂는다(#3).
  bundle.bindCreatureRemoved?.(createCreatureRemovedHandler(ledgers, bundle.logger))

  // 세션 종결 적대 정리 — 같은 원장 라우터로 1회 만들어 아래 진입 래퍼의 `release`가 부른다(G2c).
  const clearEnmity = createReleaseEnmityCleanup(bundle.worldGraph, ledgers, bundle.logger)

  // 숨어 대기(LT_HIDES, 비영속 D4) — **1회** 생성해 숨어 의존과 진입 래퍼의 `release`(세션 종결 시 삭제)가 같은
  // 저장소를 본다. 갈리면 종결된 캐릭터의 대기가 남아 누수가 된다.
  const hideCooldowns = createHideCooldowns()

  /**
   * 진입 코어에 전투상태 등록을 덧씌운 entry — 배치 직후 전투상태를 조립해 레지스트리에 넣는다.
   *
   * **왜 `liveCharacterEntry`를 직접 고치지 않는가**: `world/`는 `combat/`을 import하지 않는다
   * (스펙 §3.2 — `liveCharacterRegistry`·`assemblePlayerCombatState`의 JSDoc이 같은 규약을 명시한다).
   * 진입 코어에 조립기를 넣으면 그 규약이 깨지고 world 계층이 전투 계층을 역참조하게 된다. 그래서
   * 연결 계층인 이 팩토리가 감싼다 — 방향은 ws→world·ws→combat로 유지되고, 두 도메인은 서로를 모른다.
   *
   * flags는 `composeCharacterFlags(character, now)`로 여기서 합성한다(조립기는 hex를 인자로만 받는
   * 순수 함수다 — `playerState.ts`의 주입 규약).
   *
   * ★ **등록된 상태가 있으면 hp·mp·nextAttackAt·nextCastAt을 carry로 이어받는다**(공격 핸들러의 D4와 같은 규칙).
   * `entryCore.place`는 **멱등**이라 이미 점유자면 조기 반환하는데(`liveCharacterEntry.ts:218`),
   * 래퍼가 그 멱등성을 따라가지 않고 무조건 새 상태를 덮으면 **재접속이 진행 중 전투를 초기화한다** —
   * `nextAttackAt`이 0으로 돌아가 공격 쿨다운이 지워지고(재접속으로 연타 가능), 몬스터 반격이
   * 연결되는 시점(#99)에는 hp가 문서 값으로 복귀해 "재접속하면 회복"이 된다. grace 창 재접속은
   * 실재 경로다(#124 회귀 스위트가 그 창을 위해 존재한다).
   *
   * 최초 입장(등록 상태 없음)은 carry 없이 조립한다 — 캐릭터 문서의 hp·mp가 초기값이 되고
   * `nextAttackAt`은 0이라 첫 공격에 쿨다운 게이트가 없다.
   */
  const entry: LiveCharacterEntry = {
    ...entryCore,
    place: (live: LiveCharacter) => {
      // 조립 출처는 **라이브 레지스트리의 기준 엔트리**(`entryCore.place`의 반환값)다. place는 멱등이라
      // 이미 점유자면 `register(live)`를 하지 않는데, 그때 인자로 받은 `live`는 hydrate했다가 버려진 문서다.
      // 그 버려진 문서로 조립하면 재접속~첫 공격 구간이 스테일 파생값(armor·thaco·level)으로 계산된다 —
      // carry가 지켜 주는 hp·mp·쿨다운 밖의 필드다. 지금은 다음 공격의 재조립이 덮어 주지만 몬스터 반격
      // tick(#99)이 붙으면 그 구간이 관측된다.
      const authoritative = entryCore.place(live)
      const registered = combatRegistry.get(authoritative.character._id)
      // G3: 최초 입장일 때만 착용 slot 무효를 경고로 남긴다(던지지 않는다). 판정은 아래 carry와 같은
      // 기준(등록된 전투상태 없음)이다 — 재접속(멱등 조기 반환)은 전투상태가 남아 있어 반복하지 않고,
      // 축출·종결 뒤 새 로그인은 `release`가 전투상태를 지웠으므로 다시 남긴다. 진단 대상은 실제로
      // 등록된 기준 엔트리의 인벤토리다.
      if (registered === undefined) {
        reportInventoryIntegrity(
          bundle.logger,
          authoritative.character._id,
          authoritative.inventory,
        )
      }
      const carry = registered === undefined ? undefined : toCarry(registered)
      const flags = composeCharacterFlags(authoritative.character, bundle.now())
      combatRegistry.register(assemblePlayerCombatState(authoritative, flags, carry))
      return authoritative
    },
    // 등록·제거를 같은 래퍼가 대칭으로 담당한다 — 제거를 lifecyclePort에만 두면 `entry.release`를
    // 포트 밖에서 부르는 호출자가 생겼을 때 전투상태가 남는다. `remove`는 미등록에 no-op이라
    // 어댑터의 제거와 중복돼도 무해하다.
    //
    // 세션 완전 종결(#197 G2c·D6)의 적대 정리도 여기서 한다 — 순서는 정리(격리) → 점유 해제 → 전투상태 제거.
    // `release`는 grace 만료·정상 종료·새 로그인 축출(`evictedByNewLogin`)·유휴 타임아웃·shutdown 모두에서
    // 실행되고, grace 안 재접속은 `rebind`라 여기 닿지 않는다 — link-dead 캐릭터의 적대는 유지된다.
    release: (characterId: string) => {
      clearEnmity(characterId)
      entryCore.release(characterId)
      combatRegistry.remove(characterId)
      hideCooldowns.clear(characterId)
    },
  }

  // 방 스코프 플레이어 리졸버 — 위 이름 리졸버를 감싸 **1회 생성**한다(#3의 확장). 지목 경로가 표시
  // 경로(world:room 두 생산자)와 같은 클로저를 배후에 둬야 "보이는 이름"과 "지목되는 이름"이 갈리지 않는다.
  const resolveRoomPlayer = createRoomPlayerResolver(resolveCharacterName)
  // id 지목 플레이어 리졸버도 같은 이름 리졸버로 1회 생성한다 — 후보 자격(이름 해석)이 표시 경로와 갈리지 않는다.
  const resolveRoomPlayerById = createRoomPlayerByIdResolver(resolveCharacterName)

  const liveWorldBinding: LiveWorldBinding = {
    entry,
    resolveRoom: resolveRoomById,
    resolveCharacterName,
    isOccupantHidden,
  }

  // 발화자 방 리졸버(by-character): registry로 라이브 엔트리를 찾고 currentRoom(단일 출처)으로 방을 얻는다.
  const resolveRoom = (characterId: string): RoomNode | undefined => {
    const live = bundle.liveRegistry.get(characterId)
    if (live === undefined) return undefined
    return bundle.worldGraph.get(live.character.currentRoom)
  }

  // 은신 해제 헬퍼(#247) — **1회** 생성해 해제 지점 명령(이동·대화·줍기·학습·공격·시전·도망)이 같은 참조를
  // 쓴다(#3). 레지스트리·마킹·presence 방송기·by-character 방 리졸버는 위에서 만든 인스턴스를 그대로 싣는다.
  // 이동 seam(tryMoveDeps)이 소비할 수 있게 그 앞에 둔다.
  const releaseStealth = createStealthRelease({
    liveRegistry: bundle.liveRegistry,
    markCharacterDirty,
    now: bundle.now,
    resolveRoom,
    presence,
  })

  // 은신 굴림 seam(#247) — 공격과 같은 mrand(defaultCombatRng)로 1회 만들어 숨어·이동 은신 유지가 공유한다(#3).
  const stealthRng = createStealthRng(defaultCombatRng)

  // 이동 방송 seam — 진입 코어와 같은 presence 방송기 인스턴스를 넣는다(moved-out·moved-in).
  // 방 채팅 전파(#6)는 채널 포트가 담당한다. 이동 은신 유지 단계는 위 굴림·해제 헬퍼를 그대로 싣는다.
  const tryMoveDeps: TryMoveDeps = {
    resolveRoom: resolveRoomById,
    currentHour: bundle.currentHour,
    broadcastLeave: presence.broadcastLeave,
    broadcastJoin: presence.broadcastJoin,
    onRoomEntered: bundle.onRoomEntered,
    onRoomLeft: bundle.onRoomLeft,
    stealthRng,
    releaseStealth: (actor) => {
      releaseStealth(actor.characterId)
    },
  }
  const moveDeps: MoveHandlerDeps = {
    liveRegistry: bundle.liveRegistry,
    tryMoveDeps,
    markCharacterDirty,
    resolveCharacterName,
    isOccupantHidden,
    now: bundle.now,
  }

  // 세션 종료 수명 어댑터 — release는 진입 코어의 것을 그대로 주입해 같은 레지스트리/방을 정리한다(#3).
  // combatRegistry도 같은 인스턴스를 주어 종료 시 전투로 깎인 hp·mp가 캐릭터 문서로 되쓰인다.
  const lifecyclePort = createLiveSessionLifecycleAdapter({
    liveRegistry: bundle.liveRegistry,
    release: (characterId) => entry.release(characterId),
    markCharacterDirty,
    combatRegistry,
  })

  // 연마 의존 — 신규 원재료 없이 기존 세 seam의 조합이다(레지스트리·by-character 방 리졸버·스냅샷 헬퍼).
  // moveDeps와 달리 by-roomId 리졸버가 아니라 위의 by-character resolveRoom을 쓰므로 그 선언 뒤에 둔다.
  const trainDeps: TrainHandlerDeps = {
    liveRegistry: bundle.liveRegistry,
    resolveRoom,
    markCharacterDirty,
  }

  // 학습 의존 — 방을 읽지 않는다(대상이 소지품 스코프라 방 리졸버가 필요 없다). 신규 원재료는 `now`뿐이고,
  // 두 마킹과 은신 해제 헬퍼(#247)는 위에서 1회씩 만든 인스턴스를 그대로 싣는다(#3).
  const studyDeps: StudyHandlerDeps = {
    liveRegistry: bundle.liveRegistry,
    now: bundle.now,
    markCharacterDirty,
    markObjectDeleted,
    releaseStealth,
  }

  // 경험치 수령자 수집기 두 인스턴스 — 각각 **1회** 생성한다(D11·OQ3). 사망 seam 관찰자가 둘 다에 기록하고
  // (fan-out), 각자 자기 범위(`begin`~`end`)에서만 남긴다: tick 인스턴스는 전투 tick 래퍼가, 오프너
  // 인스턴스는 공격 핸들러가 연다. 하나를 공유하지 않는다 — `begin()`이 집합을 비우므로 두 범위가 같은
  // 가변 집합에 결합한다.
  const awardCollector = createTickAwardCollector()
  const openerAwardCollector = createTickAwardCollector()

  // 사망 seam — **1회** 조립한다. 소환·리스폰이 쓰는 alloc·templates는 묶음이 실어 준 worldRuntime
  // 인스턴스를 그대로 넘긴다(bundle.alloc JSDoc — instanceId 충돌 방지). 소환 금화 rng도 묶음 값을
  // 넘긴다(bundle.creatureRng JSDoc — 미지정 시 identity).
  const deathSeams = assembleDeathSeams({
    liveRegistry: bundle.liveRegistry,
    ledgers,
    markCharacterDirty,
    // 수집기 인터페이스가 메서드 선언이라 화살표로 감싸 this 분리를 피한다(동작은 record 그대로).
    onCreatureDeathAwards: (ids) => {
      awardCollector.record(ids)
      openerAwardCollector.record(ids)
    },
    creatureDeathDeps: {
      templates: bundle.spawnTemplates,
      alloc: bundle.alloc,
      rng: bundle.creatureRng,
    },
    logger: bundle.logger,
    // 플레이어 사망(§3.5) — 공격 핸들러와 같은 전투 레지스트리·방 해석기·이동 훅을 넘긴다. 전송은
    // 사망 seam이 하지 않는다(D10).
    playerDeathDeps: {
      resolveRoom: resolveRoomById,
      combatRegistry,
      onRoomEntered: bundle.onRoomEntered,
      onRoomLeft: bundle.onRoomLeft,
    },
  })

  // 공격 의존 — 신규 원재료는 없다. 사망 seam·원장·전투 레지스트리는 위에서 1회씩 만든 것이고,
  // 나머지는 전부 기존 인스턴스의 재사용이다(#3). 특히 `resolveCharacterName`은 world:room 두
  // 생산자와 같은 참조여야 "보이는 이름"과 사망 후 방 뷰 재생성의 이름이 갈리지 않는다.
  const attackDeps: AttackHandlerDeps = {
    ...deathSeams,
    liveRegistry: bundle.liveRegistry,
    combatRegistry,
    resolveRoom,
    resolveRoomCreature,
    // id 지목 크리처 리졸버도 의존이 없는 순수 함수라 모듈 함수를 그대로 싣는다(castDeps는 createCastDeps로 전파).
    resolveRoomCreatureById,
    resolveRoomPlayer,
    // characterId 지목 사람 리졸버 — 위에서 1회 만든 인스턴스(#3). 시전 핸들러가 castDeps spread로 받는다.
    resolveRoomPlayerById,
    resolveCharacterName,
    isOccupantHidden,
    now: bundle.now,
    // 굴림 seam — 전투 모듈은 순수 함수로 남고 프로덕션 연결이 실 rng를 꽂는다(attack.ts 헤더).
    rng: defaultCombatRng,
    ledgers,
    markCharacterDirty,
    // 오프너 범위 수집기와 presence 방송기·라운드 통지기와 같은 전송 참조(#3) — 기여자 통지(G5).
    openerAwards: openerAwardCollector,
    sendToCharacter,
    // presence 방송기·라운드 통지기와 같은 방 송신기(#3) — 관찰자 통지·사망 방 뷰를 공격자 외 점유자에게 보낸다.
    sendToRoom,
    // 은신 해제 헬퍼(#247) — 위에서 1회 만든 인스턴스(#3). 시전(castDeps)·도망(fleeDeps)도 이 참조를 잇는다.
    releaseStealth,
    // 관찰자 전송 하위 단계 격리 로그.
    logger: bundle.logger,
  }

  const castDeps = createCastDeps(attackDeps)
  const fleeDeps = createFleeDeps(moveDeps, attackDeps)

  // 줍기 의존 — 이름 리졸버·방 송신기는 world:room 생산자·presence 방송기와 같은 참조여야 관찰자 방 뷰의
  // 이름 규칙과 전송 경로가 갈리지 않는다(#3). 일반 아이템 소유 문서 마킹은 일반 markDirty seam으로
  // 조립한다 — upsert는 꼬리 이동이 필요 없다(`markObjectDirty` 헤더). 새 `_id`는 Mongo ObjectId 16진
  // 문자열이다(spec §3.4 — 저장소 `_id` 정렬과 같은 체계).
  const getDeps: GetHandlerDeps = {
    liveRegistry: bundle.liveRegistry,
    resolveRoom,
    now: bundle.now,
    markCharacterDirty,
    markObjectDirty: createMarkObjectDirty(bundle.markDirty),
    newObjectId: () => new ObjectId().toHexString(),
    resolveCharacterName,
    isOccupantHidden,
    sendToRoom,
    releaseStealth,
    logger: bundle.logger,
  }

  // 숨어 의존(#247) — 굴림 seam은 이동 은신 유지와 같은 stealthRng 인스턴스다. 나머지도 위 인스턴스다(#3).
  const hideDeps: HideHandlerDeps = {
    liveRegistry: bundle.liveRegistry,
    resolveRoom,
    now: bundle.now,
    markCharacterDirty,
    stealthRng,
    cooldowns: hideCooldowns,
    resolveCharacterName,
    sendToRoom,
    presence,
    logger: bundle.logger,
  }

  // 소지품 조회 의존 — 읽기 전용이라 레지스트리 조회와 실명 판정 시계만 싣는다.
  const inventoryDeps: InventoryHandlerDeps = {
    liveRegistry: bundle.liveRegistry,
    now: bundle.now,
  }

  assembleAndBindCombatTick(bundle, {
    combatRegistry,
    ledgers,
    deathSeams,
    awardCollector,
    resolveActorFlags,
    notifierDeps: {
      liveRegistry: bundle.liveRegistry,
      combatRegistry,
      markCharacterDirty,
      // presence 방송기와 같은 참조 — 통지기와 방송기가 같은 전송 함수를 봐야 한다.
      sendToCharacter,
      // presence 방송기에 준 것과 같은 방 송신기 — 4단계 방 뷰를 방 점유자 전원에게 보낸다.
      sendToRoom,
      resolveRoomById,
      resolveCharacterName,
      isOccupantHidden,
      presence,
      awardedPlayerIds: () => awardCollector.current(),
      // 특수공격 상태 부여 — 같은 라이브·전투 레지스트리·시계·영속 마킹 인스턴스를 싣는다(#3).
      grantStatuses: createStatusGrant({
        liveRegistry: bundle.liveRegistry,
        combatRegistry,
        now: bundle.now,
        markCharacterDirty,
      }),
      logger: bundle.logger,
    },
  })

  assembleAndBindHealthPulse(bundle, {
    combatRegistry,
    deathSeams,
    markCharacterDirty,
    sendToCharacter,
    resolveRoomById,
    revival: { resolveCharacterName, isOccupantHidden, presence },
  })

  return {
    liveWorldBinding,
    moveDeps,
    trainDeps,
    studyDeps,
    attackDeps,
    castDeps,
    fleeDeps,
    hideDeps,
    getDeps,
    inventoryDeps,
    combatRegistry,
    lifecyclePort,
    resolveRoom,
    releaseStealth,
    markCharacterDirty,
    // 크리처 리졸버는 의존이 없어 모듈 함수를 그대로 노출한다(재생성 없음 — 참조가 곧 단일 인스턴스).
    resolveRoomCreature,
    resolveRoomPlayer,
    resolveRoomPlayerById,
  }
}

/** 전투 tick 조립 재료 — `createLiveWorldWiring`이 공격 핸들러용으로 1회씩 만든 인스턴스들이다(#3). */
interface CombatTickParts {
  readonly combatRegistry: CombatRegistry
  readonly ledgers: CreatureLedgers
  readonly deathSeams: DeathSeams
  readonly awardCollector: TickAwardCollector
  readonly notifierDeps: CombatRoundNotifierDeps
  /** tick 시각 P-flag 합성 — presence 방송기와 같은 `resolveActorFlags` 참조다(#3). */
  readonly resolveActorFlags: (characterId: string) => string
}

/**
 * 몬스터 전투 tick을 1회 조립해 묶음의 슬롯에 꽂는다(스펙 §3.3).
 *
 * 공격 핸들러와 같은 레지스트리·원장 라우터·사망 seam·굴림 seam·시계로 combatTick을 만들고, 라운드 보고는
 * 통지기로 보낸다. 선공 보고(`onAggro`)는 라운드 통지기와 같은 방 송신기·이름 리졸버·묶음 logger로 만든 선공
 * 통지기(`createAggroNotifier`)로 보낸다(#195 A2 — 새 인스턴스를 만들지 않는다).
 * 핸들러는 수집기 래퍼로 감싼다 — 호출 시작에 `begin()`, `finally`에서 `end()`라 tick이
 * throw해도 수집기가 켜진 채 남지 않는다. 다음 tick의 `begin()`이 잔여를 비우므로 켜진 채 남아도 통지가
 * 섞이지는 않는다 — `finally` 해제는 "범위 밖에서는 꺼져 있고 수령자를 보관하지 않는다"는 방어적 불변식이다.
 *
 * 예외는 **몬스터 단위로 격리**한다 — 래퍼가 잡아 `{ err, creatureInstanceId, roomId }`를 로그로 남기고
 * 삼킨다. creatureTick은 `onCombatTick`을 try/catch 없이 부르므로, 올리면 한 몬스터의 예외가 그 tick의
 * 나머지 방·몬스터(autonomic·전투) 전체를 건너뛰게 하고 WorldClock 슬롯 catch는 어느 몬스터인지 남기지
 * 않는다. 로깅 자체의 실패도 `safeLogError`가 삼킨다.
 *
 * 사망 seam은 준비·확정 분리와 단계 격리로 I1~I5를 스스로 보장한다(`assembleDeathSeams.ts` 헤더) — 확정
 * 단계의 외부 호출 예외는 seam 안에서 삼켜진다. 여기까지 올라오는 것은 준비 단계의 예외뿐이고(확정 단계의
 * 대입은 던지지 않는다), 몬스터 사망이면 그때도 방 제거·원장 폐기는 끝나 있다.
 */
function assembleAndBindCombatTick(bundle: LiveWorldWiringBundle, parts: CombatTickParts): void {
  const tick = createCombatTick({
    rng: defaultCombatRng,
    registry: parts.combatRegistry,
    ledgers: parts.ledgers,
    fireCreatureDeath: parts.deathSeams.fireCreatureDeath,
    firePlayerDeath: parts.deathSeams.firePlayerDeath,
    now: bundle.now,
    castSpell: crtSpell,
    onRoundResolved: createCombatRoundNotifier(parts.notifierDeps),
    // 선공 시작 통지 — 라운드 통지기와 같은 deps(송신기·리졸버·logger)를 그대로 쓴다(A2).
    onAggro: createAggroNotifier(parts.notifierDeps),
    // 선공 자격은 tick 시각 flags로 판정한다 — 진입 스냅샷의 만료된 PINVIS로 후보를 빼지 않는다.
    currentFlags: parts.resolveActorFlags,
  })
  const collector = parts.awardCollector
  const logError = safeLogError(bundle.logger)
  const handler: OnCombatTick = (creature, room) => {
    collector.begin()
    try {
      tick(creature, room)
    } catch (err) {
      logError(
        { err, creatureInstanceId: creature.instanceId, roomId: room.roomId },
        '몬스터 전투 tick 실패 — 이 몬스터만 건너뛴다',
      )
    } finally {
      collector.end()
    }
  }
  bundle.bindCombatTick?.(handler)
}

/** health-pulse 조립 재료 — `createLiveWorldWiring`이 공격 핸들러·전투 tick용으로 1회씩 만든 인스턴스들이다(#3). */
interface HealthPulseParts {
  readonly combatRegistry: CombatRegistry
  readonly deathSeams: DeathSeams
  readonly markCharacterDirty: MarkCharacterDirty
  readonly sendToCharacter: (characterId: string, event: ServerEvent) => void
  readonly resolveRoomById: (roomId: number) => RoomNode | undefined
  readonly revival: HealthPulseWiringDeps['revival']
}

/**
 * 플레이어 health-pulse 처리기를 1회 조립해 묶음의 슬롯에 꽂는다(스펙 §3.3). 공격 핸들러·전투 tick과 같은
 * 레지스트리·사망 seam·굴림 seam·시계를 쓴다. 예외 격리는 처리기 자신이 한다(`ws/healthPulseWiring.ts` 7단계).
 */
function assembleAndBindHealthPulse(bundle: LiveWorldWiringBundle, parts: HealthPulseParts): void {
  const handler = createHealthPulseHandler({
    liveRegistry: bundle.liveRegistry,
    combatRegistry: parts.combatRegistry,
    resolveRoomById: parts.resolveRoomById,
    now: bundle.now,
    rng: defaultCombatRng,
    markCharacterDirty: parts.markCharacterDirty,
    sendToCharacter: parts.sendToCharacter,
    firePlayerDeath: parts.deathSeams.firePlayerDeath,
    revival: parts.revival,
    logger: bundle.logger,
  })
  bundle.bindHealthPulse?.(handler)
}

// 방 채널 포트 조립(chat:said 평탄화)·소켓 전송 결합 지점은 roomChannelPortAssembly.ts로 분리했다. 기존 import
// 경로(plugin·테스트)를 깨지 않도록 여기서 다시 내보낸다.
export {
  assembleRoomChannelPort,
  createSendToCharacter,
  type RoomChannelPortDeps,
} from './roomChannelPortAssembly.js'
