import { ObjectId } from 'mongodb'
import type { MarkObjectDeleted, RawMarkDirty } from '../save/markObjectDeleted.js'
import { createMarkObjectDirty } from '../save/markObjectDirty.js'
import type { GetHandlerDeps } from './handlers/get.js'

/**
 * 아이템 명령(줍기·버리기·넣기·꺼내기) 공용 의존 묶음(D13).
 *
 * 줍기 deps 조립을 `liveWorldWiring.ts`에서 옮겨 왔다 — 그 파일이 800줄 상한에 가까워 새 명령 deps를 직접
 * 더할 수 없다. 네 핸들러가 이 묶음 **하나**를 공유하므로 이름 리졸버·방 송신기·flags 리졸버·은신 해제 헬퍼는
 * world:room 생산자·presence 방송기와 같은 참조여야 관찰자 방 뷰의 이름 규칙과 전송 경로가 갈리지 않는다(#3).
 */

/** 줍기 deps에 버리기·넣기의 소유 문서 툼스톤 마킹을 더한 공용 묶음. */
export type ItemCommandDeps = GetHandlerDeps & {
  /** objects 툼스톤 마킹 — 학습 경로(studyDeps)와 **같은 인스턴스**다(#3, 꼬리 이동 seam). */
  readonly markObjectDeleted: MarkObjectDeleted
}

/** 조립 재료 중 묶음 원재료 — 라이브 레지스트리·시계·logger와 원시 markDirty seam(`LiveWorldWiringBundle`의 부분집합). */
export interface ItemCommandDepsBundle {
  readonly liveRegistry: ItemCommandDeps['liveRegistry']
  readonly now: () => number
  /** 원시 markDirty seam — 소유 문서 upsert 마킹을 조립한다(upsert는 꼬리 이동이 필요 없다, `markObjectDirty` 헤더). */
  readonly markDirty: RawMarkDirty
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
  | 'sendToRoom'
  | 'releaseStealth'
>

/** 새 소유 문서 `_id` — Mongo ObjectId 16진 문자열이다(spec §3.4, 저장소 `_id` 정렬과 같은 체계). */
function newObjectId(): string {
  return new ObjectId().toHexString()
}

/**
 * 아이템 명령 공용 deps를 조립한다(`assembleUpDmg(bundle, parts)` 관례). 받은 인스턴스는 그대로 싣고
 * (재생성 없음), 소유 문서 마킹 seam과 `_id` 생성기만 여기서 만든다.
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
    newObjectId,
  }
}
