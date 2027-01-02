import type { RoomNode, ServerEvent } from 'shared'
import type { ObjectTemplateIndex } from '../items/objectTemplate.js'
import { createCombatRegistry, type CombatRegistry } from '../combat/combatRegistry.js'
import { createCombatTimerMemory } from '../combat/combatTimerMemory.js'
import { createCreatureLedgers } from '../combat/creatureLedgers.js'
import { defaultCombatRng } from '../combat/dice.js'
import {
  createExplorationRecorder,
  type RecordExploredRoom,
} from '../exploration/explorationRecorder.js'
import { createMarkCharacterDirty, type MarkCharacterDirty } from '../world/markCharacterDirty.js'
import {
  createRoomPlayerByIdResolver,
  createRoomPlayerResolver,
  resolveRoomCreature,
  type RoomCreatureResolver,
  type RoomPlayerByIdResolver,
  type RoomPlayerResolver,
} from '../world/roomTargetResolvers.js'
import { type TryMoveBaseDeps } from '../world/tryMove.js'
import { createMarkObjectDeleted } from '../save/markObjectDeleted.js'
import type { MoveBaseDeps } from './handlers/move.js'
import type { TrainHandlerDeps } from './handlers/train.js'
import type { StudyHandlerDeps } from './handlers/study.js'
import { createPresenceBroadcaster } from './presenceBroadcaster.js'
import { assembleLiveEntry, wrapLiveEntryWithCombat } from './liveEntryWiring.js'
import { isolateRoomHooks } from './isolatedRoomHooks.js'
import type { ReleaseStealth } from './stealthRelease.js'
import { createRoomBroadcast } from './roomBroadcast.js'
import { createRoomChangedNotifier } from './roomChangedNotifier.js'
import { createRoomViewSources } from './roomViewSources.js'
import { createCombatStateNotifier } from './combatStateNotifier.js'
import { createWanderNoticeNotifier } from './wanderNoticeNotifier.js'
import {
  createCreatureRemovedHandler,
  createReleaseEnmityCleanup,
} from './enmityLifecycleWiring.js'
import { createLiveSessionLifecycleAdapter } from './liveSessionLifecycleAdapter.js'
import { assembleDeathSeams } from './assembleDeathSeams.js'
import { createTickAwardCollector } from './tickAwardCollector.js'
import { createStatusGrant } from './statusGrant.js'
import { assembleAndBindCombatTick, assembleAndBindHealthPulse } from './tickHandlerWiring.js'
import type { UpDmgExpire } from './upDmgExpiry.js'
import { assembleUpDmg } from './upDmgWiring.js'
import type { AttackHandlerDeps, CastHandlerDeps } from './handlers/combatHandlerDeps.js'
import type { FleeHandlerDeps } from './handlers/flee.js'
import type { HideHandlerDeps } from './handlers/hide.js'
import type { HideItemHandlerDeps } from './handlers/hideItem.js'
import { createReadCooldowns, type ReadCooldowns } from './readCooldowns.js'
import { createPickCooldowns, type PickCooldowns } from './pickCooldowns.js'
import type { OptionsHandlerDeps } from './handlers/options.js'
import type { UpDmgHandlerDeps } from './handlers/upDmg.js'
import { assembleStealth, assembleCombatCommands } from './combatCommandDeps.js'
import type { GetHandlerDeps } from './handlers/get.js'
import { assembleItemCommandDeps, type ItemCommandDeps } from './itemCommandDeps.js'
import { systemWallClockMs } from './infoDeps.js'
import { createPlayTimeLedger } from './playTimeWiring.js'
import type { InventoryHandlerDeps } from './handlers/inventory.js'
import type { LiveWorldBinding } from './liveWorldBinding.js'
import type { SessionLifecyclePort } from './sessionLifecyclePort.js'
import type { LiveWorldWiringBundle } from './liveWorldWiringBundle.js'
import type { FollowRegistry } from '../group/followRegistry.js'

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
 * 진입 코어에 전투상태 등록·정리를 덧씌우는 래퍼는 `liveEntryWiring.ts`의 `wrapLiveEntryWithCombat`로 옮겨 갔다 —
 * 이 팩토리는 그 래퍼를 1회 호출해 `entry`를 만든다.
 *
 * 단일 공유 불변식(#3): entry(진입 코어)·liveRegistry는 hydrate/place(liveWorldBinding)·이동(moveDeps)·
 * 종료 정리(lifecyclePort.release)·발화자 방 해석(resolveRoom)이 **동일 인스턴스**를 배후에 둬야 상태가
 * 분기하지 않는다. 팩토리가 entry를 1회 생성해 네 소비자에 같은 참조를 전달한다. 같은 이유로 점유자 이름
 * 리졸버(resolveCharacterName)도 1회 생성해 진입·이동 두 world:room 생산자가 같은 참조를 공유한다. 점유자
 * 은신·투명 판정의 flags 리졸버(resolveActorFlags, #247·#229)도 1회 생성해 모든 world:room 생산자(진입·이동·
 * 도망·공격·시전·줍기·관찰자 2b·방 변화 통지·라운드 통지·부활 알림)가 같은 참조를 공유한다 — 생산자마다 판정이 갈리면 숨은 사람이 일부 경로로 샌다.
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
 * 배회 통지기(`world:wandered`)도 같은 방 송신기·flags 리졸버로 1회 만든다 — flags 리졸버가 갈리면 투명 몬스터의
 * 퇴장 알림을 받는 사람과 `world:room`에서 그 몬스터를 보던 사람이 달라진다.
 *
 * 플레이어 health-pulse(재생·DoT) 처리기도 1회 조립한다. 공격 핸들러·전투 tick과 **같은 인스턴스**를 공유하는
 * 대상은 라이브·전투 레지스트리·사망 seam(firePlayerDeath)·굴림 seam(defaultCombatRng)·시계(bundle.now)이고,
 * 부활 이동 알림은 presence 방송기·이름 리졸버·방 리졸버·전송 함수·markCharacterDirty를 진입·이동 경로와 같은
 * 참조로 받는다. 전투상태 레지스트리가 갈리면 pulse 재생이 전투 tick이 읽는 hp에 보이지 않고, 사망 seam이
 * 갈리면 DoT 사망만 다른 부활 규칙을 탄다.
 *
 * `registerWebsocket` 조립 경로에서 진입 바인딩은 이 팩토리의 `liveWorldBinding` 하나다.
 */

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
  readonly moveDeps: MoveBaseDeps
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
  /** world:hideItem 연결용 물건 숨기기 의존 — 대기 저장소·굴림 seam이 `hideDeps`와 같은 인스턴스다. */
  readonly hideItemDeps: HideItemHandlerDeps
  /**
   * 두루마리 읽기 대기 저장소(LT_READS, #205 D8) — 1회 만들어 아이템 사용 묶음에 싣는다(#3). 메모리에만 두고
   * 세션 종결을 넘겨 이어진다(서버 재시작이면 사라진다).
   */
  readonly readCooldowns: ReadCooldowns
  /** 자물쇠 따기 대기 저장소(LT_PICKL, #272 D5) — 문 명령 묶음에 싣는다(#3). 읽기 대기처럼 종결을 넘겨 이어진다. */
  readonly pickCooldowns: PickCooldowns
  /** 방 번호 → 라이브 방 리졸버(그래프 조회 단일 인스턴스) — 상점 명령이 창고 방(`roomId + 1`)을 찾는다. */
  readonly resolveRoomById: (roomId: number) => RoomNode | undefined
  /** 아이템 템플릿 인덱스 — 묶음 값 그대로(미지정이면 빈 인덱스). 몬스터 상점 명령 묶음이 소비한다(#277 P3). */
  readonly objectTemplates: ObjectTemplateIndex
  /** 우편 저장소(`mailStore`) — 묶음 값 그대로(없으면 우편 명령 미등록, D8). */
  readonly mailStore?: LiveWorldWiringBundle['mailStore']
  /** 라이브 추종 저장소 — `withFollowGroups`가 1회 만들어 싣는다(없으면 추종·그룹 명령 미등록, D2). */
  readonly followRegistry?: FollowRegistry
  /** 게시판 저장소(`boardStore`) — 묶음 값 그대로(없으면 게시판 명령 미등록, D11). */
  readonly boardStore?: LiveWorldWiringBundle['boardStore']
  /** 메모 저장소(`memoStore`) — 묶음 값 그대로(없으면 메모 명령 미등록, D14). */
  readonly memoStore?: LiveWorldWiringBundle['memoStore']
  /** 사용자정보 저장소(`fingerStore`) — 묶음 값 그대로(없으면 사용자정보 명령 미등록). */
  readonly fingerStore?: LiveWorldWiringBundle['fingerStore']
  /** 관리 명령 저장소(`adminStore`) — 묶음 값 그대로(없으면 관리 명령 미등록). */
  readonly adminStore?: LiveWorldWiringBundle['adminStore']
  /** 투표 저장소(`voteStore`) — 묶음 값 그대로(없으면 투표 명령 미등록). */
  readonly voteStore?: LiveWorldWiringBundle['voteStore']
  /** 패거리 저장소(`familyStore`) — 묶음 값 그대로(없으면 패거리 명령 미등록). */
  readonly familyStore?: LiveWorldWiringBundle['familyStore']
  /** 집 표와 초대 명단 저장소 — 묶음 값 그대로(하나라도 없으면 초대 명령 미등록). */
  readonly houseDirectory?: LiveWorldWiringBundle['houseDirectory']
  readonly houseInviteStore?: LiveWorldWiringBundle['houseInviteStore']
  /**
   * combat:upDmg 연결용 잠력격발 의존(#249). 굴림 seam만 새로 1회 만들고, 만료 정리 루틴은 아래 `upDmgExpiry`와
   * **같은 참조**(D21), 나머지(레지스트리·마킹·by-character 방 리졸버·이름 리졸버·방 송신기·시계·logger)는 기존
   * 인스턴스다(#3).
   */
  readonly upDmgDeps: UpDmgHandlerDeps
  /** 설정·해제 의존(#198) — 레지스트리·마킹만 싣는다. 전투 레지스트리가 없어 전투상태를 다시 조립하지 않는다(D6). */
  readonly optionsDeps: OptionsHandlerDeps
  /**
   * item:get 연결용 줍기 의존. 신규 원재료 없이 위에서 만든 인스턴스(레지스트리·by-character 방 리졸버·
   * markCharacterDirty·이름 리졸버·방 송신기·시계·logger)를 그대로 재사용해 1회 조립한다(#3).
   */
  readonly getDeps: GetHandlerDeps
  /** 아이템 명령 공용 묶음(D13) — `getDeps`와 같은 참조에 학습 경로와 같은 툼스톤 마킹을 더 싣는다(#3). */
  readonly itemDeps: ItemCommandDeps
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
  /** 세션 종료 수명 어댑터(전투상태 되쓰기 → markCharacterDirty → 싸움 상태 기억 지움 → release(적대 정리 → 점유 해제 → 남은 대기 기억 → 전투상태 제거)). liveWorldBinding.entry.release와 같은 인스턴스를 배후에 둔다. */
  readonly lifecyclePort: SessionLifecyclePort
  /**
   * characters 전체 문서 스냅샷 seam(bundle.markDirty를 1회 감싼 단일 인스턴스). moveDeps·lifecyclePort가
   * 같은 인스턴스를 공유하며, 후속 라이브 호출처(train 등)도 이것을 소비한다.
   */
  readonly markCharacterDirty: MarkCharacterDirty
  /** 가 본 방 기록기 — 진입 훅·재접속·사망 부활·`봐`·`지도`가 같은 참조를 쓴다(#3). 묶음에 지역 배치가 없으면 없다. */
  readonly recordExploredRoom?: RecordExploredRoom
  /** 묶음의 지역 배치. 없으면 `map:view`를 등록하지 않는다. */
  readonly worldMap?: LiveWorldWiringBundle['worldMap']
  /** 발화자(characterId) 현재 방 리졸버 — 방 채널 어댑터가 fan-out 대상 방을 얻는 데 쓴다. */
  readonly resolveRoom: (characterId: string) => RoomNode | undefined
  /**
   * 은신 해제 헬퍼(#247, 단일 인스턴스) — hidden이 남아 있으면(만료 포함) 풀어 교체 등록·마킹하고 같은 방
   * 관찰자에게 `revealed`를 보낸다. 해제 지점 명령 deps가 같은 참조를 싣는다(#3). ★ 반환 엔트리를 이후 단계에서
   * 써야 하고, undefined(미등록)면 `releaseStealth(id) ?? live`로 폴백한다.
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
  /**
   * 잠력격발 만료 정리 루틴(#249, 단일 인스턴스) — 만료 슬롯 처리기와 잠력격발 명령 핸들러(판정 전 "만료 우선",
   * D21)가 같은 참조를 쓴다(#3). 라이브·전투 레지스트리·markCharacterDirty·전송 함수는 위 인스턴스를 공유한다.
   */
  readonly upDmgExpiry: UpDmgExpire
}

/** 묶음에 템플릿 인덱스가 없을 때의 빈 인덱스 — 모든 판매 칸이 매진이 된다(`objectTemplates` JSDoc). */
const EMPTY_OBJECT_TEMPLATES: ObjectTemplateIndex = new Map()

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
  const markCharacterDirty = createMarkCharacterDirty(
    bundle.markDirty,
    bundle.now,
    systemWallClockMs,
  )

  // objects 라우트 툼스톤 마킹 seam — 같은 이유로 **1회** 생성한다(#3). 삭제 호출처가 늘어도
  // (버림·소모품 등) 같은 인스턴스를 나눠 쓴다. 꼬리 이동 seam(`markDirtyRelocating`)으로 조립해
  // tracker 대기 중인 같은 키 upsert 뒤로 툼스톤을 옮긴다(학습 저장 순서, study.ts 헤더 참조).
  // 소비자는 studyDeps와 아이템 명령 묶음(itemDeps) 둘이다. 같은 인스턴스를 `itemDeps.markObjectDeleted`로
  // 노출하고, itemCommandDeps.test.ts가 학습 경로와의 참조 동일성을 단언한다.
  const markObjectDeleted = createMarkObjectDeleted(bundle.markDirtyRelocating)

  // 라이브 전투상태 레지스트리 — **1회** 생성해 진입(place)·공격 핸들러·세션 종료가 공유한다(#3).
  const combatRegistry = createCombatRegistry()

  // 방 뷰 입력 묶음 — **1회** 생성해 모든 소비자가 같은 리졸버 참조를 나눈다(#3, ws/roomViewSources.ts).
  const roomViewSources = createRoomViewSources({
    liveRegistry: bundle.liveRegistry,
    now: bundle.now,
    currentHour: bundle.currentHour,
    worldMap: bundle.worldMap,
    resolveRoom: resolveRoomById,
  })
  const { resolveCharacterName, resolveActorFlags } = roomViewSources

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
      ...roomViewSources,
      logger: bundle.logger,
    }),
  )

  // 배회 통지기 — 위 방 송신기·flags 리졸버 인스턴스로 만들어 꽂는다(#3). 통지기는 던지지 않는다.
  bundle.bindCreatureWandered?.(
    createWanderNoticeNotifier({ sendToRoom, resolveActorFlags, logger: bundle.logger }),
  )

  // 가 본 방 기록기 — 방 뷰와 같은 시야 입력으로 **1회** 만든다(#3).
  const recordExploredRoom =
    bundle.worldMap === undefined
      ? undefined
      : createExplorationRecorder({
          worldMap: bundle.worldMap,
          liveRegistry: bundle.liveRegistry,
          sightSources: roomViewSources,
          markCharacterDirty,
          logger: bundle.logger,
        })

  // 방 훅 격리 — **1회** 감싸 진입 코어와 이동 seam이 같은 참조를 쓴다(#3). 훅이 던져도 이동·접속·해제가 끝난다.
  // 들어올 때 가 본 방도 기록한다.
  const roomHooks = isolateRoomHooks(bundle, bundle.logger, recordExploredRoom)

  // 진입 코어 — 단일 인스턴스로 생성해 liveWorldBinding·lifecyclePort가 공유한다(#3). 'characters' 좁힘은 조립 쪽 1곳.
  const entryCore = assembleLiveEntry(bundle, {
    resolveRoom: resolveRoomById,
    broadcastJoin: presence.broadcastJoin,
    broadcastLeave: presence.broadcastLeave,
    ...roomHooks,
    recordExploredRoom,
  })

  // 몬스터별 데미지 원장 라우터 — **1회** 생성해 공격 누적(attackDeps.ledgers)과 사망 분배
  // (fireCreatureDeath 내부)가 같은 참조를 쓴다. 두 인스턴스로 갈리면 사망 시점에 읽는 원장이 비어
  // 기여자 게이트(`ledger.get(id) > 0`)가 전부 탈락하고 보상이 조용히 0이 된다(assembleDeathSeams 헤더).
  // 진입 래퍼(`entry.release`의 G2c 정리)도 같은 인스턴스를 쓰므로 그 선언보다 앞에서 만든다.
  const ledgers = createCreatureLedgers()

  // 비사망 소멸 핸들러 — 위 원장 라우터 인스턴스로 만들어 꽂는다(#3).
  bundle.bindCreatureRemoved?.(createCreatureRemovedHandler(ledgers, bundle.logger))

  // 세션 종결 적대 정리 — 같은 원장 라우터로 1회 만들어 진입 래퍼(`wrapLiveEntryWithCombat`)의 `release`가 부른다(G2c).
  const clearEnmity = createReleaseEnmityCleanup(bundle.worldGraph, ledgers, bundle.logger)

  // 발화자 방 리졸버(by-character): registry로 라이브 엔트리를 찾고 currentRoom(단일 출처)으로 방을 얻는다.
  const resolveRoom = (characterId: string): RoomNode | undefined => {
    const live = bundle.liveRegistry.get(characterId)
    if (live === undefined) return undefined
    return bundle.worldGraph.get(live.character.currentRoom)
  }

  // 숨어·은신 조립(#247, hideWiring.ts) — 대기 저장소·굴림 seam(공격과 같은 mrand)·해제 헬퍼를 **1회씩** 만든다.
  // 대기는 메모리에만 두고 세션 종결을 넘겨 이어진다. 굴림·해제 헬퍼는 이동 seam과 해제 지점 명령 deps가 같은 참조를 쓴다(#3).
  const sharedParts = {
    liveRegistry: bundle.liveRegistry,
    combatRegistry,
    markCharacterDirty,
    now: bundle.now,
    resolveRoom,
    ...roomViewSources,
    sendToRoom,
    presence,
    logger: bundle.logger,
  }
  const hide = assembleStealth(sharedParts)
  const { releaseStealth } = hide
  const readCooldowns = createReadCooldowns()
  const pickCooldowns = createPickCooldowns()

  const entry = wrapLiveEntryWithCombat(entryCore, {
    combatRegistry,
    now: bundle.now,
    logger: bundle.logger,
    clearEnmity,
    combatTimers: createCombatTimerMemory(),
  })

  // 방 스코프 플레이어 리졸버 — 위 이름·flags 리졸버를 감싸 **1회 생성**한다(#3의 확장). 지목 경로가 표시
  // 경로(world:room 생산자)와 같은 클로저를 배후에 둬야 "보이는 이름"과 "지목되는 이름"이 갈리지 않는다(투명 게이트 #229).
  const resolveRoomPlayer = createRoomPlayerResolver(resolveCharacterName, resolveActorFlags)
  // id 지목 플레이어 리졸버도 같은 이름 리졸버로 1회 생성한다 — 후보 자격(이름 해석)이 표시 경로와 갈리지 않는다.
  const resolveRoomPlayerById = createRoomPlayerByIdResolver(
    resolveCharacterName,
    resolveActorFlags,
  )

  // 싸움 상태 통지기 — 방 뷰와 같은 시야 입력으로 **1회** 만들어 진입 바인딩, 세션 종결, 틱 슬롯이 공유한다(#3).
  const combatState = createCombatStateNotifier({
    liveRegistry: bundle.liveRegistry,
    resolveRoom,
    sightSources: roomViewSources,
    sendToCharacter,
    logger: bundle.logger,
  })

  const liveWorldBinding: LiveWorldBinding = {
    entry,
    resolveRoom: resolveRoomById,
    ...roomViewSources,
    // 진입 뷰 `character:stats` 유효 최대치 판정 시계 — 배치 래퍼·핸들러와 같은 묶음 시계다.
    now: bundle.now,
    combatState,
  }

  // 이동 방송 seam — 진입 코어와 같은 presence 방송기 인스턴스를 넣는다(moved-out·moved-in).
  // 방 채팅 전파(#6)는 채널 포트가 담당한다. 이동 은신 유지 단계는 위 굴림·해제 헬퍼를 그대로 싣는다.
  const tryMoveDeps: TryMoveBaseDeps = {
    resolveRoom: resolveRoomById,
    currentHour: bundle.currentHour,
    broadcastLeave: presence.broadcastLeave,
    broadcastJoin: presence.broadcastJoin,
    ...roomHooks,
    stealthRng: hide.stealthRng,
    releaseStealth: (actor) => {
      releaseStealth(actor.characterId)
    },
  }
  const moveDeps: MoveBaseDeps = {
    liveRegistry: bundle.liveRegistry,
    tryMoveDeps,
    markCharacterDirty,
    ...roomViewSources,
    now: bundle.now,
    houseDirectory: bundle.houseDirectory,
  }

  // 누적 접속 시간 원장 — **1회** 생성해 슬롯 처리기와 세션 종료 정산이 공유한다(#3, 갈리면 남은 초가 빠진다).
  const playTime = createPlayTimeLedger({
    liveRegistry: bundle.liveRegistry,
    combatRegistry,
    markCharacterDirty,
    wallNowMs: bundle.wallNowMs ?? systemWallClockMs,
    logger: bundle.logger,
  })
  // 세션 종료 수명 어댑터 — release는 진입 코어의 것을 주입해 같은 레지스트리/방을 정리한다(#3). 싸움 상태의 기억을
  // 먼저 지워 뒤 단계가 던져도 남지 않는다.
  // combatRegistry도 같은 인스턴스를 주어 종료 시 전투로 깎인 hp·mp가 캐릭터 문서로 되쓰인다.
  const lifecyclePort = createLiveSessionLifecycleAdapter({
    liveRegistry: bundle.liveRegistry,
    release: (characterId) => {
      combatState.forget(characterId)
      entry.release(characterId)
    },
    markCharacterDirty,
    combatRegistry,
    settlePlayTime: playTime.settle,
  })

  // 연마 의존 — 신규 원재료 없이 기존 seam의 조합이다(레지스트리·by-character 방 리졸버·스냅샷 헬퍼·묶음 시계).
  // moveDeps와 달리 by-roomId 리졸버가 아니라 위의 by-character resolveRoom을 쓰므로 그 선언 뒤에 둔다.
  // 전투 레지스트리는 다른 명령과 같은 인스턴스다 — 입력 hp·mp 조회와 결과 문서 재조립(#249 D13)에 쓴다.
  const trainDeps: TrainHandlerDeps = {
    liveRegistry: bundle.liveRegistry,
    combatRegistry,
    resolveRoom,
    markCharacterDirty,
    // 성공 응답 `character:stats`의 유효 최대치 판정 시계 — 다른 핸들러와 같은 묶음 시계다.
    now: bundle.now,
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

  // 아이템 명령 공용 묶음(D13, itemCommandDeps.ts) — 줍기·버리기·넣기·꺼내기가 공유한다. 이름 리졸버·방 송신기·
  // 툼스톤 마킹은 위에서 1회 만든 인스턴스다(#3).
  // 사망 seam이 이 묶음의 objects 마킹을 같은 참조로 받으므로 사망 seam보다 먼저 조립한다.
  const itemDeps = assembleItemCommandDeps(bundle, {
    resolveRoom,
    markCharacterDirty,
    markObjectDeleted,
    ...roomViewSources,
    sendToRoom,
    releaseStealth,
    combatRegistry,
  })

  // 사망 seam — **1회** 조립한다. 소환·리스폰이 쓰는 alloc·templates는 묶음이 실어 준 worldRuntime
  // 인스턴스를 그대로 넘긴다(bundle.alloc JSDoc — instanceId 충돌 방지). 소환 금화 rng와 소지품 굴림기도
  // 묶음 값을 넘긴다(bundle.creatureRng·bundle.carryRoller JSDoc — 미지정 시 identity·빈손).
  const deathSeams = assembleDeathSeams({
    liveRegistry: bundle.liveRegistry,
    ledgers,
    markCharacterDirty,
    // 수집기 인터페이스가 메서드 선언이라 화살표로 감싸 this 분리를 피한다(동작은 record 그대로).
    onCreatureDeathAwards: (ids, quest) => {
      awardCollector.record(ids, quest)
      openerAwardCollector.record(ids, quest)
    },
    // 공격 판정, 두목이 죽은 뒤의 종전, 패거리 명령이 모두 이 전쟁 상태 하나를 읽는다(#3).
    familyWar: bundle.familyStore?.war,
    creatureDeathDeps: {
      templates: bundle.spawnTemplates,
      alloc: bundle.alloc,
      rng: bundle.creatureRng,
      carryRoller: bundle.carryRoller,
    },
    logger: bundle.logger,
    // 플레이어 사망(§3.5) — 공격 핸들러와 같은 전투 레지스트리·방 해석기, 아이템 명령과 같은 objects
    // 마킹 두 개를 넘긴다(#3). 방 훅은 사망 seam이 스스로 격리하므로 묶음 값 그대로다. 그 훅은 기록하지 않아
    // 기록기를 따로 넘긴다. 전송은 사망 seam이 하지 않는다(seam 헤더 D10).
    playerDeathDeps: {
      resolveRoom: resolveRoomById,
      combatRegistry,
      onRoomEntered: bundle.onRoomEntered,
      onRoomLeft: bundle.onRoomLeft,
      markObjectDirty: itemDeps.markObjectDirty,
      markObjectDeleted,
    },
    recordExploredRoom,
  })

  const { attackDeps, castDeps, fleeDeps } = assembleCombatCommands(sharedParts, {
    deathSeams,
    moveDeps,
    hide,
    resolveRoomPlayer,
    resolveRoomPlayerById,
    ledgers,
    openerAwards: openerAwardCollector,
    sendToCharacter,
    familyWar: bundle.familyStore?.war,
    // 주문의 이동·물건 저장 표시 — 이동 묶음·아이템 묶음과 같은 참조다(#3).
    spellWorld: {
      relocate: tryMoveDeps,
      rooms: () => bundle.worldGraph.values(),
      markObjectDirty: itemDeps.markObjectDirty,
    },
  })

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
    fleeDeps,
    markObjectDirty: itemDeps.markObjectDirty,
    notifierDeps: {
      liveRegistry: bundle.liveRegistry,
      combatRegistry,
      markCharacterDirty,
      // presence 방송기와 같은 참조 — 통지기와 방송기가 같은 전송 함수를 봐야 한다.
      sendToCharacter,
      // presence 방송기에 준 것과 같은 방 송신기 — 4단계 방 뷰를 방 점유자 전원에게 보낸다.
      sendToRoom,
      resolveRoomById,
      ...roomViewSources,
      presence,
      awardedPlayerIds: () => awardCollector.current(),
      takeKillQuests: () => awardCollector.takeQuests(),
      familyWar: bundle.familyStore?.war,
      // 특수공격 상태 부여 — 같은 라이브·전투 레지스트리·시계·영속 마킹 인스턴스를 싣는다(#3).
      grantStatuses: createStatusGrant({
        liveRegistry: bundle.liveRegistry,
        combatRegistry,
        now: bundle.now,
        markCharacterDirty,
      }),
      // 라운드 `character:stats` 유효 최대치 판정 시계 — combatTick과 같은 묶음 시계다.
      now: bundle.now,
      logger: bundle.logger,
    },
  })

  // 잠력격발(#249, upDmgWiring.ts) — 만료 정리 루틴을 1회 만들어 만료 슬롯 처리기와 명령 deps가 같은 참조를 쓴다
  // (#3, D21). 굴림 seam은 공격과 같은 mrand다.
  const { upDmgExpiry, upDmgDeps } = assembleUpDmg(bundle, {
    combatRegistry,
    markCharacterDirty,
    sendToCharacter,
    resolveRoom,
    resolveCharacterName,
    sendToRoom,
    resolveActorFlags,
    mrand: defaultCombatRng,
  })

  // 설정·해제 의존(#198) — 신규 원재료 없이 묶음 레지스트리와 위 마킹 인스턴스만 싣는다(#3, D6).
  const optionsDeps: OptionsHandlerDeps = { liveRegistry: bundle.liveRegistry, markCharacterDirty }

  assembleAndBindHealthPulse(bundle, {
    combatRegistry,
    deathSeams,
    markCharacterDirty,
    sendToCharacter,
    sendToRoom,
    resolveRoomById,
    revival: { ...roomViewSources, presence },
  })
  // 접속 시간 누적 처리기 — 위 수명 어댑터와 같은 원장이다.
  bundle.bindPlayTime?.(() => playTime.tick())
  // 틱 끝의 싸움 상태 검사 — 진입·명령 뒤의 검사와 같은 통지기라 같은 기억과 견준다.
  bundle.bindCombatState?.(() => combatState.syncAll())

  return {
    liveWorldBinding,
    moveDeps,
    trainDeps,
    studyDeps,
    attackDeps,
    castDeps,
    fleeDeps,
    hideDeps: hide.hideDeps,
    hideItemDeps: hide.hideItemDeps,
    readCooldowns,
    pickCooldowns,
    resolveRoomById,
    objectTemplates: bundle.objectTemplates ?? EMPTY_OBJECT_TEMPLATES,
    mailStore: bundle.mailStore,
    boardStore: bundle.boardStore,
    memoStore: bundle.memoStore,
    fingerStore: bundle.fingerStore,
    adminStore: bundle.adminStore,
    voteStore: bundle.voteStore,
    familyStore: bundle.familyStore,
    houseDirectory: bundle.houseDirectory,
    houseInviteStore: bundle.houseInviteStore,
    upDmgDeps,
    optionsDeps,
    getDeps: itemDeps,
    itemDeps,
    inventoryDeps,
    combatRegistry,
    lifecyclePort,
    resolveRoom,
    releaseStealth,
    markCharacterDirty,
    recordExploredRoom,
    worldMap: bundle.worldMap,
    // 크리처 리졸버는 의존이 없어 모듈 함수를 그대로 노출한다(재생성 없음 — 참조가 곧 단일 인스턴스).
    resolveRoomCreature,
    resolveRoomPlayer,
    resolveRoomPlayerById,
    upDmgExpiry,
  }
}

// 방 채널 포트 조립(chat:said 평탄화)·소켓 전송 결합 지점은 roomChannelPortAssembly.ts로 분리했다. 기존 import
// 경로(plugin·테스트)를 깨지 않도록 여기서 다시 내보낸다.
export { assembleRoomChannelPort, createSendToCharacter } from './roomChannelPortAssembly.js'

// 부트 원재료 계약(LiveWorldWiringBundle·LiveWorldLogger)은 liveWorldWiringBundle.ts로 분리했다(타입 전용 —
// tickHandlerWiring과의 순환 방지). 기존 import 경로(app·index·plugin·테스트)를 깨지 않도록 여기서 다시 내보낸다.
export type { LiveWorldLogger, LiveWorldWiringBundle } from './liveWorldWiringBundle.js'
