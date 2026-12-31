import type { RoomNode } from 'shared'
import { createActiveSet, type ActiveSet } from './activeSet.js'
import {
  createInstanceIdAllocator,
  loadSpawnTemplates,
  respawnPermCreatures,
  type SpawnTemplateIndex,
  type InstanceIdAllocator,
} from './spawn.js'
import { createCreatureTick, type OnCombatTick, type OnCreatureRemoved } from './creatureTick.js'
import type { AutonomicRng } from './autonomic.js'
import { createRandomSpawn, type SpawnRng } from './randomSpawn.js'
import {
  createInvasion,
  loadInvasionEvents,
  type InvasionEvent,
  type InvasionRng,
  type SpawnBroadcast,
} from './invasion.js'
import type { CarryRoller, CreatureRng } from './creatureFactory.js'
import type { WorldTickSlot } from './worldClock.js'
import type { MoveActor } from './moveTypes.js'
import type { OnRoomChanged } from './roomChangedBinding.js'
import type { OnCreatureWandered } from './wanderNoticeBinding.js'
import { checkRoomExits } from './checkExits.js'

/**
 * 월드 런타임 컴포지션 팩토리 — G1~G4 조각(활성 집합·크리처 tick·스폰 3트리거·entry/leave 훅)을
 * 하나의 연결 단위로 조립한다(플랜 Story 6).
 *
 * index.ts boot는 커버리지 제외 연결 코드라, 연결 로직을 테스트 가능한 이 팩토리로 추출하고 index.ts는
 * `createWorldRuntime(...)` 호출과 슬롯 register만 남기는 얇은 glue로 둔다. 팩토리는 슬롯 배열과
 * onRoomEntered/onRoomLeft 훅, 활성 집합을 반환한다.
 *
 * now 도메인 단일 출처: onRoomEntered의 activate/respawn `now`는 creatureTick의 tickSec와 동일 tick
 * 도메인이어야 재생 소급 baseline 클램프(Story 3)가 성립한다. 그래서 `deps.now`(index.ts가
 * `() => worldClock.currentTick()`을 주입)를 훅 `now`의 단일 소스로 쓰고, 자체 tick 미러를 두지 않는다.
 *
 * D7 준수: 단일 `alloc`(방별 monotonic idx 발급기)을 훅 리스폰·randomSpawn·invasion이 공유한다 —
 * 별도 발급기를 두면 같은 방에서 idx가 충돌한다. worldGraph의 pristine creatures.length로 seed한다.
 *
 * 방 활성화: index.ts boot와 ws/liveWorldWiring.ts가 세션 진입/퇴장과 이동(tryMove)을 onRoomEntered/
 * onRoomLeft에 연결한다. 플레이어가 들어온 방이 활성화되고, 점유 방에서 creatureTick과 random 슬롯이
 * 실행된다. 방이 비면 비활성화되어 그 방의 몬스터는 동결된다. 입장 훅은 활성화 + perm 리스폰 + 출구
 * 재설정(check_exits, 들어온 방 하나만)을 오라클 add_ply_rom 순서대로 한다.
 *
 * 확률 seam: deps로 `spawnRng`·`creatureRng`·`autonomicRng`·`invasionRng`와 소지품 굴림기 `carryRoller`를
 * 받는다. 미주입 시 각 슬롯 모듈의 결정적 기본값(defaultSpawnRng·identity·neverFireRng·defaultInvasionRng·
 * 빈손)을 쓴다. boot는 `createWorldRngs(defaultCombatRng)`로 앞의 세 개만 주입하고 `invasionRng`는 주입하지
 * 않는다(침공 꺼짐). `carryRoller`는 perm 리스폰(값 변동 없음)과 random 배회(값 ±10% 변동)에만 넘긴다.
 * 그 밖의 deps는 전투·방송 seam(onCombatTick·onCreatureRemoved·onCreatureWandered·onRoomChanged·
 * broadcast)과 테스트 격리용 주입(templates·events·worldRoot)이다.
 */
export interface WorldRuntimeDeps {
  /** 훅 `now` 단일 소스 — index.ts가 `() => worldClock.currentTick()`을 주입한다. */
  readonly now: () => number
  /** 스폰 템플릿 인덱스(기본: creatures.json 로드). 테스트가 합성 인덱스를 주입한다. */
  readonly templates?: SpawnTemplateIndex
  /** 침공 이벤트 목록(기본: events.json 로드). 테스트가 합성 이벤트를 주입한다. */
  readonly events?: readonly InvasionEvent[]
  /** data/world 루트 오버라이드(테스트 격리) — templates·events 미주입 시 로드 경로에 전달. */
  readonly worldRoot?: string
  /** 금화 랜덤화 seam(기본 결정적 identity) — 리스폰·random 스폰이 공유한다(침공은 랜덤화하지 않는다). */
  readonly creatureRng?: CreatureRng
  /**
   * 소지품 굴림 seam(기본 빈손). perm 리스폰과 random 배회가 공유하고, 침공에는 넘기지 않는다(D4 — 오라클
   * 침공은 load_crt 뒤 바로 add_crt_rom). boot는 라이브 묶음의 소환 경로와 같은 인스턴스를 넘긴다.
   */
  readonly carryRoller?: CarryRoller
  /**
   * random 배회 진입 확률 seam(traffic 게이트·후보 선택·그룹 크기). 미주입 시 `defaultSpawnRng`
   * (결정적으로 실행되지 않음 — traffic 게이트 항상 실패)라 random 슬롯이 조용하다. boot는 `createWorldRngs`로
   * 만든 프로덕션 seam을 주입한다.
   */
  readonly spawnRng?: SpawnRng
  /**
   * invasion 방/몬스터 선택 mrand seam. 미주입 시 `defaultInvasionRng`(항상 범위 min)이라 결정적으로
   * **동일 방에 집중**된다. 주입될 때만 invasion 슬롯이 register된다. boot는 주입하지 않는다 — 침공은 상한
   * 없이 주기마다 무조건 스폰하고 전역 방송 seam도 없어, 상한·방송과 함께 후속 이슈로 켤 때까지 꺼 둔다.
   */
  readonly invasionRng?: InvasionRng
  /**
   * scavenge 15%·wander-out traffic% 굴림 seam — creatureTick의 `rng`로 넘긴다. 미주입 시 creatureTick
   * 기본 `neverFireRng`(결정적으로 실행되지 않음)라 scavenge·wander-out이 일어나지 않는다.
   */
  readonly autonomicRng?: AutonomicRng
  /** §3.5 게이트 통과 몬스터 전투 디스패치(기본 no-op, E6이 대체). */
  readonly onCombatTick?: OnCombatTick
  /**
   * 비사망 소멸(wander-out) 통지(기본 no-op). boot는 `createCreatureRemovedBinding()` 슬롯의 참조를 넘기고,
   * 원장 폐기 핸들러는 라이브 월드 조립이 나중에 꽂는다(`creatureRemovedBinding.ts` 헤더).
   */
  readonly onCreatureRemoved?: OnCreatureRemoved
  /**
   * 배회 통지(기본 no-op) — creatureTick(wander-out의 퇴장)과 randomSpawn(등장)에 **같은 참조**를 넘긴다.
   * boot는 `createCreatureWanderedBinding()` 슬롯의 참조를 넘긴다(`wanderNoticeBinding.ts` 헤더). 배회가 아닌
   * 침공 슬롯과 perm 리스폰(`onRoomEntered`)에는 넘기지 않는다.
   */
  readonly onCreatureWandered?: OnCreatureWandered
  /**
   * 방 표시 변화 통지(기본 no-op) — creatureTick(wander-out·scavenge)과 randomSpawn(배회 진입)에 **같은 참조**를
   * 넘긴다. boot는 `createRoomChangedBinding()` 슬롯의 참조를 넘기고, 방 점유자에게 `world:room`을 다시 보내는
   * 핸들러는 라이브 월드 조립이 나중에 꽂는다(`roomChangedBinding.ts` 헤더).
   *
   * 침공 슬롯에는 넘기지 않는다. 침공은 boot에서 꺼져 있고(`invasionRng` 미주입), 켤 때는 상한·전역 방송 seam과
   * 함께 침공 방의 표시 갱신도 설계해야 한다 — 그때 이 참조를 `createInvasion`에 넘기는 것으로 닫는다.
   * perm 리스폰(`onRoomEntered`)도 넘기지 않는다 — 틱 경로가 아니라 입장 경로이고, 입장자 본인은 이동·진입
   * 경로가 리스폰 뒤의 방 뷰를 따로 받는다(이미 그 방에 있던 점유자의 갱신은 이 통지의 범위 밖이다).
   */
  readonly onRoomChanged?: OnRoomChanged
  /** invasion 방송 seam(기본 no-op, E7이 전역 방송으로 대체). */
  readonly broadcast?: SpawnBroadcast
}

/** 컴포지션 산출물 — boot가 register할 슬롯 + tryMove가 연결할 훅 + 활성 집합. */
export interface WorldRuntime {
  /** WorldClock에 register할 슬롯(creatureTick·randomSpawn·이벤트당 invasion). */
  readonly slots: WorldTickSlot[]
  /** tryMove join 경로 연결용 entry-hook(활성화 + perm 리스폰 + 출구 재설정). */
  readonly onRoomEntered: (room: RoomNode, actor: MoveActor) => void
  /** tryMove leave 경로 연결용 leave-hook(빈 방 비활성화). */
  readonly onRoomLeft: (room: RoomNode, actor: MoveActor) => void
  /** 활성 집합(테스트·후속 조회용). */
  readonly activeSet: ActiveSet
  /**
   * 방별 monotonic idx 발급기(D7). perm·random·invasion 3경로가 이미 공유하며, E6이 전투 사망을
   * 연결할 때 `onCreatureDeath`/`onDeathSummon`이 **이 동일 인스턴스**를 재사용해야 소환 몬스터
   * instanceId가 스폰 몬스터와 충돌하지 않는다(별도 발급기 생성 시 방별 `n`부터 중복 발급). D7 4경로
   * 공유 계약을 조립 지점에서 닫기 위해 노출한다.
   */
  readonly alloc: InstanceIdAllocator
  /** 스폰 템플릿 인덱스(팩토리 (b) 조회). E6 death seam이 소환 대상 조회에 재사용한다. */
  readonly templates: SpawnTemplateIndex
}

export function createWorldRuntime(
  worldGraph: Map<number, RoomNode>,
  deps: WorldRuntimeDeps,
): WorldRuntime {
  const activeSet = createActiveSet()
  // pristine creatures.length로 방별 seed(D7) — 로드 직후·어떤 tick도 일어나기 전 전 방을 seed한다.
  const alloc = createInstanceIdAllocator(worldGraph.values())
  const templates = deps.templates ?? loadSpawnTemplates(deps.worldRoot)
  const events = deps.events ?? loadInvasionEvents(deps.worldRoot)

  const creatureTick = createCreatureTick({
    activeSet,
    rng: deps.autonomicRng,
    onCombatTick: deps.onCombatTick,
    onCreatureRemoved: deps.onCreatureRemoved,
    onCreatureWandered: deps.onCreatureWandered,
    onRoomChanged: deps.onRoomChanged,
  })
  const randomSpawn = createRandomSpawn({
    rooms: () => activeSet.activeRooms(),
    templates,
    alloc,
    rng: deps.spawnRng,
    creatureRng: deps.creatureRng,
    carryRoller: deps.carryRoller,
    onCreatureWandered: deps.onCreatureWandered,
    onRoomChanged: deps.onRoomChanged,
  })
  const invasionSlots = createInvasion({
    events,
    resolveRoom: (roomId) => worldGraph.get(roomId),
    templates,
    alloc,
    rng: deps.invasionRng,
    broadcast: deps.broadcast,
  })

  // invasion 슬롯은 **실 invasionRng가 주입될 때만** boot register 대상에 포함한다(adversarial 결정).
  // invasion은 확률 게이트 없이 주기마다 무조건 count 스폰하므로, 기본 stub(항상 min)이면 고정 방에
  // 결정적 누적된다. boot는 invasionRng를 주입하지 않아 침공은 꺼져 있다(상한·전역 방송과 함께 후속
  // 이슈로 켠다) — 슬롯 자체는 조립·테스트되며 rng 주입 시 즉시 활성화된다.
  const slots: WorldTickSlot[] =
    deps.invasionRng !== undefined
      ? [creatureTick, randomSpawn, ...invasionSlots]
      : [creatureTick, randomSpawn]

  // perm 리스폰 deps는 boot-once 안정값이라 훅 밖에서 1회만 구성한다(입장마다 재할당 회피).
  const permRespawnDeps = { templates, alloc, rng: deps.creatureRng, carryRoller: deps.carryRoller }
  // entry-hook: 활성화 + perm due 리스폰 + 출구 재설정. now는 deps.now()(creatureTick tickSec와 동일
  // 도메인). 오라클 add_ply_rom(room.c:20-50) 순서대로 perm 리스폰 뒤에 check_exits를 같은 now로 부른다.
  const onRoomEntered = (room: RoomNode, _actor: MoveActor): void => {
    const now = deps.now()
    activeSet.activate(room, now)
    respawnPermCreatures(room, now, permRespawnDeps)
    checkRoomExits(room, now)
  }
  // leave-hook: 빈 방 비활성화(deactivate는 occupants 비어있을 때만 성립 — tryMove가 delete 後 호출).
  const onRoomLeft = (room: RoomNode, _actor: MoveActor): void => {
    activeSet.deactivate(room)
  }

  return { slots, onRoomEntered, onRoomLeft, activeSet, alloc, templates }
}
