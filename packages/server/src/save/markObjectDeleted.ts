/**
 * objects 라우트 툼스톤 마킹의 단일 계약 지점 — 영속 아이템 1건의 **삭제 의도**를 기록한다.
 *
 * ## 왜 별도 seam인가
 * 원시 seam `SaveEngine.markDirty(collection, id, snapshot: unknown)`은 collection·snapshot이 모두
 * 열려 있어 호출처가 컬렉션 리터럴을 오타내거나 임의 스냅샷을 실을 수 있다. 삭제는 되돌릴 수 없는
 * write라 진입점을 하나로 좁힌다 — `markCharacterDirty`가 characters에 대해 하는 역할의 삭제판이다.
 * 문서 갱신(upsert) 쪽 짝은 `markObjectDirty`다.
 *
 * ## 툼스톤 스냅샷
 * `objects` 라우트는 갱신과 삭제를 한 키(`objects:<id>`)로 받고 스냅샷 형태로 분기한다 — 툼스톤
 * `{_id, deleted:true}`면 멱등 삭제(`deleteIfExists`), 문서면 upsert다(`SaveEngine` dispatch 참조).
 * 같은 키라 같은 id의 갱신·삭제가 코얼레싱되어 마지막 마킹이 이긴다. 스냅샷은 참조로 저장되므로
 * (AsyncWriteQueue 계약) 호출마다 새 객체를 만들어 호출 간 별칭을 남기지 않는다.
 *
 * ## 꼬리 이동(relocating) 마킹
 * 이 헬퍼는 일반 markDirty가 아니라 `markDirtyRelocating` seam을 받는다. 같은 키가 tracker
 * registry에 대기 중이면(예: 줍기로 마킹된 upsert) 툼스톤을 registry 꼬리로 옮겨, 학습 경로의
 * "캐릭터 먼저, 비법서 삭제 나중" 마킹 순서가 write 시도 순서로 이어지게 한다. 이 보장은 tracker
 * 대기 단계에 한한다 — 이미 큐로 넘어간 upsert(대기·수락 대기·진행 중)의 자리는 옮기지 못한다
 * (`ws/handlers/study.ts` 헤더 "마킹 순서" 참조).
 *
 * ## objectId 형태 가드
 * 어댑터가 id를 Mongo `_id` 필터에 그대로 싣기 때문에, 객체가 유입되면 연산자 주입(`{$ne:...}`)으로
 * 임의 문서를 삭제 대상 삼을 수 있다. `SaveEngine.saveNow`의 `assertSaveId`와 동일한 가드를 이
 * 헬퍼에도 둔다(defense-in-depth, security.md).
 *
 * **강제 범위(과대 주장 금지)**: 가드는 이 헬퍼를 경유하는 호출에만 걸린다. 원시 seam
 * `SaveEngine.markDirty('objects', badId, …)`를 직접 부르는 경로는 여전히 열려 있다
 * (`markCharacterDirty`가 characters에 대해 갖는 한계와 동일). 전 경로를 덮으려면 가드가
 * `SaveEngine.markDirty` 안으로 내려가야 한다.
 */

/** objects 저장 라우트 키 — 갱신·삭제 마킹 seam과 SaveEngine dispatch가 공유하는 단일 리터럴. */
export const OBJECTS_COLLECTION = 'objects'

/** 라이브 markDirty seam(원시). 헬퍼가 감싸는 하위 레이어다. */
export type RawMarkDirty = (collection: string, id: string, snapshot: unknown) => void

/** 타입 좁힌 objects 툼스톤 markDirty seam. 스냅샷은 헬퍼가 소유하므로 인자가 id뿐이다. */
export type MarkObjectDeleted = (objectId: string) => void

/**
 * objectId가 비어 있지 않은 문자열인지 검증한다(파일 상단 "objectId 형태 가드" 참조).
 * `markObjectDirty`도 같은 가드를 쓴다.
 */
export function assertObjectId(objectId: string): void {
  if (typeof objectId !== 'string' || objectId.length === 0) {
    throw new Error(
      `objects 마킹 objectId는 비어 있지 않은 문자열이어야 합니다: ${String(objectId)}`,
    )
  }
}

/**
 * 꼬리 이동 markDirty seam을 objects 툼스톤 전용 seam으로 좁힌다.
 *
 * 반환 함수는 objectId 형태를 검증한 뒤 툼스톤 스냅샷을 새로 떠
 * `markDirtyRelocating('objects', objectId, {_id, deleted:true})`로 넘긴다.
 */
export function createMarkObjectDeleted(markDirtyRelocating: RawMarkDirty): MarkObjectDeleted {
  return (objectId: string): void => {
    assertObjectId(objectId)
    markDirtyRelocating(OBJECTS_COLLECTION, objectId, { _id: objectId, deleted: true })
  }
}
