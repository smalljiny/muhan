import { ObjectId } from 'mongodb'
import type { MarkObjectDeleted, RawMarkDirty } from '../save/markObjectDeleted.js'
import { createMarkObjectDirty, type MarkObjectDirty } from '../save/markObjectDirty.js'
import { createMarkCharacterDirty, type MarkCharacterDirty } from '../world/markCharacterDirty.js'
import type { GetHandlerDeps } from './handlers/get.js'
import { systemWallClockMs } from './infoDeps.js'
import type { RefreshCombatStateDeps } from './refreshCombatState.js'

/**
 * 아이템 명령(줍기·버리기·넣기·꺼내기) 공용 의존 묶음(D13).
 *
 * 줍기 deps 조립을 `liveWorldWiring.ts`에서 옮겨 왔다 — 그 파일이 800줄 상한에 가까워 새 명령 deps를 직접
 * 더할 수 없다. 네 핸들러가 이 묶음 **하나**를 공유하므로 이름 리졸버·방 송신기·flags 리졸버·은신 해제 헬퍼는
 * world:room 생산자·presence 방송기와 같은 참조여야 관찰자 방 뷰의 이름 규칙과 전송 경로가 갈리지 않는다(#3).
 */

/**
 * 줍기 deps에 버리기·넣기·꺼내기의 "지우는 쪽" 마킹 둘과 착용 계열 명령의 전투상태 재조립 의존(`combatRegistry`,
 * 스펙 D20 — 착용 집합이 바뀌면 등록된 전투상태를 다시 조립한다)을 더한 공용 묶음.
 *
 * 마킹 seam 선택 원칙(D8 "더하는 쪽 먼저, 지우는 쪽 나중"): 명령 하나가 물건을 옮길 때 물건이 **새로 생기는
 * 쪽**(새 소유 문서·물건이 들어가는 컨테이너·보상 받는 캐릭터)은 일반 seam(`markObjectDirty`·
 * `markCharacterDirty`)으로, 물건이 **빠지는 쪽**(소유 문서 툼스톤·내용물이 빠지는 컨테이너)은 꼬리 이동
 * seam(`markObjectDeleted`·`markObjectDirtyRelocating`)으로 마킹한다. 일반 markDirty는 이미 대기 중인 키의
 * 자리를 유지하므로, 앞 명령이 남긴 같은 키가 빠지는 쪽 write를 더하는 쪽보다 앞당기는 것을 꼬리 이동이 막는다
 * (`DirtyTracker.markDirtyRelocating`). 보장 범위는 `docs/specs/save-policy.md` D8 절을 따른다.
 * 금화가 빠지는 캐릭터(상점 사·수리 등)는 `markCharacterDirtyRelocating`으로 마킹해 물건 write 뒤로 보낸다.
 * 임무 보상(줍기·교환·대화로 하는 완료, `handlers/questCommit.ts`)을 받는 캐릭터는 더하는 쪽이지만 예외로 이
 * seam을 써서 새 물건 write 뒤로 보낸다. 완료 기록만 저장된 채 중단되면 물건을 다시 얻을 수 없기 때문이다.
 */
export type ItemCommandDeps = GetHandlerDeps &
  RefreshCombatStateDeps & {
    /** objects 툼스톤 마킹 — 학습 경로(studyDeps)와 **같은 인스턴스**다(#3, 꼬리 이동 seam). */
    readonly markObjectDeleted: MarkObjectDeleted
    /** 내용물이 빠지는 컨테이너 문서 마킹(꺼내기) — 꼬리 이동 seam으로 조립한 objects 문서 마킹이다. */
    readonly markObjectDirtyRelocating: MarkObjectDirty
    /**
     * 금화가 빠지는 캐릭터(상점 사·수리 등)와 임무 보상을 받는 캐릭터(`handlers/questCommit.ts`)의 문서 마킹 —
     * 꼬리 이동 seam과 묶음의 `now`로 조립한 characters 마킹이다. 일반 `markCharacterDirty`와 다른 인스턴스다.
     */
    readonly markCharacterDirtyRelocating: MarkCharacterDirty
  }

/** 조립 재료 중 묶음 원재료 — 라이브 레지스트리·시계·logger와 원시 markDirty seam(`LiveWorldWiringBundle`의 부분집합). */
export interface ItemCommandDepsBundle {
  readonly liveRegistry: ItemCommandDeps['liveRegistry']
  readonly now: () => number
  /** 원시 markDirty seam — 소유 문서 upsert 마킹을 조립한다(upsert는 꼬리 이동이 필요 없다, `markObjectDirty` 헤더). */
  readonly markDirty: RawMarkDirty
  /**
   * 꼬리 이동 markDirty seam — 내용물이 빠지는 컨테이너 문서 마킹(`markObjectDirtyRelocating`)과 금화가 빠지거나
   * 임무 보상을 받는 캐릭터 마킹(`markCharacterDirtyRelocating`)을 조립한다.
   */
  readonly markDirtyRelocating: RawMarkDirty
  readonly logger: ItemCommandDeps['logger']
}

/** 조립 재료 중 wiring이 이미 1회씩 만든 파생 인스턴스. */
export type ItemCommandDepsParts = Pick<
  ItemCommandDeps,
  | 'resolveRoom'
  | 'markCharacterDirty'
  | 'markObjectDeleted'
  | 'resolveCharacterName'
  | 'resolveActorFlags'
  | 'resolveSightTraits'
  | 'resolveKnownRoom'
  | 'currentHour'
  | 'sendToRoom'
  | 'releaseStealth'
  | 'combatRegistry'
>

/** 새 소유 문서 `_id` — Mongo ObjectId 16진 문자열이다(spec §3.4, 저장소 `_id` 정렬과 같은 체계). */
function newObjectId(): string {
  return new ObjectId().toHexString()
}

/**
 * 아이템 명령 공용 deps를 조립한다(`assembleUpDmg(bundle, parts)` 관례). 받은 인스턴스는 그대로 싣고
 * (재생성 없음), 소유 문서 마킹 seam 둘(일반·꼬리 이동)·꼬리 이동 캐릭터 마킹 seam과 `_id` 생성기만 여기서 만든다.
 */
export function assembleItemCommandDeps(
  bundle: ItemCommandDepsBundle,
  parts: ItemCommandDepsParts,
): ItemCommandDeps {
  return {
    ...parts,
    liveRegistry: bundle.liveRegistry,
    now: bundle.now,
    logger: bundle.logger,
    markObjectDirty: createMarkObjectDirty(bundle.markDirty),
    markObjectDirtyRelocating: createMarkObjectDirty(bundle.markDirtyRelocating),
    markCharacterDirtyRelocating: createMarkCharacterDirty(
      bundle.markDirtyRelocating,
      bundle.now,
      systemWallClockMs,
    ),
    newObjectId,
  }
}
