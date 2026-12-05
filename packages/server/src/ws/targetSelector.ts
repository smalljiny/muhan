import type { RoomTargetSelector } from '../world/roomTargetResolvers.js'

/** 와이어 명령의 방 대상 지목 필드 — `combat:attack` 등 지목 명령이 공유하는 부분 형태. */
export interface RoomTargetFields {
  readonly target?: string
  readonly ordinal?: number
  readonly instanceId?: string
}

/**
 * 와이어 지목 필드를 `RoomTargetSelector`로 접는다.
 *
 * 스키마 refine이 "target·instanceId 중 정확히 하나"와 "ordinal은 target이 있을 때만"을 강제하므로,
 * 둘 다 없거나 둘 다 있는 입력은 라이브에서 도달 불가다. 그 방어선에서 어느 한쪽을 임의로 고르지 않고
 * `undefined`를 돌려 호출부가 `bad_payload`로 끊게 한다. ordinal은 이름 selector에만 싣고, 생략이면
 * 키 자체를 두지 않는다(리졸버 기본값 1로 떨어진다). `target` 없이 실린 ordinal(스키마가 막는 조합)도 `undefined`다.
 */
export function toRoomTargetSelector(fields: RoomTargetFields): RoomTargetSelector | undefined {
  const { target, ordinal, instanceId } = fields
  if (ordinal !== undefined && target === undefined) return undefined
  if (target !== undefined && instanceId === undefined) {
    return ordinal === undefined
      ? { kind: 'name', query: target }
      : { kind: 'name', query: target, ordinal }
  }
  if (instanceId !== undefined && target === undefined) {
    return { kind: 'instance', instanceId }
  }
  return undefined
}
