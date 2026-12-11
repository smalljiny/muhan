/**
 * objects 라우트 문서(upsert) 마킹의 단일 계약 지점 — 영속 아이템 1건의 **완전한 문서**를 기록한다.
 *
 * `markObjectDeleted`(툼스톤)의 짝이다. 두 seam이 같은 라우트 키 `objects:<id>`를 쓰므로 같은 id의
 * 갱신·삭제는 tracker에서 코얼레싱되어 마지막 마킹이 이긴다. dispatch는 스냅샷이 툼스톤이 아니면
 * `ObjectRepository.upsert`로 보낸다(`SaveEngine` 참조).
 *
 * ## 새 스냅샷(라이브 참조 금지)
 * DirtyTracker는 스냅샷을 복제하지 않고 참조 그대로 보관한다. 라이브 인벤 객체를 그대로 넘기면 마킹
 * 시점이 아니라 write 시점 상태가 영속되고, 같은 키 재마킹이 같은 객체를 별칭한다. 그래서 스키마
 * 검증(`objectSchema.parse`)의 출력 — 중첩 `contains`까지 새로 만든 값 — 을 스냅샷으로 넘긴다.
 * 검증은 쓰기 전에 손상 문서를 드러내는 저장 경계 역할도 한다(실패 시 ZodError, 마킹 없음).
 *
 * ## `_id` 형태 가드
 * `_id`는 Mongo 필터에 그대로 실린다. 스키마 검증 전에 `markObjectDeleted`와 같은 가드를 먼저 걸어
 * 연산자 객체 유입을 명시적으로 막는다(defense-in-depth, security.md). 강제 범위는 이 헬퍼 경유
 * 호출에 한한다(`markObjectDeleted` 헤더 참조).
 *
 * ## 어느 markDirty seam을 받는가
 * 헬퍼는 받은 seam을 그대로 쓴다. 기본 조립(`markObjectDirty`)은 일반 markDirty seam이라 같은 키가 대기 중이면
 * 그 자리를 유지한다. 아이템 명령 묶음은 같은 헬퍼에 꼬리 이동 seam(`markDirtyRelocating`)을 넣어
 * `markObjectDirtyRelocating`을 따로 조립한다 — 내용물이 빠지는 컨테이너("지우는 쪽")를 같은 명령의 새 문서
 * 뒤로 보내기 위해서다(D8, `ws/itemCommandDeps.ts` 헤더 참조).
 */

import { objectSchema, type ObjectInstance } from 'shared'
import { assertObjectId, OBJECTS_COLLECTION, type RawMarkDirty } from './markObjectDeleted.js'

/** 타입 좁힌 objects 문서 markDirty seam. 스냅샷은 헬퍼가 새로 만든다. */
export type MarkObjectDirty = (doc: ObjectInstance) => void

/**
 * 원시 markDirty seam(일반 또는 꼬리 이동)을 objects 문서 전용 seam으로 좁힌다.
 *
 * 반환 함수는 `_id` 형태를 검증하고 스키마 검증으로 새 스냅샷을 만든 뒤
 * `markDirty('objects', doc._id, snapshot)`으로 넘긴다.
 */
export function createMarkObjectDirty(markDirty: RawMarkDirty): MarkObjectDirty {
  return (doc: ObjectInstance): void => {
    assertObjectId(doc._id)
    const snapshot = objectSchema.parse(doc)
    markDirty(OBJECTS_COLLECTION, snapshot._id, snapshot)
  }
}
