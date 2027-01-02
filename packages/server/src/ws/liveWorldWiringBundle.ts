import type { Character, ObjectInstance, RoomNode } from 'shared'
import type { EntryLogger } from '../world/entryLogger.js'
import type { LiveCharacterRegistry } from '../world/liveCharacterRegistry.js'
import type { InstanceIdAllocator, SpawnTemplateIndex } from '../world/spawn.js'
import type { CarryRoller, CreatureRng } from '../world/creatureFactory.js'
import type { ObjectTemplateIndex } from '../items/objectTemplate.js'
import type { OnCombatTick, OnCreatureRemoved } from '../world/creatureTick.js'
import type { HealthPulseHandler } from '../world/healthPulseBinding.js'
import type { UpDmgExpiryHandler } from '../world/upDmgExpiryBinding.js'
import type { OnRoomChanged } from '../world/roomChangedBinding.js'
import type { OnCreatureWandered } from '../world/wanderNoticeBinding.js'
import type { MoveActor } from '../world/moveTypes.js'
import type { RawMarkDirty } from '../save/markObjectDeleted.js'
import type { MailStore } from '../mail/mailStore.js'
import type { BoardStore } from '../board/boardStore.js'
import type { MemoStore } from '../memo/memoStore.js'
import type { FingerStore } from '../finger/fingerStore.js'
import type { AdminStore } from '../admin/adminStore.js'
import type { VoteStore } from '../repo/voteRepository.js'
import type { CombatStateHandler } from '../world/combatStateBinding.js'
import type { PlayTimeHandler } from '../world/playTimeBinding.js'
import type { FamilyStore } from '../family/familyStore.js'
import type { HouseDirectory } from '../house/houseDirectory.js'
import type { HouseInviteStore } from '../repo/houseRepository.js'
import type { WorldMap } from '../world/worldMap.js'

/**
 * 라이브 월드 부트 원재료 계약 — index.ts boot가 조립하는 `LiveWorldWiringBundle`과 그 logger seam.
 * `liveWorldWiring.ts`가 이 타입을 다시 내보내 기존 import 경로는 그대로다. 하위 조립 모듈
 * (`tickHandlerWiring.ts`)이 팩토리(`liveWorldWiring.ts`)를 거치지 않고 이 타입을 직접 가져오게 해
 * 두 모듈 사이의 순환 import를 끊는다. 타입 전용이라 런타임 코드가 없고 `ws/` 모듈을 import하지 않는다.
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
  /**
   * MSUMMO 소환 소지품 굴림 seam. 사망 seam의 소환이 소비한다(`CreatureDeathDeps.carryRoller`).
   *
   * boot는 worldRuntime에 넘긴 것과 **같은 인스턴스**를 싣는다. 미지정 시 소환 몬스터는 빈손이다.
   */
  readonly carryRoller?: CarryRoller
  /**
   * 아이템 템플릿 인덱스 — 몬스터 상점 명령(선택·구입)이 판매 항목(`carry`) 해석과 새 물건 생성에 쓴다(#277 P3).
   *
   * boot는 저장소(`ObjectRepository`)·소지품 굴림기(`carryRoller`)에 넘긴 것과 **같은 인스턴스**를 싣는다.
   * 미지정 시 빈 인덱스다 — 모든 판매 칸이 해석 실패(매진)가 된다.
   */
  readonly objectTemplates?: ObjectTemplateIndex
  /**
   * 우편 저장소 — 편지 저장소와 받는 사람 이름 조회를 묶은 것(post-office-mail D8, OQ7).
   *
   * 없으면 우편 명령을 등록하지 않고 접속 편지 알림도 없다. 3b(room-bulletin-boards)가 같은 자리에
   * `boardStore?`를 더한다.
   */
  readonly mailStore?: MailStore
  /**
   * 게시판 저장소 — 게시물 컬렉션과 번호 카운터(room-bulletin-boards D11).
   *
   * 없으면 게시판 명령을 등록하지 않는다(`봐`의 게시판 분기도 일반 묘사로 간다).
   */
  readonly boardStore?: BoardStore
  /**
   * 메모 저장소 — 메모 컬렉션과 받는 사람 이름 조회를 묶은 것(offline-memo-notes D14).
   *
   * 없으면 메모 명령을 등록하지 않고 접속 때 메모 전달도 없다.
   */
  readonly memoStore?: MemoStore
  /** 사용자정보 저장소 — 캐릭터 프로필·최근 편지 시각 조회 묶음(user-finger-lookup D6). 없으면 명령 미등록. */
  readonly fingerStore?: FingerStore
  /** 관리 명령 저장소 — 계정의 역할 조회와 기록 로거(essential-admin-commands §3.2). 없으면 명령 미등록. */
  readonly adminStore?: AdminStore
  /** 투표 저장소 — 안건 읽기와 투표 읽기·쓰기(vote-booth-ballot §3.3). 없으면 투표 명령 미등록. */
  readonly voteStore?: VoteStore
  /** 패거리 저장소 — 패거리·소속 문서와 표 캐시(family-guild-membership §3.1). 없으면 명령 미등록, 접속 정리 없음. */
  readonly familyStore?: FamilyStore
  /**
   * 집 번호와 초대 명단의 표(private-house-invite §3.2). 게이트·접속 배치·초대 명령이 이 인스턴스를 함께 쓴다.
   * 없으면 번호 0과 빈 명단으로 보고, 초대 명령을 등록하지 않는다.
   */
  readonly houseDirectory?: Pick<
    HouseDirectory,
    'houseIdOf' | 'isInvited' | 'invitesOf' | 'replaceInvites'
  >
  /** 초대 명단 저장소. 없으면 초대 명령 미등록. */
  readonly houseInviteStore?: HouseInviteStore
  /** 지역 배치(region-map-exploration 스펙 §3.1). 없으면 가 본 방을 기록하지 않고 옆방 이름도 싣지 않는다. */
  readonly worldMap?: WorldMap
  /** 변경 엔티티 side registry 기록 — 이동 write-behind·종료 정리가 소비한다(실 flush는 저장 스케줄러). */
  readonly markDirty: (collection: string, id: string, snapshot: unknown) => void
  /**
   * 꼬리 이동 마킹 seam(`SaveEngine.markDirtyRelocating`) — 같은 키가 tracker에 대기 중이면 꼬리로
   * 옮겨 다시 마킹한다. objects 툼스톤 seam(`markObjectDeleted`)과 아이템 명령 묶음의 컨테이너 문서 seam
   * (`markObjectDirtyRelocating`, `itemCommandDeps.ts`)이 소비한다.
   *
   * markDirty의 선택 4번째 인자가 아니라 **별도의 필수 필드**인 이유: 3인자 위임 람다
   * `(c, i, s) => saveEngine.markDirty(c, i, s)`는 선택 인자를 조용히 버린 채 타입 검사를 통과한다.
   * 필수 필드면 부팅·하네스 조립에서 빠뜨린 것이 컴파일 오류가 된다.
   */
  readonly markDirtyRelocating: RawMarkDirty
  /**
   * 미영속 스냅샷 조회 seam(`SaveEngine.peekPending`). 원시 `(collection, id)` 형태로 싣고, 진입 조립이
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
  /**
   * 금화 fence 해제 대기 seam(`SaveEngine.whenUnfenced`). 원시 형태로 싣고 진입 조립이 'characters'로 좁힌다.
   * **필수 필드다** — 누락하면 은행 트랜잭션 중 재진입이 커밋 전 금화를 읽는다.
   */
  readonly whenUnfenced: (collection: string, id: string) => Promise<void>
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
   * 플레이어 health-pulse 지연 바인딩 슬롯의 `bind`(선택). 팩토리가 조립한 처리기를 1회 꽂는다 — 2회 바인딩
   * 금지 계약은 `world/lateBinding.ts`, 슬롯 생성·등록은 `world/healthPulseBinding.ts` 헤더. 없으면 처리기를
   * 꽂지 않는다(재생·DoT 없음).
   */
  readonly bindHealthPulse?: (handler: HealthPulseHandler) => void
  /**
   * 잠력격발 만료 지연 바인딩 슬롯의 `bind`(선택, #249). 팩토리가 공유 만료 정리 루틴으로 조립한 슬롯 처리기를
   * 1회 꽂는다 — 2회 바인딩 금지 계약은 `world/lateBinding.ts`, 슬롯 생성·등록 순서(creatureTick 앞, D19)는
   * `world/upDmgExpiryBinding.ts` 헤더와 `world/registerWorldSlots.ts`. 없으면 처리기를 꽂지 않는다(만료 정리·통지 없음,
   * 투영은 `now` 기준이라 비활성은 그대로).
   */
  readonly bindUpDmgExpiry?: (handler: UpDmgExpiryHandler) => void
  /**
   * 비사망 소멸 지연 바인딩 슬롯의 `bind`(선택). 팩토리가 공유 원장 라우터로 조립한 원장 폐기 핸들러를 1회
   * 꽂는다 — 2회 바인딩 금지 계약은 `world/lateBinding.ts`, 슬롯 생성은 `world/creatureRemovedBinding.ts` 헤더.
   * 없으면 핸들러를 꽂지 않는다(배회로 사라진 몬스터의 원장이 남는다).
   */
  readonly bindCreatureRemoved?: (handler: OnCreatureRemoved) => void
  /**
   * 방 표시 변화 지연 바인딩 슬롯의 `bind`(선택). 팩토리가 공유 방 송신기·이름 리졸버로 조립한 `world:room`
   * 재전송 핸들러(`ws/roomChangedNotifier.ts`)를 1회 꽂는다 — 2회 바인딩 금지 계약은
   * `world/lateBinding.ts`, 슬롯 생성은 `world/roomChangedBinding.ts` 헤더. 없으면 핸들러를 꽂지 않는다
   * (wander-out·random 스폰 뒤 같은 방 플레이어 화면이 다음 이동 전까지 갱신되지 않는다).
   */
  readonly bindRoomChanged?: (handler: OnRoomChanged) => void
  /**
   * 배회 통지 지연 바인딩 슬롯의 `bind`(선택). 팩토리가 공유 방 송신기·flags 리졸버로 조립한 `world:wandered`
   * 전송 핸들러(`ws/wanderNoticeNotifier.ts`)를 1회 꽂는다 — 2회 바인딩 금지 계약은 `world/lateBinding.ts`,
   * 슬롯 생성은 `world/wanderNoticeBinding.ts` 헤더. 없으면 핸들러를 꽂지 않는다(배회 몬스터가 오고 떠나도
   * 로그에 줄이 없다).
   */
  readonly bindCreatureWandered?: (handler: OnCreatureWandered) => void
  /**
   * 누적 접속 시간 지연 바인딩 슬롯의 `bind`(선택) — 2회 바인딩 금지 계약은 `world/lateBinding.ts`, 슬롯은
   * `world/playTimeBinding.ts` 헤더. 없으면 누적·정산이 없다.
   */
  readonly bindPlayTime?: (handler: PlayTimeHandler) => void
  /**
   * 싸움 상태 지연 바인딩 슬롯의 `bind`(선택) — 2회 바인딩 금지 계약은 `world/lateBinding.ts`, 슬롯은
   * `world/combatStateBinding.ts` 헤더. 없으면 틱 끝의 검사가 없어 남이 바꾼 상태는 본인의 다음 명령 뒤에 간다.
   */
  readonly bindCombatState?: (handler: CombatStateHandler) => void
  /** 누적 접속 시간 벽시계(epoch ms, 테스트 seam). 기본은 `systemWallClockMs`다. */
  readonly wallNowMs?: () => number
}
